import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import {
  marketplaceRuntimeIds,
  marketplaceRuntimeIdSchema,
  type MarketplaceRuntimeId,
  type MarketplaceRuntimeInventory,
  type MarketplaceRuntimeItem,
  type MarketplaceRuntimeProgress,
  type RuntimePackageOrigin
} from '../../shared/marketplace-runtime-contracts'
import { isNewerVersion } from '../../shared/semantic-version'
import { archiveRuntimeEntries, RUNTIME_ARCHIVE_MANIFEST, type ManagedRuntimeId } from './runtime-package-lock'
import {
  matchesRuntimeHost,
  parseRuntimeArchiveManifest,
  supportsAppVersion,
  type RuntimeArchiveExtraction,
  type RuntimeArchiveManifest
} from './runtime-archive'

const INSTALLED_MANIFEST = 'goodbuddy-runtime.json'
const POINTER = 'current.json'
/** Present while a Runtime is uninstalled; a shipped archive alone does not make it installed then. */
const UNINSTALLED_MARKER = 'uninstalled'
/** Offline packages hold one prepared archive (DeepSeek Harness is about 130 MB). */
const MAXIMUM_OFFLINE_BYTES = 2 * 1024 * 1024 * 1024

export type InstalledRuntime = {
  runtimeId: ManagedRuntimeId
  version: string
  rootDirectory: string
  entryPath: string
}

export type RuntimeInstallationLease = InstalledRuntime & { release: () => void }

export type RuntimeInstallManagerOptions = {
  userDataPath: string
  onChange?: (inventory: MarketplaceRuntimeInventory) => void
  /**
   * Archives shipped with GoodBuddy: `<path>/<runtimeId>/runtime-archive.json` and the
   * `tar.zst` it names (build/pi-resources.cjs, build/native-dsh-resources.cjs).
   */
  bundledRuntimesPath?: string
  /** Extracts an archive; production runs it on a worker thread. */
  extractArchive?: (job: RuntimeArchiveExtraction) => Promise<void>
  /**
   * First run of a new GoodBuddy installation: every Runtime starts uninstalled
   * until the user installs it. Upgraded installations keep them installed.
   */
  freshInstall?: boolean
  /** Checked against a package's `minAppVersion`. */
  appVersion?: string
}

type InstalledRecord = {
  version: string
  rootDirectory: string
  bytes: number
  sha512: string
  origin: RuntimePackageOrigin
}
type BundledArchive = { manifest: RuntimeArchiveManifest; archivePath: string }

/** A recorded installation that cannot be used; `version` is known when the record itself was readable. */
class RuntimeInstallationError extends Error {
  constructor(message: string, readonly version?: string, options?: ErrorOptions) {
    super(message, options)
  }
}

/** False for versions that cannot be compared, so the shipped archive wins. */
function isNewer(version: string | undefined, than: string): boolean {
  return version !== undefined && isNewerVersion(version, than)
}

function message(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).replace(/\s+/gu, ' ').slice(0, 400) ||
    'Runtime 安装失败'
}

/**
 * Installs Runtimes by extracting their prepared archive under
 * `<userData>/runtimes/<id>/versions/<version>`. A shipped archive counts as
 * installed unless the user uninstalled it; the extraction is created on install
 * or first use and reused across upgrades until the archive changes. A newer
 * version installed from the store or an offline package replaces the shipped one
 * until GoodBuddy ships the same or a newer version. Other Runtime state in `<userData>/runtimes/<id>/` (for example Pi's agent
 * directory) is left untouched by install and uninstall.
 */
export class RuntimeInstallManager {
  readonly #options: RuntimeInstallManagerOptions
  readonly #root: string
  readonly #operations = new Map<ManagedRuntimeId, Promise<unknown>>()
  readonly #progress = new Map<MarketplaceRuntimeId, MarketplaceRuntimeProgress>()
  readonly #errors = new Map<MarketplaceRuntimeId, string>()
  /** Newer versions found damaged in this run; the shipped version replaced them. */
  readonly #damaged = new Map<ManagedRuntimeId, string>()
  readonly #leases = new Map<string, number>()
  readonly #uninstalled = new Set<ManagedRuntimeId>()
  readonly #startup: Promise<void>

  constructor(options: RuntimeInstallManagerOptions) {
    this.#options = options
    this.#root = resolve(options.userDataPath, 'runtimes')
    this.#startup = this.#prepareStartup()
  }

