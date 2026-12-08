import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { hostname } from 'node:os'
import { z } from 'zod'
import {
  sharingDeviceSchema, sharingIdSchema, sharingPublicationDraftSchema, sharingPublicationSchema,
  sharingSettingsInputSchema, sharingSettingsSchema, sharingRegistrationInputSchema,
  sharingGatewayKeySchema, sharingHeartbeatSchema, sharingModelDistributionSchema,
  type SharingCatalog, type SharingDistributionItem, type SharingDistributionStatus, type SharingSettings
} from '../shared/device-sharing-contracts'
import { assertSupportedSettingsVersion, isMissingFileError, writeJsonFileAtomically } from './settings-file-utils'
import type { RuntimeSettingsStore } from './runtime-settings-store'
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
const minSyncIntervalMs = 15_000, maxSyncIntervalMs = 60 * 60_000

/** Deterministic local profile id, shared with the former manual import so old imports become managed. */
export function managedModelProfileId(serverUrl: string, itemId: string): string {
  const hash = createHash('sha256').update(JSON.stringify([serverUrl, itemId])).digest('hex')
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`
}

type DistributionRun = { status: SharingDistributionStatus; revision?: string; settled: boolean }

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

  constructor(private readonly filePath: string, private readonly appVersion: string, private readonly timeoutMs = 10_000,
    private readonly modelSettings?: Pick<RuntimeSettingsStore, 'applyManagedModelProfiles'>,
    private readonly onModelProfilesChanged?: () => Promise<void> | void) {}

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
          const settings = { deviceId: randomUUID(), name: hostname(), serverUrl: 'http://127.0.0.1:8787' }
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
      if (next.serverUrl !== current.serverUrl) void this.syncDistribution(true)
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
      headers: { Authorization: `Bearer ${credential}`, 'X-Device-Id': settings.deviceId, ...(body === undefined || body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
      redirect: 'error',
      signal: options?.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(options.timeout ?? this.timeoutMs)]) : AbortSignal.timeout(options?.timeout ?? this.timeoutMs)
    })
    if (!response.ok) {
      const error = await response.json().catch(() => null) as { message?: string } | null
      throw new Error(`Sharing HTTP ${response.status}: ${error?.message ?? (response.status === 404 ? '请升级 ShareServer，以支持设备注册策略。' : response.statusText)}`)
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
  async chatPersona(input: unknown) {
    const value = personaChatSchema.parse(input)
    if (this.personaRequests.has(value.requestId)) throw new Error('分身请求已存在。')
    const controller = new AbortController()
    this.personaRequests.set(value.requestId, controller)
    try { return await this.request(await this.getSettings(), `personas/${encodeURIComponent(value.id)}/chat`, personaAnswerSchema, { message: value.message }, { signal: controller.signal, timeout: 125_000 }) }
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
    if (!await this.credential(settings)) return { devices: [], publications: [], registrationStatus: 'unregistered' }
    const identity = await this.request(settings, 'status', sharingDeviceSchema)
    const account = { ...(identity.authenticationMode ? { authenticationMode: identity.authenticationMode } : {}), ...(identity.member ? { member: identity.member } : {}) }
    if (identity.registrationStatus !== 'approved') return { devices: [], publications: [], registrationStatus: identity.registrationStatus ?? 'unregistered', ...account }
    const [devices, publications] = await Promise.all([
      this.request(settings, 'devices', z.object({ devices: z.array(sharingDeviceSchema) })),
      this.request(settings, 'publications', z.object({ publications: z.array(sharingPublicationSchema) }))
    ])
    return { ...devices, ...publications, registrationStatus: identity.registrationStatus, ...account }
  }

  async publish(input: unknown) {
    const draft = sharingPublicationDraftSchema.parse(input)
    const settings = await this.getSettings()
    return this.request(settings, 'publications', sharingPublicationSchema, {
      ...draft, id: randomUUID(), deviceId: settings.deviceId,
      permissions: draft.kind === 'knowledge' ? draft.permissions : { search: false, read: false, download: false }
    })
  }

  async revoke(input: unknown) {
    const id = sharingIdSchema.parse(input)
    const settings = await this.getSettings()
    const { publications } = await this.request(settings,
      `publications?deviceId=${encodeURIComponent(settings.deviceId)}`,
      z.object({ publications: z.array(sharingPublicationSchema) }))
    if (!publications.some(item => item.id === id && item.deviceId === settings.deviceId)) {
      throw new Error('Publication does not belong to this device ID')
    }
    return this.request(settings, `publications/${encodeURIComponent(id)}/revoke`, sharingPublicationSchema, {})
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
