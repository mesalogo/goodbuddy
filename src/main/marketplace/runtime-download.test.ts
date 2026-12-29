// @vitest-environment node
import { createHash, randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { downloadRuntimePackage, type RuntimeDownloadJob, type RuntimeDownloadProgress } from './runtime-download'

const content = randomBytes(300_000)
const cleanup: (() => Promise<unknown>)[] = []
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn() })

/** Serves `content` with single-range support, like ShareServer, unless `handler` answers first. */
async function setup(handler?: (request: IncomingMessage, response: ServerResponse) => boolean) {
  const requests: IncomingMessage['headers'][] = []
  const server = createServer((request, response) => {
    requests.push(request.headers)
    if (handler?.(request, response)) return
    const start = Number(/^bytes=(\d+)-$/u.exec(request.headers.range ?? '')?.[1] ?? 0)
    response.writeHead(request.headers.range ? 206 : 200, {
      'Content-Length': content.length - start,
      ...(request.headers.range ? { 'Content-Range': `bytes ${start}-${content.length - 1}/${content.length}` } : {})
    }).end(content.subarray(start))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  cleanup.push(() => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()) }))
  const directory = await mkdtemp(join(tmpdir(), 'goodbuddy-runtime-download-'))
  cleanup.push(() => rm(directory, { recursive: true, force: true }))
  const job: RuntimeDownloadJob = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/package`,
    destination: join(directory, 'package.partial'),
    size: content.length,
    sha512: `sha512-${createHash('sha512').update(content).digest('base64')}`
  }
  const progress: RuntimeDownloadProgress[] = []
  const download = (overrides: Partial<RuntimeDownloadJob> = {}, idleTimeoutMs?: number): Promise<void> =>
    downloadRuntimePackage({ ...job, ...overrides }, (value) => progress.push(value), { idleTimeoutMs })
  const isComplete = async (): Promise<boolean> => content.equals(await readFile(job.destination))
  return { job, requests, progress, download, isComplete }
}

it('downloads and verifies a package with the given credentials', async () => {
  const { requests, progress, download, isComplete } = await setup()
  await download({ headers: { Authorization: 'Bearer device' } })
  expect(await isComplete()).toBe(true)
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({ authorization: 'Bearer device', 'accept-encoding': 'identity' })
  expect(progress[0]).toEqual({ phase: 'downloading', completedBytes: 0 })
  expect(progress.at(-1)).toEqual({ phase: 'verifying', completedBytes: content.length })
})

it('continues a partial file and does not download a complete one again', async () => {
  const { job, requests, progress, download, isComplete } = await setup()
  await writeFile(job.destination, content.subarray(0, 100_000))
  await download()
  expect(requests.map(({ range }) => range)).toEqual(['bytes=100000-'])
  expect(progress[0]).toEqual({ phase: 'downloading', completedBytes: 100_000 })
  expect(await isComplete()).toBe(true)
  await download()
  expect(requests).toHaveLength(1)
})

it('starts over when the server ignores ranges, rejects the range, or the partial file is damaged', async () => {
  const ignoring = await setup((_request, response) => {
    response.writeHead(200, { 'Content-Length': content.length }).end(content)
    return true
  })
  await writeFile(ignoring.job.destination, content.subarray(0, 100))
  await ignoring.download()
  expect(await ignoring.isComplete()).toBe(true)

  const rejecting = await setup((request, response) => {
    if (!request.headers.range) return false
    response.writeHead(416).end()
    return true
  })
  await writeFile(rejecting.job.destination, content.subarray(0, 100))
  await rejecting.download()
  expect(rejecting.requests.map(({ range }) => range)).toEqual(['bytes=100-', undefined])
  expect(await rejecting.isComplete()).toBe(true)

  const damaged = await setup()
  await writeFile(damaged.job.destination, Buffer.alloc(100))
  await damaged.download()
  expect(damaged.requests.map(({ range }) => range)).toEqual(['bytes=100-', undefined])
  expect(await damaged.isComplete()).toBe(true)
})

it('rejects content that does not match the catalog', async () => {
  const { job, requests, download } = await setup()
  await expect(download({ sha512: `sha512-${'A'.repeat(86)}==` })).rejects.toThrow('校验失败')
  expect(requests).toHaveLength(1)
  await expect(stat(job.destination)).rejects.toThrow()
  await expect(download({ size: content.length + 1 })).rejects.toThrow('大小与商店目录不一致')
})

it('keeps the partial file when the connection drops or stalls', async () => {
  const dropped = await setup((request, response) => {
    if (request.headers.range) return false
    response.writeHead(200, { 'Content-Length': content.length })
    response.write(content.subarray(0, 100_000), () => setTimeout(() => response.destroy(), 50))
    return true
  })
  await expect(dropped.download()).rejects.toThrow('下载中断')
  expect((await stat(dropped.job.destination)).size).toBe(100_000)
  await dropped.download()
  expect(dropped.requests[1]!.range).toBe('bytes=100000-')
  expect(await dropped.isComplete()).toBe(true)

  const stalled = await setup((_request, response) => {
    response.writeHead(200, { 'Content-Length': content.length })
    response.write(content.subarray(0, 1000))
    return true
  })
  await expect(stalled.download({}, 200)).rejects.toThrow('长时间未收到数据')
  expect((await stat(stalled.job.destination)).size).toBe(1000)
})

it('explains refused downloads', async () => {
  let status = 401
  const { download } = await setup((_request, response) => {
    response.writeHead(status).end()
    return true
  })
  await expect(download()).rejects.toThrow('没有权限')
  status = 404
  await expect(download()).rejects.toThrow('已从商店移除')
  status = 500
  await expect(download()).rejects.toThrow('HTTP 500')
  await expect(download({ url: 'http://127.0.0.1:1/' })).rejects.toThrow('无法连接下载地址')
})

it('follows redirects for other hosts but never with device credentials', async () => {
  const target = await setup()
  const { requests, download, isComplete } = await setup((_request, response) => {
    response.writeHead(302, { Location: target.job.url }).end()
    return true
  })
  await expect(download({ headers: { Authorization: 'Bearer device' } })).rejects.toThrow('无法连接下载地址')
  expect(target.requests).toHaveLength(0)
  await download()
  expect(requests).toHaveLength(2)
  expect(target.requests).toHaveLength(1)
  expect(await isComplete()).toBe(true)
})
