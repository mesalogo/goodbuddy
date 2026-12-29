import { createHash } from 'node:crypto'
import { readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  storeRuntimeIds,
  type MarketplaceRuntimeId,
  type RuntimeStoreCatalog,
  type RuntimeStoreListing,
  type RuntimeStoreOffer
} from '../../shared/marketplace-runtime-contracts'
import { compareSemanticVersions } from '../../shared/semantic-version'
import type { StoreApp, StoreArtifact, StoreCatalogSource } from '../device-sharing-service'
import { matchesRuntimeHost, supportsAppVersion } from './runtime-archive'
import type { RuntimeDownloadJob, RuntimeDownloadProgress, RuntimeDownloadTask } from './runtime-download'
import type { RuntimeInstallManager } from './runtime-install-manager'

const UNFINISHED_DOWNLOAD_MAX_AGE_MS = 7 * 24 * 60 * 60_000

export type RuntimeStoreServiceOptions = {
  readCatalog: () => Promise<StoreCatalogSource>
  manager: Pick<RuntimeInstallManager, 'importArchive' | 'reportDownload' | 'reportDownloadFailure'>
  downloadsPath: string
  appVersion: string
  download: (job: RuntimeDownloadJob, report: (progress: RuntimeDownloadProgress) => void) => RuntimeDownloadTask
  releaseIdleRuntimes: () => Promise<void>
  platform?: string
  arch?: string
}

type StoreOperation = { phase: 'downloading' | 'installing'; cancelled: boolean; task?: RuntimeDownloadTask }
type Candidate = { version: string; artifact: StoreArtifact }

/** Newest first; versions GoodBuddy cannot compare are left out. */
function sortedByVersion<T extends { version: string }>(items: readonly T[]): T[] {
  return items
    .filter(({ version }) => {
      try {
        return compareSemanticVersions(version, version) === 0
      } catch {
        return false
      }
    })
    .sort((left, right) => compareSemanticVersions(right.version, left.version))
}

/** Reads the ShareServer catalog and installs Runtime packages from it. */
export class RuntimeStoreService {
  readonly #options: RuntimeStoreServiceOptions
  readonly #host: { platform: string; arch: string }
  readonly #active = new Map<MarketplaceRuntimeId, StoreOperation>()

  constructor(options: RuntimeStoreServiceOptions) {
    this.#options = options
    this.#host = { platform: options.platform ?? process.platform, arch: options.arch ?? process.arch }
  }

