import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { unzipSync, zipSync } from 'fflate'
import type { UpdateSource } from '../../shared/application-settings-contracts'
import {
  marketplaceRuntimeIds,
  marketplaceRuntimeIdSchema,
  type MarketplaceRuntimeId,
  type MarketplaceRuntimeInventory,
  type MarketplaceRuntimeItem,
  type MarketplaceRuntimeProgress
} from '../../shared/marketplace-runtime-contracts'
import { validateSecureDownloadUrl } from '../model-download-transport'
import {
  archiveRuntimeEntries,
  archiveRuntimeIds,
  isArchiveRuntime,
  marketplaceRuntimeLocks,
  npmTarballUrl,
  offlineTarballName,
  RUNTIME_ARCHIVE_MANIFEST,
  type ArchiveRuntimeId,
  type LockedNpmPackage,
  type ManagedRuntimeId,
  type MarketplaceRuntimeLock
} from './runtime-package-lock'
import {
  parseRuntimeArchiveManifest,
  type RuntimeArchiveExtraction,
  type RuntimeArchiveManifest
} from './runtime-archive'
import { readTarGz } from './tar-gz'

export const NPM_REGISTRIES: Record<UpdateSource, { registry: string; redirectHosts: readonly string[] }> = {
  github: { registry: 'https://registry.npmjs.org/', redirectHosts: [] },
  mirror: { registry: 'https://registry.npmmirror.com/', redirectHosts: ['cdn.npmmirror.com'] }
}
const OFFLINE_MANIFEST = 'runtime-package.json'
const INSTALLED_MANIFEST = 'goodbuddy-runtime.json'
const POINTER = 'current.json'
const MAXIMUM_TARBALL_BYTES = 64 * 1024 * 1024
const MAXIMUM_EXPANDED_BYTES = 256 * 1024 * 1024
const MAXIMUM_OFFLINE_BYTES = 256 * 1024 * 1024
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000
const EXCLUDED_FILES = /\.(?:map|d\.[cm]?ts)$/u

export type InstalledRuntime = {
  runtimeId: ManagedRuntimeId
  version: string
  rootDirectory: string
  entryPath: string
}

export type RuntimeInstallationLease = InstalledRuntime & { release: () => void }

export type RuntimeInstallManagerOptions = {
  userDataPath: string
  getUpdateSource: () => Promise<UpdateSource>
  /** Electron `net.fetch` in production so system proxies apply. */
  fetch: typeof fetch
  locks?: Record<MarketplaceRuntimeId, MarketplaceRuntimeLock>
  registries?: typeof NPM_REGISTRIES
  /** Starts the installed Runtime without calling a model; failure blocks publication. */
  selfCheck?: (runtime: InstalledRuntime, signal?: AbortSignal) => Promise<void>
  onChange?: (inventory: MarketplaceRuntimeInventory) => void
  /**
   * Read-only copies shipped with GoodBuddy, laid out as `<path>/<runtimeId>/<version>/`
   * (prepared by build/pi-resources.cjs). Used when no current user installation exists.
   * Archive Runtimes ship `<path>/<runtimeId>/runtime-archive.json` and the archive instead.
   */
  bundledRuntimesPath?: string
  /** Extracts an archive Runtime; production runs it on a worker thread. */
  extractArchive?: (job: RuntimeArchiveExtraction) => Promise<void>
}

type InstalledRecord = { version: string; rootDirectory: string; bytes: number }
type CurrentRecord = InstalledRecord & { source: 'bundled' | 'user' }

function message(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).replace(/\s+/gu, ' ').slice(0, 400) ||
    'Runtime 安装失败'
}

function integrityOf(bytes: Uint8Array): string {
  return `sha512-${createHash('sha512').update(bytes).digest('base64')}`
}

function isSafeRelativePath(path: string): boolean {
  return (
    path.length > 0 &&
    path.length <= 400 &&
    !path.includes('\\') &&
    !path.startsWith('/') &&
    path.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..' && !part.includes(':'))
  )
}

