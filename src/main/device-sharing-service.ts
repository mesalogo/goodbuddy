import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { lstat, readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { hostname } from 'node:os'
import { z } from 'zod'
import {
  sharingDeviceSchema, sharingIdSchema, sharingSettingsInputSchema, sharingSettingsSchema, sharingRegistrationInputSchema,
  sharingGatewayKeySchema, sharingHeartbeatSchema, sharingModelDistributionSchema, sharingKnowledgeShareInputSchema, sharingStoreTaskOperations,
  sharedKnowledgeMaxBytes, sharedKnowledgeResourceSchema,
  type SharedKnowledgeItem, type SharingCatalog, type SharingDistributionItem, type SharingDistributionStatus,
  type SharingKnowledgeShareResult, type SharingLocalKnowledge, type SharingSettings, type SharingRemoteTask,
  type SharingRemoteTaskReceiptResult
} from '../shared/device-sharing-contracts'
import { skillIdSchema } from '../shared/capability-contracts'
import { isStoreMcpUrl } from '../shared/store-mcp'
import { assertSupportedSettingsVersion, isMissingFileError, writeJsonFileAtomically } from './settings-file-utils'
import type { RuntimeSettingsStore } from './runtime-settings-store'
import type { KnowledgeService } from './knowledge/knowledge-service'
import type { KnowledgeStoragePort } from './knowledge/knowledge-storage-port'
import { readOfficeCapabilities } from './office-capabilities'
import { personaAnswerSchema, personaCatalogSchema, personaChatSchema, personaDraftSchema, personaKnowledgeMaxBytes, personaKnowledgeSourceSchema, personaTransitionSchema, sharedPersonaSchema } from '../shared/sharing-personas'

/**
 * Model profiles this client manages for one ShareServer. A server change makes the next
 * apply for the new server delete these profiles, because their ids derive from the old URL.
 */
const modelDistributionSchema = z.object({
  serverUrl: z.string(), appliedRevision: z.string().optional(), modelProfileIds: z.array(z.string())
}).strict()
type ModelDistribution = z.infer<typeof modelDistributionSchema>
const storedSchema = sharingSettingsSchema.extend({ version: z.literal(1), modelDistribution: modelDistributionSchema.optional() }).strict()
/** Default check interval; the ShareServer heartbeat response may override it (clamped). */
export const distributionSyncIntervalMs = 60_000
/** Used until the user enters an address; a ShareServer on this computer listens here. */
export const defaultShareServerUrl = 'http://127.0.0.1:8787'
const minSyncIntervalMs = 15_000, maxSyncIntervalMs = 60 * 60_000
const modelProtocolHeader = 'openai-chat-completions,openai-responses,anthropic-messages,gemini-generate-content'
const receiptResultMaxLength = 4000

/** Store operations that remote tasks run; set once the store services exist. */
export type SharingStoreTasks = {
  installSkill: (appId: string, signal: AbortSignal) => Promise<string>
  installMcp: (appId: string, signal: AbortSignal) => Promise<string>
  updateRuntime: (appId: string, signal: AbortSignal) => Promise<string>
  /** Installed Skills, MCP servers and Runtimes for device diagnostics. */
  inventory: () => Promise<Record<string, unknown[]>>
}

/** Take turns across lists so a long Skill inventory cannot crowd out MCP and Runtime details. */
function receiptJson(status: Record<string, unknown>, inventory: Record<string, unknown[]> = {}): string {
  const lists = Object.entries(inventory).map(([name, items]) => ({ name, items, kept: [] as unknown[] }))
  const result = { ...status, ...Object.fromEntries(lists.map(({ name, kept }) => [name, kept])), truncated: true }
  let remaining = receiptResultMaxLength - JSON.stringify(result).length
  for (let i = 0; lists.some(list => list.items.length > i); i++) {
    for (const { items, kept } of lists) {
      if (items.length <= i) continue
      const length = JSON.stringify(items[i]).length + (kept.length ? 1 : 0)
      if (length > remaining) return JSON.stringify(result)
      kept.push(items[i])
      remaining -= length
    }
  }
  return JSON.stringify({ ...result, truncated: undefined })
}

/** Deterministic local profile id, shared with the former manual import so old imports become managed. */
export function managedModelProfileId(serverUrl: string, itemId: string): string {
  const hash = createHash('sha256').update(JSON.stringify([serverUrl, itemId])).digest('hex')
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`
}

type DistributionRun = { status: SharingDistributionStatus; revision?: string; settled: boolean }

/** The local knowledge reads used to share documents as ShareServer files. */
export type SharingKnowledgeAccess = Pick<KnowledgeService, 'getDocumentSource'> & {
  database: Pick<KnowledgeStoragePort, 'listKnowledgeBases' | 'listDocumentsForSnapshot'> & { externalStore: Pick<KnowledgeStoragePort['externalStore'], 'listBindings'> }
}
type LocalDocument = { sourceLocation?: string; title: string; checksum?: string; metadata: Record<string, unknown> }

/** A document backed by a local file (imported file or directory); URL documents have no shareable file. */
function localFile(document: LocalDocument): string | undefined {
  return document.sourceLocation && !/^[a-z][a-z0-9+.-]*:\/\//iu.test(document.sourceLocation) ? document.sourceLocation : undefined
}

/** One installation package of a store entry; `url` is absolute or a path on the ShareServer. */
const storeArtifactSchema = z.object({
  id: z.string().min(1).max(200), runtimeId: z.string(), platform: z.string(), arch: z.string(), minAppVersion: z.string().optional(),
  size: z.number().int().positive().max(2 * 1024 ** 3), sha512: z.string().regex(/^sha512-[A-Za-z0-9+/]{86}==$/), url: z.string().min(1).max(4096)
})
/** Where to download one Skill version: always a path on the ShareServer. */
const storeSkillSchema = z.object({
  skillId: skillIdSchema, size: z.number().int().positive().max(10 * 1024 ** 2),
  sha512: z.string().regex(/^sha512-[A-Za-z0-9+/]{86}==$/), url: z.string().startsWith('/').max(4096),
  dependencies: z.object({ mcpTools: z.array(z.string()).default([]), skills: z.array(z.string()).default([]), runtimes: z.array(z.string()).default([]) }).optional()
})
/** An MCP service: ShareServer forwards the calls, so its address is always a path on it. */
const storeMcpSchema = z.object({
  url: z.string().startsWith('/').max(1024).refine(url => isStoreMcpUrl(`http://localhost${url}`)), toolCount: z.number().int().nonnegative()
})
const storeCatalogSchema = z.object({ signedIn: z.boolean().default(false), apps: z.array(z.object({
  id: z.string(), name: z.string(), description: z.string(), category: z.string(), publisher: z.string(),
  // ShareServer releases without installation packages omit `artifacts`. A Skill or MCP entry this
  // GoodBuddy cannot read is left out, so it does not hide the rest of the store.
  mcp: storeMcpSchema.optional().catch(undefined),
  versions: z.array(z.object({
    version: z.string(), platform: z.string().optional(), artifacts: z.array(storeArtifactSchema).default([]),
    skill: storeSkillSchema.optional().catch(undefined)
  }))
})) })
export type StoreSkill = z.infer<typeof storeSkillSchema>
export type StoreArtifact = z.infer<typeof storeArtifactSchema>
export type StoreApp = z.infer<typeof storeCatalogSchema>['apps'][number]
export type StoreCatalogSource = {
  serverUrl: string
  /** Present when the catalog was read as this device; send them only to this ShareServer. */
  headers?: Record<string, string>
  /** Whether this device belongs to a member; without one the store only has public items. */
  member: boolean
  /** False when no address was entered yet and no ShareServer runs on this computer. */
  connected?: false
  apps: StoreApp[]
}