  runtimeDirectory(runtimeId: ManagedRuntimeId): string {
    return join(this.#root, runtimeId)
  }

  #versionsRoot(runtimeId: ManagedRuntimeId): string {
    return join(this.runtimeDirectory(runtimeId), 'versions')
  }

  async #prepareStartup(): Promise<void> {
    for (const runtimeId of marketplaceRuntimeIds) {
      if (this.#options.freshInstall) await this.#setUninstalled(runtimeId, true).catch(() => undefined)
      else if (await lstat(join(this.runtimeDirectory(runtimeId), UNINSTALLED_MARKER)).then(() => true, () => false)) {
        this.#uninstalled.add(runtimeId)
      }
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

  async #isUninstalled(runtimeId: ManagedRuntimeId): Promise<boolean> {
    await this.#startup
    const uninstalled = await lstat(join(this.runtimeDirectory(runtimeId), UNINSTALLED_MARKER)).then(() => true, () => false)
    if (uninstalled) this.#uninstalled.add(runtimeId)
    else this.#uninstalled.delete(runtimeId)
    return uninstalled
  }

  /** Runtimes last seen as uninstalled; read synchronously by Runtime resolution. */
  uninstalledRuntimeIds(): readonly ManagedRuntimeId[] {
    return [...this.#uninstalled]
  }

  async #setUninstalled(runtimeId: ManagedRuntimeId, uninstalled: boolean): Promise<void> {
    const marker = join(this.runtimeDirectory(runtimeId), UNINSTALLED_MARKER)
    if (uninstalled) this.#uninstalled.add(runtimeId)
    else this.#uninstalled.delete(runtimeId)
    if (!uninstalled) return rm(marker, { force: true })
    await mkdir(dirname(marker), { recursive: true })
    await writeFile(marker, '')
  }

  /** False after uninstall (or before the first install on a fresh installation): selectors leave it out. */
  async isSelectable(runtimeId: ManagedRuntimeId): Promise<boolean> {
    return !(await this.#isUninstalled(runtimeId))
  }

  async #readInstalled(runtimeId: ManagedRuntimeId): Promise<InstalledRecord | undefined> {
    await this.#startup
    let pointer: { version?: unknown }
    try {
      pointer = JSON.parse(await readFile(join(this.runtimeDirectory(runtimeId), POINTER), 'utf8')) as typeof pointer
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw new RuntimeInstallationError('Runtime 安装记录已损坏，请重新安装', undefined, { cause: error })
    }
    if (typeof pointer.version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(pointer.version)) {
      throw new RuntimeInstallationError('Runtime 安装记录已损坏，请重新安装')
    }
    const { version } = pointer
    const rootDirectory = join(this.#versionsRoot(runtimeId), pointer.version)
    const installed = await this.#readInstalledManifest(rootDirectory)
    if (!installed) throw new RuntimeInstallationError('Runtime 安装文件缺失，请重新安装', version)
    if (installed.runtimeId !== runtimeId || installed.version !== version) {
      throw new RuntimeInstallationError('Runtime 安装记录不一致，请重新安装', version)
    }
    const record = {
      version,
      rootDirectory,
      bytes: typeof installed.bytes === 'number' ? installed.bytes : 0,
      sha512: typeof installed.sha512 === 'string' ? installed.sha512 : '',
      // Installations made before the origin was recorded came from offline packages.
      origin: installed.origin === 'store' ? 'store' as const : 'offline' as const
    }
    if (!(await this.#entryExists(runtimeId, record))) {
      throw new RuntimeInstallationError('Runtime 安装文件缺失，请重新安装', version)
    }
    return record
  }

  async #readInstalledManifest(rootDirectory: string): Promise<
    { runtimeId?: unknown; version?: unknown; bytes?: unknown; sha512?: unknown; origin?: unknown } | undefined
  > {
    return readFile(join(rootDirectory, INSTALLED_MANIFEST), 'utf8')
      .then((text) => JSON.parse(text) as { version?: unknown })
      .catch(() => undefined)
  }

  #entryExists(runtimeId: ManagedRuntimeId, record: Pick<InstalledRecord, 'version' | 'rootDirectory'>): Promise<boolean> {
    return lstat(this.#toInstalled(runtimeId, record).entryPath).then(() => true, () => false)
  }

  #toInstalled(runtimeId: ManagedRuntimeId, record: Pick<InstalledRecord, 'version' | 'rootDirectory'>): InstalledRuntime {
    return {
      runtimeId,
      version: record.version,
      rootDirectory: record.rootDirectory,
      entryPath: join(record.rootDirectory, ...archiveRuntimeEntries[runtimeId].split('/'))
    }
  }

  /** Keeps the installed version on disk until released; extracts the shipped archive on first use. */
  async acquire(runtimeId: ManagedRuntimeId): Promise<RuntimeInstallationLease> {
    return this.#lease(await this.#prepare(runtimeId))
  }

  #lease(installed: InstalledRuntime): RuntimeInstallationLease {
    const key = installed.rootDirectory
    this.#leases.set(key, (this.#leases.get(key) ?? 0) + 1)
    let released = false
    return {
      ...installed,
      release: () => {
        if (released) return
        released = true
        const count = (this.#leases.get(key) ?? 1) - 1
        if (count > 0) this.#leases.set(key, count)
        else this.#leases.delete(key)
      }
    }
  }

  /**
   * Later calls, and later GoodBuddy versions shipping a byte-identical archive,
   * reuse the extraction; the archive digest recorded at install time detects a
   * changed archive that keeps the same version (for example, updated
   * dependencies). A newer installed version wins over the shipped archive; when its
   * files are damaged, the shipped one replaces it. Without a shipped archive, an
   * imported installation is used.
   */
  #prepare(runtimeId: ManagedRuntimeId): Promise<InstalledRuntime> {
    return this.#serialize(runtimeId, async () => {
      if (await this.#isUninstalled(runtimeId)) {
        throw new Error(`${runtimeLabel(runtimeId)} 未安装，请在商店中安装`)
      }
      const { bundled, user, userError, damagedVersion } = await this.#readArchiveState(runtimeId)
      if (user?.current) return this.#toInstalled(runtimeId, user)
      if (!bundled) {
        if (userError) throw userError
        throw new Error(`${runtimeLabel(runtimeId)} 未安装，请在商店中安装`)
      }
      if (damagedVersion) this.#damaged.set(runtimeId, damagedVersion)
      const staging = await this.#newStaging(runtimeId)
      try {
        return await this.#installArchive(runtimeId, bundled, staging)
      } finally {
        await rm(staging, { recursive: true, force: true }).catch(() => undefined)
        this.#setProgress(runtimeId)
      }
    })
  }

  async #newStaging(runtimeId: ManagedRuntimeId): Promise<string> {
    await this.#startup
    const versions = this.#versionsRoot(runtimeId)
    await mkdir(versions, { recursive: true })
    return join(versions, `.staging-${randomUUID()}`)
  }

  /** Verifies and extracts a prepared archive into `staging`, then publishes it. */
  async #installArchive(
    runtimeId: ManagedRuntimeId,
    source: BundledArchive,
    staging: string,
    origin?: RuntimePackageOrigin
  ): Promise<InstalledRuntime> {
    const { manifest, archivePath } = source
    // A running conversation keeps its version directory; switch back to it instead of replacing it.
    const existing = join(this.#versionsRoot(runtimeId), manifest.version)
    if (
      this.#leases.has(existing) &&
      (await this.#readInstalledManifest(existing))?.sha512 === manifest.sha512 &&
      (await this.#entryExists(runtimeId, { version: manifest.version, rootDirectory: existing }))
    ) {
      return this.#activate(runtimeId, manifest.version)
    }
    this.#setProgress(runtimeId, { phase: 'installing', completedBytes: 0, totalBytes: 0 })
    // Production passes a worker; the in-process fallback (tests) loads tar on demand.
    const extract = this.#options.extractArchive ??
      (await import('./runtime-archive-extract')).extractRuntimeArchive
    await extract({
      archivePath,
      destination: staging,
      sha512: manifest.sha512,
      bytes: manifest.bytes,
      expandedBytes: manifest.expandedBytes,
      ...(manifest.executables ? { executables: manifest.executables } : {})
    })
    const installed = this.#toInstalled(runtimeId, { version: manifest.version, rootDirectory: staging })
    await lstat(installed.entryPath).catch(() => {
      throw new Error(`${runtimeLabel(runtimeId)} 安装包缺少启动文件`)
    })
    await writeFile(
      join(staging, INSTALLED_MANIFEST),
      `${JSON.stringify({
        runtimeId,
        version: manifest.version,
        bytes: manifest.expandedBytes,
        sha512: manifest.sha512,
        ...(origin ? { origin } : {})
      })}\n`
    )
    return this.#publish(runtimeId, staging, manifest.version)
  }

  async #readBundledArchive(runtimeId: ManagedRuntimeId): Promise<BundledArchive | undefined> {
    if (!this.#options.bundledRuntimesPath) return undefined
    const directory = join(resolve(this.#options.bundledRuntimesPath), runtimeId)
    try {
      const manifest = parseRuntimeArchiveManifest(await readFile(join(directory, RUNTIME_ARCHIVE_MANIFEST), 'utf8'), runtimeId)
      return { manifest, archivePath: join(directory, manifest.archive) }
    } catch {
      return undefined
    }
  }

  /**
   * The shipped archive and the user installation. With a shipped archive, an
   * installation is current when it is newer or was extracted from that archive.
   */
  async #readArchiveState(runtimeId: ManagedRuntimeId): Promise<{
    bundled?: BundledArchive
    user?: InstalledRecord & { current: boolean }
    userError?: unknown
    /** Set when the unusable installation was newer than the shipped archive. */
    damagedVersion?: string
  }> {
    const bundled = await this.#readBundledArchive(runtimeId)
    let record: InstalledRecord | undefined
    try {
      record = await this.#readInstalled(runtimeId)
    } catch (userError) {
      const version = userError instanceof RuntimeInstallationError ? userError.version : undefined
      return {
        bundled,
        userError,
        ...(bundled && isNewer(version, bundled.manifest.version) ? { damagedVersion: version } : {})
      }
    }
    if (!record) return { bundled }
    const current = !bundled ||
      isNewer(record.version, bundled.manifest.version) ||
      (record.version === bundled.manifest.version && record.sha512 === bundled.manifest.sha512)
    return { bundled, user: { ...record, current } }
  }

  async getInventory(): Promise<MarketplaceRuntimeInventory> {
    const runtimes: MarketplaceRuntimeItem[] = []
    for (const runtimeId of marketplaceRuntimeIds) runtimes.push(await this.#item(runtimeId))
    return { runtimes }
  }

  /**
   * A shipped archive means the Runtime is installed unless the user uninstalled
   * it: the extraction under userData is only a cache that `acquire` creates or
   * repairs. A newer installed version, or any installation without a shipped
   * archive, is reported with the origin of its package.
   */
  async #item(runtimeId: ManagedRuntimeId): Promise<MarketplaceRuntimeItem> {
    const progress = this.#progress.get(runtimeId) ?? null
    const uninstalled = await this.#isUninstalled(runtimeId)
    const { bundled, user, userError, damagedVersion } = await this.#readArchiveState(runtimeId)
    const damaged = damagedVersion ?? this.#damaged.get(runtimeId)
    const common = {
      runtimeId,
      bundledVersion: bundled?.manifest.version ?? null,
      selectable: !uninstalled,
      progress
    }
    if (uninstalled) {
      return {
        ...common,
        state: progress ? 'installing' : 'not-installed',
        version: bundled?.manifest.version ?? '',
        installedVersion: null,
        installedBytes: null,
        source: null,
        error: this.#errors.get(runtimeId) ?? null
      }
    }
    if (bundled && !(user?.current && isNewer(user.version, bundled.manifest.version))) {
      return {
        ...common,
        ...(damaged ? { damagedVersion: damaged } : {}),
        state: progress ? 'installing' : 'installed',
        version: bundled.manifest.version,
        installedVersion: bundled.manifest.version,
        installedBytes: user?.current ? user.bytes : bundled.manifest.expandedBytes,
        source: 'bundled',
        error: this.#errors.get(runtimeId) ?? null
      }
    }
    return {
      ...common,
      state: progress ? 'installing' : user ? 'installed' : userError ? 'broken' : 'not-installed',
      version: user?.version ?? '',
      installedVersion: user?.version ?? null,
      installedBytes: user?.bytes ?? null,
      source: user?.origin ?? null,
      error: this.#errors.get(runtimeId) ?? (userError ? message(userError) : null)
    }
  }

  #emit(): void {
    if (!this.#options.onChange) return
    void this.getInventory().then(this.#options.onChange, () => undefined)
  }

  /** Shows a store download on the Runtime; installed versions stay usable until the package is installed. */
  reportDownload(runtimeId: MarketplaceRuntimeId, progress?: MarketplaceRuntimeProgress): void {
    this.#errors.delete(runtimeId)
    this.#setProgress(runtimeId, progress)
  }

  reportDownloadFailure(runtimeId: MarketplaceRuntimeId, error: unknown): void {
    this.#errors.set(runtimeId, message(error))
    this.#setProgress(runtimeId)
  }

  #isLeased(runtimeId: ManagedRuntimeId): boolean {
    const versions = this.#versionsRoot(runtimeId) + sep
    return [...this.#leases.keys()].some((key) => key.startsWith(versions))
  }

  #setProgress(runtimeId: MarketplaceRuntimeId, progress?: MarketplaceRuntimeProgress): void {
    if (progress) this.#progress.set(runtimeId, progress)
    else this.#progress.delete(runtimeId)
    this.#emit()
  }

  /** Extracts the shipped archive now and makes the Runtime selectable again. */
  install(runtimeId: MarketplaceRuntimeId): Promise<InstalledRuntime> {
    runtimeId = marketplaceRuntimeIdSchema.parse(runtimeId)
    const id = runtimeId
    return this.#run(id, async (staging) => {
      const bundled = await this.#readBundledArchive(id)
      if (!bundled) throw new Error(`当前 GoodBuddy 未自带 ${runtimeLabel(id)} 安装包，请导入离线包`)
      const { user } = await this.#readArchiveState(id)
      if (user?.current && !(await this.#isUninstalled(id))) return this.#toInstalled(id, user)
      return this.#installArchive(id, bundled, staging)
    })
  }

  /** Goes back to the shipped version and removes the newer one once no conversation uses it. */
  restoreBundled(runtimeId: MarketplaceRuntimeId): Promise<InstalledRuntime> {
    runtimeId = marketplaceRuntimeIdSchema.parse(runtimeId)
    const id = runtimeId
    return this.#run(id, async (staging) => {
      if (await this.#isUninstalled(id)) throw new Error(`${runtimeLabel(id)} 未安装`)
      const bundled = await this.#readBundledArchive(id)
      if (!bundled) throw new Error(`当前 GoodBuddy 未自带 ${runtimeLabel(id)} 安装包，无法恢复`)
      return this.#installArchive(id, bundled, staging)
    })
  }

  /** Version offered for install and export: the shipped archive's, otherwise the imported one. */
  async runtimeVersion(runtimeId: MarketplaceRuntimeId): Promise<string> {
    runtimeId = marketplaceRuntimeIdSchema.parse(runtimeId)
    const bundled = await this.#readBundledArchive(runtimeId)
    return bundled?.manifest.version ?? (await this.#readInstalled(runtimeId).catch(() => undefined))?.version ?? ''
  }

  /**
   * Installs a `.gbruntime` package downloaded from the store or exported by another
   * GoodBuddy: a plain tar of the manifest and `tar.zst` archive. When this GoodBuddy
   * ships the Runtime, the package must be newer or identical, since the shipped
   * copy is used otherwise.
   */
  importArchive(
    runtimeId: MarketplaceRuntimeId,
    packagePath: string,
    origin: RuntimePackageOrigin = 'offline'
  ): Promise<InstalledRuntime> {
    runtimeId = marketplaceRuntimeIdSchema.parse(runtimeId)
    const id = runtimeId
    return this.#run(id, async (staging) => {
      const status = await lstat(packagePath)
      if (!status.isFile() || status.size <= 0 || status.size > MAXIMUM_OFFLINE_BYTES) {
        throw new Error('离线安装包必须是大小受限的普通文件')
      }
      this.#setProgress(id, { phase: 'verifying', completedBytes: 0, totalBytes: status.size })
      const unpacked = `${staging}-package`
      try {
        const { readRuntimeArchivePackage } = await import('./runtime-archive-extract')
        await readRuntimeArchivePackage(packagePath, unpacked).catch(() => {
          throw new Error('离线安装包不是有效的 GoodBuddy Runtime 包')
        })
        let manifest: RuntimeArchiveManifest
        try {
          manifest = parseRuntimeArchiveManifest(await readFile(join(unpacked, RUNTIME_ARCHIVE_MANIFEST), 'utf8'), id)
        } catch {
          throw new Error('离线安装包缺少有效的清单或不属于所选 Runtime')
        }
        if (!matchesRuntimeHost(manifest, process)) {
          throw new Error(`安装包适用于 ${manifest.platform}/${manifest.arch}，不支持本机的 ${process.platform}/${process.arch}`)
        }
        if (!supportsAppVersion(manifest.minAppVersion, this.#options.appVersion)) {
          throw new Error(`安装包需要 GoodBuddy ${manifest.minAppVersion} 或更高版本，请先更新 GoodBuddy`)
        }
        const bundled = await this.#readBundledArchive(id)
        if (bundled && !isNewer(manifest.version, bundled.manifest.version)) {
          if (manifest.version !== bundled.manifest.version) {
            throw new Error(`安装包版本 ${manifest.version} 低于当前 GoodBuddy 自带的 ${bundled.manifest.version}`)
          }
          if (manifest.sha512 !== bundled.manifest.sha512) {
            throw new Error(`安装包与当前 GoodBuddy 自带的 ${bundled.manifest.version} 版本相同，但内容不一致`)
          }
        }
        return await this.#installArchive(id, { manifest, archivePath: join(unpacked, manifest.archive) }, staging, origin)
      } finally {
        await rm(unpacked, { recursive: true, force: true }).catch(() => undefined)
      }
    })
  }

  /** Writes the shipped archive as an offline package for another machine. */
  exportArchive(runtimeId: MarketplaceRuntimeId, destination: string): Promise<void> {
    runtimeId = marketplaceRuntimeIdSchema.parse(runtimeId)
    const id = runtimeId
    return this.#serialize(id, async () => {
      const temporary = `${destination}.${randomUUID()}.partial`
      try {
        const bundled = await this.#readBundledArchive(id)
        if (!bundled) throw new Error(`当前 GoodBuddy 未自带 ${runtimeLabel(id)} 安装包，无法导出`)
        const { writeRuntimeArchivePackage } = await import('./runtime-archive-extract')
        await writeRuntimeArchivePackage(dirname(bundled.archivePath), [RUNTIME_ARCHIVE_MANIFEST, bundled.manifest.archive], temporary)
        await rename(temporary, destination)
      } finally {
        await rm(temporary, { force: true }).catch(() => undefined)
      }
    })
  }

  /** Removes the extraction and keeps the Runtime out of selectors until it is installed again. */
  uninstall(runtimeId: MarketplaceRuntimeId): Promise<void> {
    runtimeId = marketplaceRuntimeIdSchema.parse(runtimeId)
    const id = runtimeId
    return this.#serialize(id, async () => {
      const versions = this.#versionsRoot(id)
      if (this.#isLeased(id)) {
        throw new Error(`${runtimeLabel(id)} 正在使用，请等回答结束并关闭其终端后再卸载`)
      }
      await this.#startup
      await this.#setUninstalled(id, true)
      await rm(join(this.runtimeDirectory(id), POINTER), { force: true })
      await rm(versions, { recursive: true, force: true })
      this.#errors.delete(id)
      this.#damaged.delete(id)
      this.#emit()
    })
  }

  #run(
    runtimeId: MarketplaceRuntimeId,
    operation: (staging: string) => Promise<InstalledRuntime>
  ): Promise<InstalledRuntime> {
    return this.#serialize(runtimeId, async () => {
      this.#errors.delete(runtimeId)
      const staging = await this.#newStaging(runtimeId)
      try {
        const installed = await operation(staging)
        await this.#setUninstalled(runtimeId, false)
        this.#damaged.delete(runtimeId)
        return installed
      } catch (error) {
        this.#errors.set(runtimeId, message(error))
        throw error
      } finally {
        await rm(staging, { recursive: true, force: true }).catch(() => undefined)
        this.#setProgress(runtimeId)
      }
    })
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
    return this.#activate(runtimeId, version)
  }

  /** Makes an extracted version current and removes the ones no conversation uses. */
  async #activate(runtimeId: ManagedRuntimeId, version: string): Promise<InstalledRuntime> {
    const versions = this.#versionsRoot(runtimeId)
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
    return this.#toInstalled(runtimeId, { version, rootDirectory: join(versions, version) })
  }
}

export function runtimeLabel(runtimeId: ManagedRuntimeId): string {
  return runtimeId === 'pi' ? 'Pi' : runtimeId === 'dsh' ? 'DeepSeek Harness' : runtimeId
}