function keepFile(pkg: LockedNpmPackage, path: string): boolean {
  if (EXCLUDED_FILES.test(path)) return false
  return !pkg.keep || pkg.keep.some((entry) => (entry.endsWith('/') ? path.startsWith(entry) : path === entry))
}

/**
 * Installs pinned Runtime packages under `<userData>/runtimes/<id>/versions/<version>`.
 * Other Runtime state in `<userData>/runtimes/<id>/` (for example Pi's agent
 * directory) is left untouched by install, update and uninstall.
 */
export class RuntimeInstallManager {
  readonly #options: RuntimeInstallManagerOptions
  readonly #root: string
  readonly #locks: Record<MarketplaceRuntimeId, MarketplaceRuntimeLock>
  readonly #operations = new Map<ManagedRuntimeId, Promise<unknown>>()
  readonly #progress = new Map<MarketplaceRuntimeId, MarketplaceRuntimeProgress>()
  readonly #errors = new Map<MarketplaceRuntimeId, string>()
  readonly #leases = new Map<string, number>()
  readonly #startupCleanup: Promise<void>

  constructor(options: RuntimeInstallManagerOptions) {
    this.#options = options
    this.#root = resolve(options.userDataPath, 'runtimes')
    this.#locks = options.locks ?? marketplaceRuntimeLocks
    this.#startupCleanup = this.#cleanupInterrupted()
  }

  runtimeDirectory(runtimeId: ManagedRuntimeId): string {
    return join(this.#root, runtimeId)
  }

  #versionsRoot(runtimeId: ManagedRuntimeId): string {
    return join(this.runtimeDirectory(runtimeId), 'versions')
  }

