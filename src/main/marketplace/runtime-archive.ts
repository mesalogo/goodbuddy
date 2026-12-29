import { Worker } from 'node:worker_threads'
import { compareSemanticVersions } from '../../shared/semantic-version'

/**
 * Manifest shipped next to a prepared Runtime archive (build/native-dsh-resources.cjs).
 * `version` is the upstream package version. The installed copy records `sha512`,
 * so it is reused across GoodBuddy upgrades until the archive content changes.
 */
export type RuntimeArchiveManifest = {
  runtimeId: string
  version: string
  /** File name of the `tar.zst` archive in the same directory. */
  archive: string
  /** `sha512-<base64>` of the archive file. */
  sha512: string
  bytes: number
  expandedBytes: number
  files: number
  /** Store packages name their target; archives shipped with GoodBuddy leave it out. */
  platform?: string
  arch?: string
  /** Lowest GoodBuddy version whose adapter supports this package. */
  minAppVersion?: string
  /** Relative paths made executable after extraction: packages built on Windows carry no mode bits. */
  executables?: readonly string[]
}

export type RuntimeArchiveExtraction = {
  archivePath: string
  destination: string
  sha512: string
  bytes: number
  expandedBytes: number
  executables?: readonly string[]
}

const positiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0
const optional = (value: unknown, accepts: (text: string) => boolean): boolean =>
  value === undefined || (typeof value === 'string' && accepts(value))
const versionPattern = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u
/** A plain relative path: no drive, backslash, empty, `.` or `..` segment. */
const relativePath = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= 1024 &&
  !/[\\:\0]/u.test(value) &&
  value.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')

export function parseRuntimeArchiveManifest(text: string, runtimeId: string): RuntimeArchiveManifest {
  const value = JSON.parse(text) as Partial<RuntimeArchiveManifest>
  if (
    value.runtimeId !== runtimeId ||
    typeof value.version !== 'string' ||
    !versionPattern.test(value.version) ||
    typeof value.archive !== 'string' ||
    !/^[\w.-]+\.tar\.zst$/u.test(value.archive) ||
    typeof value.sha512 !== 'string' ||
    !/^sha512-[A-Za-z0-9+/]+={0,2}$/u.test(value.sha512) ||
    !positiveInteger(value.bytes) ||
    !positiveInteger(value.expandedBytes) ||
    !positiveInteger(value.files) ||
    !optional(value.platform, (text) => ['win32', 'darwin', 'linux', 'all'].includes(text)) ||
    !optional(value.arch, (text) => ['x64', 'arm64', 'all'].includes(text)) ||
    !optional(value.minAppVersion, (text) => versionPattern.test(text)) ||
    !(value.executables === undefined || (Array.isArray(value.executables) && value.executables.every(relativePath)))
  ) {
    throw new Error('Runtime 安装包清单无效')
  }
  return value as RuntimeArchiveManifest
}

export type RuntimeHost = { platform: string; arch: string; appVersion?: string }

export function matchesRuntimeHost(
  target: { platform?: string; arch?: string },
  host: Pick<RuntimeHost, 'platform' | 'arch'>
): boolean {
  return [undefined, 'all', host.platform].includes(target.platform) && [undefined, 'all', host.arch].includes(target.arch)
}

/** False when the package needs a newer GoodBuddy, or the versions cannot be compared. */
export function supportsAppVersion(minAppVersion: string | undefined, appVersion: string | undefined): boolean {
  if (!minAppVersion || !appVersion) return true
  try {
    return compareSemanticVersions(appVersion, minAppVersion) >= 0
  } catch {
    return false
  }
}

/** Runs extractRuntimeArchive (runtime-archive-extract.ts) on a worker thread so Main stays responsive. */
export function extractRuntimeArchiveInWorker(workerPath: string, job: RuntimeArchiveExtraction): Promise<void> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(workerPath, { workerData: job })
    let failure: Error | undefined
    let done = false
    worker.on('message', (message: { done?: boolean; error?: string }) => {
      if (message.error) failure = new Error(message.error)
      if (message.done) done = true
    })
    worker.on('error', (error) => {
      failure = error instanceof Error ? error : new Error(String(error))
    })
    // Settle only after the worker exits and has released its file handles.
    worker.once('exit', (code) => {
      if (failure) reject(failure)
      else if (!done || code !== 0) reject(new Error('Runtime 解压已中断'))
      else resolve()
    })
  })
}