/** HTTP failure from ShareServer, keeping status and error code. */
export class SharingHttpError extends Error {
  constructor(readonly status: number, readonly code: string | undefined, message: string) { super(message) }
}
const knowledgeResourceList = z.object({ resources: z.array(sharedKnowledgeResourceSchema) })
const knowledgeUpsertResult = z.object({ resource: sharedKnowledgeResourceSchema, changed: z.boolean() })

export class DeviceSharingService {
  private settings?: Promise<SharingSettings>
  private distribution?: ModelDistribution
  private updateQueue: Promise<unknown> = Promise.resolve()
  private personaRequests = new Map<string, AbortController>()
  private syncStarted = false
  private syncTimer?: NodeJS.Timeout
  private syncIntervalMs = distributionSyncIntervalMs
  private heartbeatError?: string
  private syncRun?: Promise<void>
  private syncAgain = false
  private syncController?: AbortController
  private lastRun?: DistributionRun
  private distributionListeners = new Set<(status: SharingDistributionStatus | null) => void>()
  private storeTasks?: SharingStoreTasks

  constructor(private readonly filePath: string, private readonly appVersion: string, private readonly timeoutMs = 10_000,
    private readonly modelSettings?: Pick<RuntimeSettingsStore, 'applyManagedModelProfiles'>,
    private readonly onModelProfilesChanged?: () => Promise<void> | void,
    private readonly knowledge?: SharingKnowledgeAccess) {}