  async #cleanupInterrupted(): Promise<void> {
    for (const runtimeId of [...marketplaceRuntimeIds, ...archiveRuntimeIds]) {
      const versions = this.#versionsRoot(runtimeId)
      const current = await readFile(join(this.runtimeDirectory(runtimeId), POINTER), 'utf8')
        .then((text) => (JSON.parse(text) as { version?: unknown }).version)
        .catch(() => undefined)
      // Interrupted staging and versions that were still leased when the previous run ended.
      for (const name of await readdir(versions).catch(() => [] as string[])) {
        if (name.startsWith('.') || (typeof current === 'string' && name !== current)) {
          await rm(join(versions, name), { recursive: true, force: true }).catch(() => undefined)
        }
      }
    }
  }

  #serialize<T>(runtimeId: ManagedRuntimeId, operation: () => Promise<T>): Promise<T> {
    const previous = this.#operations.get(runtimeId) ?? Promise.resolve()
    const next = previous.catch(() => undefined).then(operation)
    const tail = next.then(() => undefined, () => undefined)
    this.#operations.set(runtimeId, tail)
    void tail.then(() => {
      if (this.#operations.get(runtimeId) === tail) this.#operations.delete(runtimeId)
    })
    return next
  }

  async #readInstalled(runtimeId: ManagedRuntimeId): Promise<InstalledRecord | undefined> {
    await this.#startupCleanup
    let pointer: { version?: unknown }
    try {
      pointer = JSON.parse(await readFile(join(this.runtimeDirectory(runtimeId), POINTER), 'utf8')) as typeof pointer
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw new Error('Runtime 安装记录已损坏，请重新安装', { cause: error })
    }
    if (typeof pointer.version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(pointer.version)) {
      throw new Error('Runtime 安装记录已损坏，请重新安装')
    }
    const rootDirectory = join(this.#versionsRoot(runtimeId), pointer.version)
    const installed = JSON.parse(
      await readFile(join(rootDirectory, INSTALLED_MANIFEST), 'utf8').catch(() => {
        throw new Error('Runtime 安装文件缺失，请重新安装')
      })
    ) as { runtimeId?: unknown; version?: unknown; bytes?: unknown }
    if (installed.runtimeId !== runtimeId || installed.version !== pointer.version) {
      throw new Error('Runtime 安装记录不一致，请重新安装')
    }
    return {
      version: pointer.version,
      rootDirectory,
      bytes: typeof installed.bytes === 'number' ? installed.bytes : 0
    }
  }

  #toInstalled(runtimeId: ManagedRuntimeId, record: Pick<InstalledRecord, 'version' | 'rootDirectory'>): InstalledRuntime {
    const entry = isArchiveRuntime(runtimeId) ? archiveRuntimeEntries[runtimeId] : this.#locks[runtimeId].entry
    return {
      runtimeId,
      version: record.version,
      rootDirectory: record.rootDirectory,
      entryPath: join(record.rootDirectory, ...entry.split('/'))
    }
  }

  /** The shipped copy of the pinned version, when present and consistent. */
  async #readBundled(runtimeId: MarketplaceRuntimeId): Promise<InstalledRecord | undefined> {
    if (!this.#options.bundledRuntimesPath) return undefined
    const lock = this.#locks[runtimeId]
    const rootDirectory = join(resolve(this.#options.bundledRuntimesPath), runtimeId, lock.version)
    try {
      const manifest = JSON.parse(await readFile(join(rootDirectory, INSTALLED_MANIFEST), 'utf8')) as {
        runtimeId?: unknown
        version?: unknown
        bytes?: unknown
      }
      if (manifest.runtimeId !== runtimeId || manifest.version !== lock.version) return undefined
      await lstat(this.#toInstalled(runtimeId, { version: lock.version, rootDirectory }).entryPath)
      return { version: lock.version, rootDirectory, bytes: typeof manifest.bytes === 'number' ? manifest.bytes : 0 }
    } catch {
      return undefined
    }
  }

  /**
   * The copy to run: a user installation of the pinned version, otherwise the shipped one.
   * Throws the user installation's problem only when nothing usable exists.
   */
  async #readCurrent(runtimeId: MarketplaceRuntimeId): Promise<{
    current?: CurrentRecord
    user?: InstalledRecord
    userError?: unknown
    bundled?: InstalledRecord
  }> {
    const lock = this.#locks[runtimeId]
    let user: InstalledRecord | undefined
    let userError: unknown
    try {
      user = await this.#readInstalled(runtimeId)
    } catch (error) {
      userError = error
    }
    const bundled = await this.#readBundled(runtimeId)
    if (user && user.version === lock.version) return { current: { ...user, source: 'user' }, user, bundled }
    return { ...(bundled ? { current: { ...bundled, source: 'bundled' as const } } : {}), user, userError, bundled }
  }

  /** Keeps the installed version on disk until released. */
  async acquire(runtimeId: ManagedRuntimeId): Promise<RuntimeInstallationLease> {
    if (isArchiveRuntime(runtimeId)) return this.#lease(await this.#prepareArchive(runtimeId))
    await this.#operations.get(runtimeId)
    const { current, user, userError } = await this.#readCurrent(runtimeId)
    const lock = this.#locks[runtimeId]
    if (!current) {
      if (userError) throw userError
      if (!user) throw new Error(`${runtimeLabel(runtimeId)} 未安装，请在应用中心的 Runtime 页面安装`)
      throw new Error(`${runtimeLabel(runtimeId)} 需要更新到 ${lock.version}，请在应用中心的 Runtime 页面更新`)
    }
    const installed = this.#toInstalled(runtimeId, current)
    await lstat(installed.entryPath).catch(() => {
      throw new Error(`${runtimeLabel(runtimeId)} 安装文件缺失，请在应用中心重新安装`)
    })
    return this.#lease(installed)
  }

  #lease(installed: InstalledRuntime): RuntimeInstallationLease {
    const key = installed.rootDirectory
    this.#leases.set(key, (this.#leases.get(key) ?? 0) + 1)
    this.#emit()
    let released = false
    return {
      ...installed,
      release: () => {
        if (released) return
        released = true
        const count = (this.#leases.get(key) ?? 1) - 1
        if (count > 0) this.#leases.set(key, count)
        else this.#leases.delete(key)
        this.#emit()
      }
    }
  }

  /**
   * Extracts the archive shipped with GoodBuddy on first use. Later calls, and
   * later GoodBuddy versions shipping a byte-identical archive, reuse it; the
   * archive digest recorded at install time detects a changed archive that keeps
   * the same DSH version (for example, updated dependencies).
   */
  #prepareArchive(runtimeId: ArchiveRuntimeId): Promise<InstalledRuntime> {
    return this.#serialize(runtimeId, async () => {
      await this.#startupCleanup
      const bundled = await this.#readBundledArchive(runtimeId)
      const user = await this.#readInstalled(runtimeId).catch(() => undefined)
      if (user && user.version === bundled.manifest.version) {
        const installed = this.#toInstalled(runtimeId, user)
        const recorded = await readFile(join(user.rootDirectory, INSTALLED_MANIFEST), 'utf8')
          .then((text) => (JSON.parse(text) as { sha512?: unknown }).sha512, () => undefined)
        if (recorded === bundled.manifest.sha512 && await lstat(installed.entryPath).then(() => true, () => false)) {
          return installed
        }
      }
      const versions = this.#versionsRoot(runtimeId)
      await mkdir(versions, { recursive: true })
      const staging = join(versions, `.staging-${randomUUID()}`)
      try {
        // Production passes a worker; the in-process fallback (tests) loads tar on demand.
        const extract = this.#options.extractArchive ??
          (await import('./runtime-archive-extract')).extractRuntimeArchive
        await extract({
          archivePath: bundled.archivePath,
          destination: staging,
          sha512: bundled.manifest.sha512,
          bytes: bundled.manifest.bytes,
          expandedBytes: bundled.manifest.expandedBytes
        })
        const installed = this.#toInstalled(runtimeId, { version: bundled.manifest.version, rootDirectory: staging })
        await lstat(installed.entryPath).catch(() => {
          throw new Error(`${runtimeLabel(runtimeId)} 安装包缺少启动文件`)
        })
        await writeFile(
          join(staging, INSTALLED_MANIFEST),
          `${JSON.stringify({ runtimeId, version: bundled.manifest.version, bytes: bundled.manifest.expandedBytes, sha512: bundled.manifest.sha512 })}\n`
        )
        return await this.#publish(runtimeId, staging, bundled.manifest.version)
      } finally {
        await rm(staging, { recursive: true, force: true }).catch(() => undefined)
      }
    })
  }

  async #readBundledArchive(runtimeId: ArchiveRuntimeId): Promise<{ manifest: RuntimeArchiveManifest; archivePath: string }> {
    const directory = this.#options.bundledRuntimesPath
      ? join(resolve(this.#options.bundledRuntimesPath), runtimeId)
      : undefined
    const text = directory
      ? await readFile(join(directory, RUNTIME_ARCHIVE_MANIFEST), 'utf8').catch(() => undefined)
      : undefined
    if (!directory || text === undefined) {
      throw new Error(`未找到随 GoodBuddy 安装的 ${runtimeLabel(runtimeId)}，请重新安装 GoodBuddy`)
    }
    const manifest = parseRuntimeArchiveManifest(text, runtimeId)
    return { manifest, archivePath: join(directory, manifest.archive) }
  }

  async getInventory(): Promise<MarketplaceRuntimeInventory> {
    const runtimes: MarketplaceRuntimeItem[] = []
    for (const runtimeId of marketplaceRuntimeIds) runtimes.push(await this.#item(runtimeId))
    return { runtimes }
  }

  async #item(runtimeId: MarketplaceRuntimeId): Promise<MarketplaceRuntimeItem> {
    const lock = this.#locks[runtimeId]
    const progress = this.#progress.get(runtimeId) ?? null
    const { current, user, userError, bundled } = await this.#readCurrent(runtimeId)
    // A broken user copy only matters when there is no shipped copy to fall back to.
    const error = this.#errors.get(runtimeId) ?? (userError && !current ? message(userError) : null)
    const shown = current ?? user
    return {
      runtimeId,
      state: progress
        ? 'installing'
        : current
          ? 'installed'
          : userError
            ? 'broken'
            : user
              ? 'update-available'
              : 'not-installed',
      version: lock.version,
      installedVersion: shown?.version ?? null,
      installedBytes: shown?.bytes ?? null,
      source: current?.source ?? (user ? 'user' : null),
      bundledVersion: bundled?.version ?? null,
      downloadBytes: lock.packages.reduce((total, pkg) => total + pkg.size, 0),
      inUse: shown ? (this.#leases.get(shown.rootDirectory) ?? 0) > 0 : false,
      error,
      progress
    }
  }

  #emit(): void {
    if (!this.#options.onChange) return
    void this.getInventory().then(this.#options.onChange, () => undefined)
  }

  #setProgress(runtimeId: MarketplaceRuntimeId, progress?: MarketplaceRuntimeProgress): void {
    if (progress) this.#progress.set(runtimeId, progress)
    else this.#progress.delete(runtimeId)
    this.#emit()
  }

  /** Downloads the pinned tarballs and installs them. Also used for updates. */
  install(runtimeId: MarketplaceRuntimeId, signal?: AbortSignal): Promise<InstalledRuntime> {
    runtimeId = marketplaceRuntimeIdSchema.parse(runtimeId)
    return this.#run(runtimeId, async (staging) => {
      const tarballs = await this.#downloadAll(runtimeId, signal)
      return this.#installTarballs(runtimeId, tarballs, staging, signal)
    })
  }

  /** Installs an offline `.gbruntime` package exported by another GoodBuddy. */
  importArchive(runtimeId: MarketplaceRuntimeId, archivePath: string, signal?: AbortSignal): Promise<InstalledRuntime> {
    runtimeId = marketplaceRuntimeIdSchema.parse(runtimeId)
    return this.#run(runtimeId, async (staging) => {
      const status = await lstat(archivePath)
      if (!status.isFile() || status.size <= 0 || status.size > MAXIMUM_OFFLINE_BYTES) {
        throw new Error('离线安装包必须是大小受限的普通文件')
      }
      this.#setProgress(runtimeId, { phase: 'verifying', completedBytes: 0, totalBytes: status.size })
      let entries: Record<string, Uint8Array>
      try {
        entries = unzipSync(await readFile(archivePath))
      } catch {
        throw new Error('离线安装包不是有效的 GoodBuddy Runtime 包')
      }
      const lock = this.#locks[runtimeId]
      let manifest: { runtimeId?: unknown; version?: unknown }
      try {
        manifest = JSON.parse(Buffer.from(entries[OFFLINE_MANIFEST] ?? []).toString('utf8')) as typeof manifest
      } catch {
        throw new Error('离线安装包缺少有效的清单')
      }
      if (manifest.runtimeId !== runtimeId) throw new Error('离线安装包不属于所选 Runtime')
      if (manifest.version !== lock.version) {
        throw new Error(`离线安装包版本为 ${String(manifest.version)}，当前 GoodBuddy 需要 ${lock.version}`)
      }
      const tarballs = lock.packages.map((pkg) => {
        const bytes = entries[offlineTarballName(pkg)]
        if (!bytes) throw new Error(`离线安装包缺少 ${pkg.name}`)
        return bytes
      })
      return this.#installTarballs(runtimeId, tarballs, staging, signal)
    })
  }

  /** Writes an offline package for machines without registry access. */
  exportArchive(runtimeId: MarketplaceRuntimeId, destination: string, signal?: AbortSignal): Promise<void> {
    runtimeId = marketplaceRuntimeIdSchema.parse(runtimeId)
    return this.#serialize(runtimeId, async () => {
      try {
        const lock = this.#locks[runtimeId]
        const tarballs = await this.#downloadAll(runtimeId, signal)
        const files: Record<string, [Uint8Array, { level: 0 }]> = {
          [OFFLINE_MANIFEST]: [Buffer.from(`${JSON.stringify({ runtimeId, version: lock.version })}\n`), { level: 0 }]
        }
        lock.packages.forEach((pkg, index) => {
          files[offlineTarballName(pkg)] = [tarballs[index]!, { level: 0 }]
        })
        const temporary = `${destination}.${randomUUID()}.partial`
        await writeFile(temporary, zipSync(files), { flag: 'wx' })
        await rename(temporary, destination)
      } finally {
        this.#setProgress(runtimeId)
      }
    })
  }

  uninstall(runtimeId: MarketplaceRuntimeId): Promise<void> {
    runtimeId = marketplaceRuntimeIdSchema.parse(runtimeId)
    return this.#serialize(runtimeId, async () => {
      const versions = this.#versionsRoot(runtimeId)
      if ([...this.#leases.keys()].some((key) => key.startsWith(versions))) {
        throw new Error('Runtime 正在使用，请先结束相关对话后再卸载')
      }
      await rm(join(this.runtimeDirectory(runtimeId), POINTER), { force: true })
      await rm(versions, { recursive: true, force: true })
      this.#errors.delete(runtimeId)
      this.#emit()
    })
  }

  #run(
    runtimeId: MarketplaceRuntimeId,
    operation: (staging: string) => Promise<InstalledRuntime>
  ): Promise<InstalledRuntime> {
    return this.#serialize(runtimeId, async () => {
      this.#errors.delete(runtimeId)
      await this.#startupCleanup
      const versions = this.#versionsRoot(runtimeId)
      await mkdir(versions, { recursive: true })
      const staging = join(versions, `.staging-${randomUUID()}`)
      try {
        return await operation(staging)
      } catch (error) {
        this.#errors.set(runtimeId, message(error))
        throw error
      } finally {
        await rm(staging, { recursive: true, force: true }).catch(() => undefined)
        this.#setProgress(runtimeId)
      }
    })
  }

  async #downloadAll(runtimeId: MarketplaceRuntimeId, signal?: AbortSignal): Promise<Uint8Array[]> {
    const lock = this.#locks[runtimeId]
    const source = await this.#options.getUpdateSource()
    const registry = (this.#options.registries ?? NPM_REGISTRIES)[source]
    const totalBytes = lock.packages.reduce((total, pkg) => total + pkg.size, 0)
    let completedBefore = 0
    const tarballs: Uint8Array[] = []
    this.#setProgress(runtimeId, { phase: 'downloading', completedBytes: 0, totalBytes })
    for (const pkg of lock.packages) {
      const bytes = await this.#download(npmTarballUrl(registry.registry, pkg), registry.redirectHosts, pkg.size, signal, (done) =>
        this.#setProgress(runtimeId, { phase: 'downloading', completedBytes: completedBefore + done, totalBytes })
      )
      if (integrityOf(bytes) !== pkg.integrity) throw new Error(`${pkg.name} 下载完整性校验失败`)
      completedBefore += bytes.byteLength
      tarballs.push(bytes)
    }
    return tarballs
  }

  async #installTarballs(
    runtimeId: MarketplaceRuntimeId,
    tarballs: readonly Uint8Array[],
    staging: string,
    signal?: AbortSignal
  ): Promise<InstalledRuntime> {
    const lock = this.#locks[runtimeId]
    this.#setProgress(runtimeId, { phase: 'installing', completedBytes: 0, totalBytes: lock.packages.length })
    await mkdir(staging)
    let bytes = 0
    for (const [index, pkg] of lock.packages.entries()) {
      const tarball = tarballs[index]!
      if (integrityOf(tarball) !== pkg.integrity) throw new Error(`${pkg.name} 完整性校验失败`)
      const packageRoot = join(staging, 'node_modules', ...pkg.name.split('/'))
      for (const file of readTarGz(tarball, MAXIMUM_EXPANDED_BYTES)) {
        // npm tarballs place every file under a single top-level directory.
        const path = file.path.slice(file.path.indexOf('/') + 1)
        if (!isSafeRelativePath(path)) throw new Error(`${pkg.name} 包含不安全的路径`)
        if (!keepFile(pkg, path)) continue
        const target = join(packageRoot, ...path.split('/'))
        if (relative(packageRoot, target).startsWith('..')) throw new Error(`${pkg.name} 包含不安全的路径`)
        await mkdir(dirname(target), { recursive: true })
        await writeFile(target, file.data, { flag: 'wx' })
        bytes += file.data.byteLength
      }
      signal?.throwIfAborted()
      this.#setProgress(runtimeId, { phase: 'installing', completedBytes: index + 1, totalBytes: lock.packages.length })
    }
    await writeFile(
      join(staging, INSTALLED_MANIFEST),
      `${JSON.stringify({ runtimeId, version: lock.version, bytes, packages: lock.packages.map((pkg) => `${pkg.name}@${pkg.version}`) })}\n`
    )
    if (this.#options.selfCheck) {
      this.#setProgress(runtimeId, { phase: 'checking', completedBytes: 0, totalBytes: 0 })
      await this.#options.selfCheck(this.#toInstalled(runtimeId, { version: lock.version, rootDirectory: staging }), signal)
    }
    signal?.throwIfAborted()
    return this.#publish(runtimeId, staging, lock.version)
  }

  async #publish(runtimeId: ManagedRuntimeId, staging: string, version: string): Promise<InstalledRuntime> {
    const versions = this.#versionsRoot(runtimeId)
    const destination = join(versions, version)
    if ((this.#leases.get(destination) ?? 0) > 0) {
      throw new Error('该 Runtime 版本正在使用，请先结束相关对话后再重新安装')
    }
    const backup = join(versions, `.backup-${randomUUID()}`)
    const replaced = await rename(destination, backup).then(() => true, () => false)
    try {
      await rename(staging, destination)
    } catch (error) {
      if (replaced) await rename(backup, destination).catch(() => undefined)
      throw error
    }
    await rm(backup, { recursive: true, force: true }).catch(() => undefined)
    const pointer = join(this.runtimeDirectory(runtimeId), POINTER)
    const temporary = `${pointer}.${randomUUID()}.tmp`
    await writeFile(temporary, `${JSON.stringify({ version })}\n`)
    await rename(temporary, pointer)
    // Older versions still leased by a running session stay until the next install or startup.
    for (const name of await readdir(versions).catch(() => [] as string[])) {
      const path = join(versions, name)
      if (!name.startsWith('.') && name !== version && !this.#leases.get(path)) {
        await rm(path, { recursive: true, force: true }).catch(() => undefined)
      }
    }
    return this.#toInstalled(runtimeId, { version, rootDirectory: destination })
  }

  async #download(
    url: string,
    redirectHosts: readonly string[],
    expectedBytes: number,
    signal: AbortSignal | undefined,
    onProgress: (completedBytes: number) => void
  ): Promise<Uint8Array> {
    const controller = new AbortController()
    const abort = (): void => controller.abort(signal?.reason)
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    const timer = setTimeout(() => controller.abort(new DOMException('Runtime 下载超时', 'TimeoutError')), DOWNLOAD_TIMEOUT_MS)
    timer.unref?.()
    try {
      // Electron net.fetch cancels `redirect: 'manual'`, so follow redirects and check where they ended.
      const initial = validateSecureDownloadUrl(url, 'Runtime 包')
      const response = await this.#options.fetch(initial.href, {
        method: 'GET',
        redirect: 'follow',
        credentials: 'omit',
        cache: 'no-store',
        signal: controller.signal
      })
      const final = response.url ? new URL(response.url) : initial
      if (
        final.protocol !== 'https:' ||
        (final.hostname !== initial.hostname && !redirectHosts.includes(final.hostname))
      ) {
        await response.body?.cancel().catch(() => undefined)
        throw new Error('Runtime 下载被重定向到未声明的主机')
      }
      if (!response.ok || !response.body) {
        await response.body?.cancel().catch(() => undefined)
        throw new Error(`Runtime 下载失败：HTTP ${response.status}`)
      }
      const maximum = Math.min(expectedBytes, MAXIMUM_TARBALL_BYTES)
      const reader = response.body.getReader()
      const chunks: Uint8Array[] = []
      let total = 0
      try {
        while (true) {
          const result = await reader.read()
          if (result.done) break
          total += result.value.byteLength
          if (total > maximum) throw new Error('Runtime 下载大小与锁定版本不一致')
          chunks.push(result.value)
          onProgress(total)
        }
      } finally {
        await reader.cancel().catch(() => undefined)
      }
      return Buffer.concat(chunks, total)
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
  }
}

export function runtimeLabel(runtimeId: ManagedRuntimeId): string {
  return runtimeId === 'pi' ? 'Pi' : runtimeId === 'dsh' ? 'DS Web' : runtimeId
}