  async getCatalog(): Promise<RuntimeStoreCatalog> {
    const { serverUrl, headers, apps } = await this.#options.readCatalog()
    return {
      serverUrl,
      scope: headers ? 'device' : 'public',
      offers: storeRuntimeIds.flatMap((runtimeId) => this.#offer(runtimeId, apps) ?? []),
      listings: apps.filter((app) => !this.#installable(app)).map((app): RuntimeStoreListing => ({
        id: app.id,
        name: app.name,
        description: app.description,
        category: app.category,
        publisher: app.publisher,
        version: (sortedByVersion(app.versions)[0] ?? app.versions[0])?.version ?? null
      }))
    }
  }

  #installable(app: StoreApp): boolean {
    return app.versions.some(({ artifacts }) =>
      artifacts.some(({ runtimeId }) => (storeRuntimeIds as readonly string[]).includes(runtimeId)))
  }

  #candidates(runtimeId: MarketplaceRuntimeId, apps: readonly StoreApp[]): Candidate[] {
    return sortedByVersion(apps.flatMap((app) => app.versions.flatMap(({ version, artifacts }) =>
      artifacts.filter((artifact) => artifact.runtimeId === runtimeId).map((artifact) => ({ version, artifact })))))
  }

  /** The newest version this machine can run, preferring its own platform's package over a generic one. */
  #offer(runtimeId: MarketplaceRuntimeId, apps: readonly StoreApp[]): RuntimeStoreOffer | undefined {
    const candidates = this.#candidates(runtimeId, apps)
    if (!candidates.length) return undefined
    const offer = { runtimeId, artifactId: null, size: null, minAppVersion: null }
    const matching = candidates.filter(({ artifact }) => matchesRuntimeHost(artifact, this.#host))
    if (!matching.length) return { ...offer, status: 'unsupported-platform', version: candidates[0]!.version }
    const usable = matching.filter(({ artifact }) => supportsAppVersion(artifact.minAppVersion, this.#options.appVersion))
    if (!usable.length) {
      const { version, artifact } = matching[0]!
      return { ...offer, status: 'requires-app-update', version, minAppVersion: artifact.minAppVersion ?? null }
    }
    const specificity = ({ artifact }: Candidate): number =>
      Number(artifact.platform !== 'all') + Number(artifact.arch !== 'all')
    const { version, artifact } = usable
      .filter((candidate) => candidate.version === usable[0]!.version)
      .sort((left, right) => specificity(right) - specificity(left))[0]!
    return { ...offer, status: 'available', version, artifactId: artifact.id, size: artifact.size }
  }

  /** Downloads and installs a package; resolves false when the user cancelled the download. */
  async install({ runtimeId, artifactId }: { runtimeId: MarketplaceRuntimeId; artifactId: string }): Promise<boolean> {
    if (!storeRuntimeIds.includes(runtimeId)) throw new Error('此 Runtime 不能从商店安装')
    if (this.#active.has(runtimeId)) throw new Error('此 Runtime 正在下载')
    const operation: StoreOperation = { phase: 'downloading', cancelled: false }
    this.#active.set(runtimeId, operation)
    const { manager } = this.#options
    try {
      manager.reportDownload(runtimeId, { phase: 'downloading', completedBytes: 0, totalBytes: 0 })
      // Read again: the package may have been withdrawn, or this device's access may have changed.
      const source = await this.#options.readCatalog()
      const artifact = this.#candidates(runtimeId, source.apps).find((item) => item.artifact.id === artifactId)?.artifact
      if (!artifact) throw new Error('安装包已从商店移除，请刷新后重试')
      const job = this.#job(source, artifact)
      if (!operation.cancelled) {
        operation.task = this.#options.download(job, ({ phase, completedBytes }) =>
          manager.reportDownload(runtimeId, { phase, completedBytes, totalBytes: artifact.size }))
        await operation.task.completion
      }
      if (operation.cancelled) {
        manager.reportDownload(runtimeId)
        return false
      }
      operation.phase = 'installing'
      await this.#options.releaseIdleRuntimes()
      // A failed installation keeps the verified file, so a retry does not download it again.
      await manager.importArchive(runtimeId, job.destination)
      await rm(job.destination, { force: true }).catch(() => undefined)
      return true
    } catch (error) {
      if (operation.cancelled) {
        manager.reportDownload(runtimeId)
        return false
      }
      manager.reportDownloadFailure(runtimeId, error)
      throw error
    } finally {
      this.#active.delete(runtimeId)
    }
  }

  #job({ serverUrl, headers }: StoreCatalogSource, artifact: StoreArtifact): RuntimeDownloadJob {
    const onServer = artifact.url.startsWith('/')
    const url = new URL(onServer ? `${serverUrl}${artifact.url}` : artifact.url)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('安装包下载地址无效')
    return {
      url: url.href,
      // Device credentials never leave the ShareServer that issued the catalog.
      ...(onServer && headers ? { headers } : {}),
      // Named by content, so an unfinished file is only ever continued with the same package.
      destination: join(
        this.#options.downloadsPath,
        `${createHash('sha256').update(artifact.sha512).digest('hex').slice(0, 32)}.partial`
      ),
      size: artifact.size,
      sha512: artifact.sha512
    }
  }

  /** Stops a download; its partial file is kept for the next attempt. Has no effect once installation started. */
  async cancel(runtimeId: MarketplaceRuntimeId): Promise<void> {
    const operation = this.#active.get(runtimeId)
    if (operation?.phase !== 'downloading') return
    // Before the download starts there is no task yet; the flag stops it from starting.
    operation.cancelled = true
    await operation.task?.cancel()
  }

  /** Removes unfinished downloads nobody continued for a week. */
  async cleanupDownloads(now = Date.now()): Promise<void> {
    for (const name of await readdir(this.#options.downloadsPath).catch(() => [] as string[])) {
      const path = join(this.#options.downloadsPath, name)
      const file = await stat(path).catch(() => undefined)
      if (file?.isFile() && name.endsWith('.partial') && now - file.mtimeMs > UNFINISHED_DOWNLOAD_MAX_AGE_MS) {
        await rm(path, { force: true }).catch(() => undefined)
      }
    }
  }
}
