import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, rm, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Worker } from 'node:worker_threads'

export type RuntimeDownloadJob = {
  url: string
  /** Device credentials; set only for the ShareServer itself, and never sent across a redirect. */
  headers?: Record<string, string>
  /** Kept after a cancel or a lost connection, so the next attempt continues from it. */
  destination: string
  size: number
  /** `sha512-<base64>` of the whole file. */
  sha512: string
}
export type RuntimeDownloadProgress = { phase: 'downloading' | 'verifying'; completedBytes: number }
export type RuntimeDownloadTask = { completion: Promise<void>; cancel: () => Promise<void> }

const IDLE_TIMEOUT_MS = 60_000
const REPORT_INTERVAL_MS = 250

async function matchesDigest(path: string, sha512: string): Promise<boolean> {
  const hash = createHash('sha512')
  for await (const chunk of createReadStream(path, { highWaterMark: 1024 * 1024 })) hash.update(chunk as Buffer)
  return `sha512-${hash.digest('base64')}` === sha512
}

function httpError(status: number): Error {
  if (status === 401 || status === 403) return new Error('没有权限下载此安装包，请检查设备注册状态')
  if (status === 404) return new Error('安装包已从商店移除，请刷新后重试')
  return new Error(`下载失败：HTTP ${status}`)
}

/** Continues or starts the transfer; returns whether bytes from an earlier attempt were reused. */
async function transfer(
  job: RuntimeDownloadJob,
  report: (progress: RuntimeDownloadProgress) => void,
  transport: typeof fetch,
  idleTimeoutMs: number
): Promise<boolean> {
  let offset = await stat(job.destination).then((file) => file.size, () => 0)
  if (offset > job.size) {
    await rm(job.destination, { force: true })
    offset = 0
  }
  if (offset === job.size) return true
  report({ phase: 'downloading', completedBytes: offset })

  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const waitForData = (): void => {
    clearTimeout(timer)
    timer = setTimeout(() => controller.abort(new Error('下载长时间未收到数据，请重试')), idleTimeoutMs)
  }
  const request = (from: number): Promise<Response> => {
    waitForData()
    return transport(job.url, {
      headers: { 'Accept-Encoding': 'identity', ...job.headers, ...(from ? { Range: `bytes=${from}-` } : {}) },
      redirect: job.headers ? 'error' : 'follow',
      signal: controller.signal
    }).catch((error: unknown) => {
      throw controller.signal.aborted
        ? controller.signal.reason
        : new Error('无法连接下载地址，请检查网络后重试', { cause: error })
    })
  }
  try {
    let response = await request(offset)
    const resumed = response.status === 206 &&
      response.headers.get('content-range')?.startsWith(`bytes ${offset}-`) === true
    if (offset && !resumed && (response.status === 416 || response.status === 206)) {
      await response.body?.cancel()
      offset = 0
      response = await request(0)
    } else if (!resumed) offset = 0
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      throw httpError(response.status)
    }
    const declared = response.headers.get('content-length')
    if (declared !== null && offset + Number(declared) !== job.size) {
      await response.body.cancel()
      throw new Error('安装包大小与商店目录不一致')
    }
    const reader = response.body.getReader()
    const file = await open(job.destination, offset ? 'a' : 'w')
    let completed = offset
    let lastReport = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        waitForData()
        if (completed + value.byteLength > job.size) throw new Error('安装包大小与商店目录不一致')
        await file.writeFile(value)
        completed += value.byteLength
        if (Date.now() - lastReport >= REPORT_INTERVAL_MS) {
          lastReport = Date.now()
          report({ phase: 'downloading', completedBytes: completed })
        }
      }
    } catch (error) {
      if (controller.signal.aborted) throw controller.signal.reason
      if (error instanceof TypeError) throw new Error('下载中断，请重试', { cause: error })
      throw error
    } finally {
      await reader.cancel().catch(() => undefined)
      await file.close()
    }
    if (completed !== job.size) throw new Error('下载中断，请重试')
    return offset > 0
  } finally {
    clearTimeout(timer)
  }
}

/** Downloads a store package to `destination` and verifies it. Runs on the download worker. */
export async function downloadRuntimePackage(
  job: RuntimeDownloadJob,
  report: (progress: RuntimeDownloadProgress) => void,
  options: { transport?: typeof fetch; idleTimeoutMs?: number } = {}
): Promise<void> {
  await mkdir(dirname(job.destination), { recursive: true })
  try {
    for (;;) {
      const resumed = await transfer(job, report, options.transport ?? fetch, options.idleTimeoutMs ?? IDLE_TIMEOUT_MS)
      report({ phase: 'verifying', completedBytes: job.size })
      if (await matchesDigest(job.destination, job.sha512)) return
      await rm(job.destination, { force: true })
      // An earlier partial file may be the damaged part, so start over once without it.
      if (!resumed) throw new Error('安装包校验失败，请重新下载')
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOSPC') throw error
    await rm(job.destination, { force: true })
    throw new Error('磁盘空间不足，请清理后重试', { cause: error })
  }
}

/** Runs downloadRuntimePackage on a worker thread; cancelling keeps the partial file. */
export function runRuntimeDownloadWorker(
  workerPath: string,
  job: RuntimeDownloadJob,
  report: (progress: RuntimeDownloadProgress) => void
): RuntimeDownloadTask {
  const worker = new Worker(workerPath, { workerData: job })
  let failure: Error | undefined
  let done = false
  const completion = new Promise<void>((resolve, reject) => {
    worker.on('message', (message: { progress?: RuntimeDownloadProgress; done?: boolean; error?: string }) => {
      if (message.progress) report(message.progress)
      if (message.error) failure = new Error(message.error)
      if (message.done) done = true
    })
    worker.on('error', (error) => {
      failure = error instanceof Error ? error : new Error(String(error))
    })
    // Settle only after the worker exits and has released the partial file.
    worker.once('exit', () => {
      if (failure) reject(failure)
      else if (done) resolve()
      else reject(new Error('下载已停止'))
    })
  })
  return { completion, cancel: async () => { await worker.terminate() } }
}
