import { Worker } from 'node:worker_threads'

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
}

export type RuntimeArchiveExtraction = {
  archivePath: string
  destination: string
  sha512: string
  bytes: number
  expandedBytes: number
}

const positiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0

export function parseRuntimeArchiveManifest(text: string, runtimeId: string): RuntimeArchiveManifest {
  const value = JSON.parse(text) as Partial<RuntimeArchiveManifest>
  if (
    value.runtimeId !== runtimeId ||
    typeof value.version !== 'string' ||
    !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(value.version) ||
    typeof value.archive !== 'string' ||
    !/^[\w.-]+\.tar\.zst$/u.test(value.archive) ||
    typeof value.sha512 !== 'string' ||
    !/^sha512-[A-Za-z0-9+/]+={0,2}$/u.test(value.sha512) ||
    !positiveInteger(value.bytes) ||
    !positiveInteger(value.expandedBytes) ||
    !positiveInteger(value.files)
  ) {
    throw new Error('Runtime 安装包清单无效')
  }
  return value as RuntimeArchiveManifest
}

/** Runs xtractRuntimeArchive (runtime-archive-extract.ts) on a worker thread so Main stays responsive. */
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