  getSettings(): Promise<SharingSettings> {
    if (!this.settings) {
      this.settings = (async () => {
        try {
          const value: unknown = JSON.parse(await readFile(this.filePath, 'utf8'))
          assertSupportedSettingsVersion(value, 1, version => `Unsupported sharing settings version: ${version}`)
          const stored = storedSchema.parse(value)
          this.distribution = stored.modelDistribution
          return { deviceId: stored.deviceId, name: stored.name, serverUrl: stored.serverUrl }
        } catch (error) {
          // Never silently replace a saved device identity on a read/parse failure.
          if (!isMissingFileError(error)) throw error
          const settings = { deviceId: randomUUID(), name: hostname(), serverUrl: defaultShareServerUrl }
          await writeJsonFileAtomically(this.filePath, { ...settings, version: 1 })
          return settings
        }
      })().catch(error => { this.settings = undefined; throw error })
    }
    return this.settings
  }

  saveSettings(input: unknown): Promise<SharingSettings> {
    const operation = this.updateQueue.then(async () => {
      const patch = sharingSettingsInputSchema.parse(input)
      const current = await this.getSettings()
      const next = { ...current, ...patch, serverUrl: patch.serverUrl.replace(/\/+$/, '') }
      await this.writeStored(next, this.distribution)
      this.settings = Promise.resolve(next)
      if (next.serverUrl !== current.serverUrl) {
        this.syncController?.abort()
        void this.syncDistribution(true)
      }
      return next
    })
    this.updateQueue = operation.catch(() => undefined)
    return operation
  }

  private writeStored(settings: SharingSettings, distribution: ModelDistribution | undefined): Promise<void> {
    return writeJsonFileAtomically(this.filePath, { ...settings, version: 1, ...(distribution ? { modelDistribution: distribution } : {}) })
  }

  private saveDistribution(distribution: ModelDistribution): Promise<void> {
    const operation = this.updateQueue.then(async () => {
      await this.writeStored(await this.getSettings(), distribution)
      this.distribution = distribution
    })
    this.updateQueue = operation.catch(() => undefined)
    return operation
  }

  async officeHeaders(serverUrl: string): Promise<Record<string, string>> {
    const settings = await this.getSettings()
    const origin = new URL(serverUrl).origin
    if (origin !== new URL(settings.serverUrl).origin) {
      const config = await readOfficeCapabilities(settings.serverUrl)
      if (!config.webUrl || new URL(config.webUrl).origin !== origin) throw new Error('文档地址不属于当前 ShareServer 连接，请重新打开文档')
    }
    const credential = await this.credential(settings)
    if (!credential) throw new Error('请先在设备与共享中注册当前设备，再打开在线文档')
    return { Authorization: `Bearer ${credential}`, 'X-Device-Id': settings.deviceId }
  }

  private credential(settings: SharingSettings, create = false): Promise<string | undefined> {
    const operation = this.updateQueue.then(async () => {
      const path = `${this.filePath}.credentials`
      let credentials: Record<string, string>
      try { credentials = z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/)).parse(JSON.parse(await readFile(path, 'utf8'))) }
      catch (error) { if (!isMissingFileError(error)) throw error; credentials = {} }
      const key = settings.serverUrl.replace(/\/+$/, '')
      if (!credentials[key] && create) {
        credentials[key] = randomBytes(32).toString('hex')
        // Persist before enrollment: retries/restarts retain the same device proof.
        await writeJsonFileAtomically(path, credentials)
      }
      return credentials[key]
    })
    this.updateQueue = operation.catch(() => undefined)
    return operation
  }

  private async request<T>(settings: SharingSettings, path: string, schema: z.ZodType<T>, body?: unknown, options?: { method?: string; signal?: AbortSignal; timeout?: number }): Promise<T> {
    const credential = await this.credential(settings, path === 'devices/register')
    if (!credential) throw new Error('请先注册此设备。')
    const response = await fetch(`${settings.serverUrl.replace(/\/+$/, '')}/api/v1/device-sharing/${path}`, {
      method: options?.method ?? (body === undefined ? 'GET' : 'POST'),
      headers: { Authorization: `Bearer ${credential}`, 'X-Device-Id': settings.deviceId, ...(['heartbeat', 'model-configs', 'gateway-key'].includes(path) ? { 'X-GoodBuddy-Model-Protocols': modelProtocolHeader } : {}), ...(path === 'heartbeat' ? { 'X-GoodBuddy-Remote-Tasks': this.remoteTaskOperations().join(',') } : {}), ...(body === undefined || body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
      redirect: 'error',
      signal: options?.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(options.timeout ?? this.timeoutMs)]) : AbortSignal.timeout(options?.timeout ?? this.timeoutMs)
    })
    if (!response.ok) {
      const error = await response.json().catch(() => null) as { code?: string; message?: string } | null
      throw new SharingHttpError(response.status, error?.code, `Sharing HTTP ${response.status}: ${error?.message ?? (response.status === 404 ? '请升级 ShareServer，以支持设备注册策略。' : response.statusText)}`)
    }
    return schema.parse(response.status === 204 ? undefined : await response.json())
  }

  async getPersonas() { return this.request(await this.getSettings(), 'personas', personaCatalogSchema) }
  async savePersona(input: unknown) {
    const draft = personaDraftSchema.parse(input)
    return this.request(await this.getSettings(), draft.id ? `personas/${encodeURIComponent(draft.id)}` : 'personas', sharedPersonaSchema, draft, { method: draft.id ? 'PUT' : 'POST' })
  }
  async transitionPersona(input: unknown) {
    const value = personaTransitionSchema.parse(input)
    return this.request(await this.getSettings(), `personas/${encodeURIComponent(value.id)}/${value.action}`, sharedPersonaSchema, { revision: value.revision })
  }
  async chatPersona(input: unknown, signal?: AbortSignal) {
    const value = personaChatSchema.parse(input)
    if (this.personaRequests.has(value.requestId)) throw new Error('分身请求已存在。')
    const controller = new AbortController()
    this.personaRequests.set(value.requestId, controller)
    try {
      return await this.request(await this.getSettings(), `personas/${encodeURIComponent(value.id)}/chat`, personaAnswerSchema, { message: value.message },
        { signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal, timeout: 125_000 })
    }
    finally { this.personaRequests.delete(value.requestId) }
  }
  /** Uploads a local file the user picked as the member's ShareServer knowledge resource. */
  async uploadPersonaKnowledge(path: string) {
    if ((await stat(path)).size > personaKnowledgeMaxBytes) throw new Error('知识文件最大为 10 MiB。')
    const form = new FormData()
    form.set('file', new Blob([await readFile(path)]), basename(path))
    return this.request(await this.getSettings(), 'personas/knowledge', personaKnowledgeSourceSchema, form, { timeout: 120_000 })
  }
  cancelPersonaChat(input: unknown) { this.personaRequests.get(z.uuid().parse(input))?.abort() }
  disposePersonaRequests() { for (const controller of this.personaRequests.values()) controller.abort() }

  async registerDevice(input?: unknown) {
    const authentication = sharingRegistrationInputSchema.parse(input)
    const settings = await this.getSettings()
    const device = await this.request(settings, 'devices/register', sharingDeviceSchema, {
      id: settings.deviceId, name: settings.name, platform: process.platform, appVersion: this.appVersion,
      ...(authentication.mode === 'account' ? { authentication } : {})
    })
    void this.syncDistribution(true)
    return device
  }

  async getCatalog(): Promise<SharingCatalog> {
    const settings = await this.getSettings()
    if (!await this.credential(settings)) return { devices: [], registrationStatus: 'unregistered' }
    let identity: z.infer<typeof sharingDeviceSchema>
    try { identity = await this.request(settings, 'status', sharingDeviceSchema) }
    catch (error) {
      // The server no longer knows this device credential (e.g. the device was deleted): register again.
      if (error instanceof SharingHttpError && error.status === 401 && error.code === 'DEVICE_CREDENTIAL_INVALID') return { devices: [], registrationStatus: 'unregistered' }
      throw error
    }
    const account = { ...(identity.authenticationMode ? { authenticationMode: identity.authenticationMode } : {}), ...(identity.member ? { member: identity.member } : {}) }
    if (identity.registrationStatus !== 'approved') return { devices: [], registrationStatus: identity.registrationStatus ?? 'unregistered', ...account }
    const { devices } = await this.request(settings, 'devices', z.object({ devices: z.array(sharingDeviceSchema) }))
    return { devices, registrationStatus: identity.registrationStatus, ...account }
  }

  /** Published store entries as this device sees them; the public ones when it is not registered or approved. */
  async getStoreCatalog(): Promise<StoreCatalogSource> {
    const settings = await this.getSettings()
    const serverUrl = settings.serverUrl.replace(/\/+$/, '')
    const credential = await this.credential(settings)
    if (credential) {
      try {
        const { apps, signedIn } = await this.request(settings, 'store/catalog', storeCatalogSchema)
        return { serverUrl, apps, member: signedIn, headers: { Authorization: `Bearer ${credential}`, 'X-Device-Id': settings.deviceId } }
      } catch (error) {
        // 404: this ShareServer predates the device store. Other failures are reported as they are.
        if (!(error instanceof SharingHttpError && [401, 403, 404].includes(error.status))) throw error
      }
    }
    let response: Response
    try { response = await fetch(`${serverUrl}/api/v1/public/catalog`, { redirect: 'error', signal: AbortSignal.timeout(this.timeoutMs) }) }
    catch (error) {
      if (credential || serverUrl !== defaultShareServerUrl) throw error
      return { serverUrl, member: false, connected: false, apps: [] }
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw new SharingHttpError(response.status, undefined, `Sharing HTTP ${response.status}`)
    }
    return { serverUrl, member: false, apps: storeCatalogSchema.parse(await response.json()).apps }
  }

  /** Credentials for a store MCP service; read for every connection and never sent to another address. */
  async getStoreMcpHeaders(url: string): Promise<Record<string, string>> {
    const settings = await this.getSettings()
    const base = new URL(`${settings.serverUrl.replace(/\/+$/, '')}/api/v1/device-sharing/store/mcp/`).href
    if (!new URL(url).href.startsWith(base)) throw new Error('此 MCP 不属于当前连接的 ShareServer，请切换回原来的地址，或删除后从商店重新安装')
    const credential = await this.credential(settings)
    if (!credential) throw new Error('请先在设备共享中注册当前设备，再使用此 MCP')
    return { Authorization: `Bearer ${credential}`, 'X-Device-Id': settings.deviceId }
  }

  private requireKnowledge(): SharingKnowledgeAccess {
    if (!this.knowledge) throw new Error('本地知识库不可用。')
    return this.knowledge
  }

  /** Local (non-external) knowledge bases and the file-backed documents of the selected one. */
  async listLocalKnowledge(knowledgeBaseId?: string): Promise<SharingLocalKnowledge> {
    const { database } = this.requireKnowledge()
    const external = new Set((await database.externalStore.listBindings()).map(binding => binding.knowledgeBaseId))
    const libraries = (await database.listKnowledgeBases()).filter(library => !external.has(library.id)).map(library => ({ id: library.id, name: library.name }))
    const selectedLibraryId = libraries.find(library => library.id === knowledgeBaseId)?.id ?? libraries[0]?.id
    if (!selectedLibraryId) return { libraries, documents: [] }
    const documents = (await database.listDocumentsForSnapshot(selectedLibraryId)).flatMap(document => {
      const file = localFile(document)
      return file ? [{ id: document.id, name: document.title, filename: basename(file), ...(typeof document.metadata.size === 'number' ? { size: document.metadata.size } : {}) }] : []
    })
    return { libraries, selectedLibraryId, documents }
  }

  /** This device's shared knowledge files, with the local document status when it is still known. */
  async listSharedKnowledge(): Promise<SharedKnowledgeItem[]> {
    const { resources } = await this.request(await this.getSettings(), 'knowledge', knowledgeResourceList)
    if (!this.knowledge) return resources
    return Promise.all(resources.map(async resource => {
      const [, knowledgeBaseId, documentId] = /^([^:]+):(.+)$/u.exec(resource.key) ?? []
      if (!knowledgeBaseId || !documentId) return resource
      const document = (await this.knowledge!.getDocumentSource({ knowledgeBaseId, documentId }))?.document
      // The local checksum is the SHA-256 of the file bytes read at the last indexing.
      const localStatus = !document || !localFile(document) ? 'missing' as const : document.checksum && document.checksum !== resource.sha256 ? 'changed' as const : 'current' as const
      return { ...resource, localStatus }
    }))
  }

  /** Uploads each file-backed document in order; one failure does not stop the others. */
  async shareKnowledgeDocuments(input: unknown): Promise<SharingKnowledgeShareResult[]> {
    const { knowledgeBaseId, documentIds } = sharingKnowledgeShareInputSchema.parse(input)
    const knowledge = this.requireKnowledge()
    const library = (await knowledge.database.listKnowledgeBases()).find(item => item.id === knowledgeBaseId)
    if (!library) throw new Error('知识库不存在。')
    const settings = await this.getSettings()
    const results: SharingKnowledgeShareResult[] = []
    for (const documentId of documentIds) {
      try {
        const document = (await knowledge.getDocumentSource({ knowledgeBaseId, documentId }))?.document
        const file = document && localFile(document)
        if (!file) throw new Error('文档没有本地文件，无法分享。')
        const info = await lstat(file).catch(() => undefined)
        if (!info?.isFile()) throw new Error('本地文件不存在。')
        if (info.size > sharedKnowledgeMaxBytes) throw new Error('文件超过 10 MiB。')
        const form = new FormData()
        form.set('key', `${knowledgeBaseId}:${documentId}`)
        form.set('collection', library.name.slice(0, 200))
        form.set('name', document.title.slice(0, 200))
        form.set('file', new Blob([await readFile(file)]), basename(file))
        const { changed } = await this.request(settings, 'knowledge', knowledgeUpsertResult, form, { method: 'PUT', timeout: 120_000 })
        results.push({ documentId, ok: true, changed })
      } catch (error) {
        // A device without a member account fails the same way for every document.
        if (error instanceof SharingHttpError && error.code === 'DEVICE_ACCOUNT_REQUIRED') throw error
        results.push({ documentId, ok: false, error: (error instanceof Error ? error.message : String(error)).slice(0, 500) })
      }
    }
    return results
  }

  async unshareKnowledge(input: unknown): Promise<void> {
    const id = sharingIdSchema.parse(input)
    await this.request(await this.getSettings(), `knowledge/${encodeURIComponent(id)}`, z.object({ deleted: z.literal(true) }), undefined, { method: 'DELETE' })
  }

  /**
   * Starts the background distribution check: now, then after each check at the interval the
   * server returned. The device always connects out; ShareServer never connects to it, so an
   * administrator's publish takes effect when this device next checks in.
   */
  startDistributionSync(): void {
    if (this.syncStarted || !this.modelSettings) return
    this.syncStarted = true
    void this.syncDistribution()
  }

  async stopDistributionSync(): Promise<void> {
    this.syncStarted = false
    clearTimeout(this.syncTimer)
    this.syncTimer = undefined
    this.syncAgain = false
    this.syncController?.abort()
    await this.syncRun
  }

  /**
   * Single-flight distribution check. A trigger during a run (registration or server
   * change) schedules one more run after it instead of overlapping applies.
   * `onlyWhenStarted` keeps registration and settings saves from syncing when the
   * background sync is not running (tests, fixtures).
   */
  syncDistribution(onlyWhenStarted = false): Promise<void> {
    if (onlyWhenStarted && !this.syncStarted) return Promise.resolve()
    if (this.syncRun) { this.syncAgain = true; return this.syncRun }
    this.syncRun = (async () => {
      try {
        do {
          this.syncAgain = false
          this.syncController = new AbortController()
          await this.checkDistribution(this.syncController.signal)
        } while (this.syncAgain)
      } finally {
        this.syncRun = undefined; this.syncController = undefined
        this.scheduleNextSync()
      }
    })()
    return this.syncRun
  }

  private scheduleNextSync(): void {
    clearTimeout(this.syncTimer)
    this.syncTimer = undefined
    if (!this.syncStarted) return
    this.syncTimer = setTimeout(() => void this.syncDistribution(), this.syncIntervalMs)
    this.syncTimer.unref?.()
  }

  /** User-initiated check; reports a connection failure instead of waiting for the next tick. */
  async checkDistributionNow(): Promise<SharingDistributionStatus | null> {
    await this.syncDistribution()
    if (this.heartbeatError) throw new Error(this.heartbeatError)
    return this.getDistributionStatus()
  }

  async getDistributionStatus(): Promise<SharingDistributionStatus | null> {
    const settings = await this.getSettings()
    return this.lastRun?.status.serverUrl === settings.serverUrl ? this.lastRun.status : null
  }

  onDistributionChanged(listener: (status: SharingDistributionStatus | null) => void): () => void {
    this.distributionListeners.add(listener)
    return () => { this.distributionListeners.delete(listener) }
  }

  private publishRun(run: DistributionRun): void {
    this.lastRun = run
    for (const listener of this.distributionListeners) listener(run.status)
  }

  /** Lets remote tasks install store apps. Call before starting the distribution sync. */
  setStoreTasks(tasks: SharingStoreTasks): void {
    this.storeTasks = tasks
  }

  private remoteTaskOperations(): string[] {
    return ['refresh-model-config', 'device-diagnostics', ...(this.storeTasks ? sharingStoreTaskOperations : [])]
  }

  private async runStoreTask(task: SharingRemoteTask, signal: AbortSignal): Promise<string> {
    const store = this.storeTasks
    if (!store) throw new Error('本机商店服务不可用。')
    if (!task.appId) throw new Error('任务缺少要安装的应用。')
    if (task.operation === 'install-skill') return store.installSkill(task.appId, signal)
    if (task.operation === 'install-mcp') return store.installMcp(task.appId, signal)
    return store.updateRuntime(task.appId, signal)
  }

  private async executeRemoteTasks(settings: SharingSettings, tasks: SharingRemoteTask[], checkedAt: string, signal: AbortSignal): Promise<void> {
    if (!tasks.length) return
    let results: SharingRemoteTaskReceiptResult[] = []
    const overhead = Buffer.byteLength('{"results":[]}')
    let bytes = overhead
    for (const task of tasks) {
      signal.throwIfAborted()
      try {
        if (task.operation === 'refresh-model-config') {
          if (!this.modelSettings) throw new Error('本机模型配置服务不可用。')
          const catalog = await this.request(settings, 'model-configs', sharingModelDistributionSchema, undefined, { signal })
          await this.applyDistribution(settings, catalog, checkedAt, signal)
          results.push({ taskId: task.id, status: 'completed', result: `已刷新 ${catalog.items.length} 个模型配置。` })
        } else if (task.operation === 'device-diagnostics') {
          const status = this.lastRun?.status
          results.push({ taskId: task.id, status: 'completed', result: receiptJson({
            appVersion: this.appVersion.slice(0, 64),
            platform: process.platform,
            modelConfigStatus: status?.status ?? 'not-checked',
            modelConfigCheckedAt: status?.checkedAt ?? null
          }, await this.storeTasks?.inventory()) })
        } else {
          results.push({ taskId: task.id, status: 'completed', result: (await this.runStoreTask(task, signal)).slice(0, receiptResultMaxLength) })
        }
      } catch (error) {
        if (signal.aborted) return
        results.push({ taskId: task.id, status: 'failed', result: (error instanceof Error ? error.message : String(error)).slice(0, receiptResultMaxLength) })
      }
      // The server caps each POST at 256 KiB, including UTF-8 and JSON escaping.
      const last = results[results.length - 1]!
      const size = Buffer.byteLength(JSON.stringify(last))
      if (bytes + size + 1 > 256 * 1024) {
        await this.request(settings, 'task-receipts', z.undefined(), { results: results.slice(0, -1) }, { signal })
        results = [last]
        bytes = overhead + size
      } else bytes += size + (results.length > 1 ? 1 : 0)
    }
    await this.request(settings, 'task-receipts', z.undefined(), { results }, { signal })
  }

  private async checkDistribution(signal: AbortSignal): Promise<void> {
    const settings = await this.getSettings()
    if (!this.modelSettings || !await this.credential(settings)) return
    let heartbeat: z.infer<typeof sharingHeartbeatSchema>
    try {
      heartbeat = await this.request(settings, 'heartbeat', sharingHeartbeatSchema,
        { appVersion: this.appVersion.slice(0, 64) || 'unknown', platform: process.platform.slice(0, 32) }, { signal })
    } catch (error) {
      // Not yet approved, disabled, offline or an older ShareServer: retry on the next tick
      // without notifying; a manual check reports this message.
      if (!signal.aborted) this.heartbeatError = (error instanceof Error ? error.message : String(error)).slice(0, 500)
      return
    }
    this.heartbeatError = undefined
    if (heartbeat.checkIntervalSeconds !== undefined) {
      this.syncIntervalMs = Math.min(maxSyncIntervalMs, Math.max(minSyncIntervalMs, Math.round(heartbeat.checkIntervalSeconds * 1000)))
    }
    const checkedAt = new Date().toISOString()
    try { await this.executeRemoteTasks(settings, heartbeat.tasks ?? [], checkedAt, signal) }
    catch (error) {
      if (!signal.aborted) this.heartbeatError = (error instanceof Error ? error.message : String(error)).slice(0, 500)
      return
    }
    const last = this.lastRun?.status.serverUrl === settings.serverUrl ? this.lastRun : undefined
    if (heartbeat.gatewayKeyActive && last?.settled && last.revision === heartbeat.configRevision) {
      this.publishRun({ ...last, status: { ...last.status, checkedAt } })
      return
    }
    const stored = this.distribution?.serverUrl === settings.serverUrl ? this.distribution : undefined
    try {
      const catalog = await this.request(settings, 'model-configs', sharingModelDistributionSchema, undefined, { signal })
      if (catalog.gatewayKeyActive && catalog.revision === stored?.appliedRevision) {
        // Already applied before this process started; show it without re-issuing a key.
        this.publishRun({ revision: catalog.revision, settled: true, status: { serverUrl: settings.serverUrl, checkedAt, status: 'applied',
          items: catalog.items.map(item => this.distributionItem(item, 'applied')) } })
        return
      }
      await this.applyDistribution(settings, catalog, checkedAt, signal)
    } catch (error) {
      if (signal.aborted) return
      this.publishRun({ revision: last?.revision, settled: false, status: { serverUrl: settings.serverUrl, checkedAt, status: 'failed',
        message: (error instanceof Error ? error.message : String(error)).slice(0, 500), items: last?.status.items ?? [] } })
    }
  }

  private distributionItem(item: z.infer<typeof sharingModelDistributionSchema>['items'][number], status: SharingDistributionItem['status'], message?: string): SharingDistributionItem {
    return { id: item.id, releaseId: item.releaseId, name: item.name, model: item.model, routeType: item.routeType, status, ...(message ? { message: message.slice(0, 500) } : {}) }
  }

  /** Contract apply step: key → upsert/delete profiles → persist managed ids → receipt → appliedRevision. */
  private async applyDistribution(settings: SharingSettings, catalog: z.infer<typeof sharingModelDistributionSchema>, checkedAt: string, signal: AbortSignal): Promise<void> {
    const key = catalog.items.some(item => item.routeType === 'gateway')
      ? (await this.request(settings, 'gateway-key', sharingGatewayKeySchema, {}, { signal })).key
      : undefined
    const ids = new Map(catalog.items.map(item => [item.id, managedModelProfileId(settings.serverUrl, item.id)]))
    const distributed = new Set(ids.values())
    const previous = this.distribution
    const result = await this.modelSettings!.applyManagedModelProfiles({
      upserts: catalog.items.map(item => ({
        id: ids.get(item.id)!, name: `${item.name} · ${item.model}`.slice(0, 64), baseUrl: item.baseURL, modelName: item.model, protocol: item.protocol,
        apiKey: item.routeType === 'gateway' ? { action: 'replace' as const, value: key! } : { action: 'keep' as const }
      })),
      // Includes every profile managed for a previous server URL.
      removeIds: (previous?.modelProfileIds ?? []).filter(id => !distributed.has(id))
    })
    const present = new Set(result.profileIds)
    await this.saveDistribution({ serverUrl: settings.serverUrl, modelProfileIds: [...distributed].filter(id => present.has(id)),
      ...(previous?.serverUrl === settings.serverUrl && previous.appliedRevision ? { appliedRevision: previous.appliedRevision } : {}) })
    let message: string | undefined
    if (result.changed) {
      try { await this.onModelProfilesChanged?.() }
      catch (error) { message = `模型配置已保存，但重新加载 Runtime 失败：${error instanceof Error ? error.message : String(error)}`.slice(0, 500) }
    }
    const items = catalog.items.map(item => this.distributionItem(item, result.errors[ids.get(item.id)!] ? 'failed' : 'applied', result.errors[ids.get(item.id)!]))
    await this.request(settings, 'receipts', z.undefined(), {
      revision: catalog.revision,
      results: items.slice(0, 500).map(item => ({ id: item.id, releaseId: item.releaseId, status: item.status, ...(item.message ? { message: item.message } : {}) }))
    }, { signal })
    const failed = items.some(item => item.status === 'failed')
    // Item failures keep appliedRevision so a restart retries; this process does not
    // retry the same revision every minute, which would rotate the device key each time.
    if (!failed) await this.saveDistribution({ ...this.distribution!, appliedRevision: catalog.revision })
    this.publishRun({ revision: catalog.revision, settled: true, status: { serverUrl: settings.serverUrl, checkedAt,
      status: failed || message ? 'failed' : 'applied', ...(message ? { message } : {}), items } })
  }
}
