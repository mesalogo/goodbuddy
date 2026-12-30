// @vitest-environment node
import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { StoreApp, StoreArtifact, StoreCatalogSource } from '../device-sharing-service'
import type { RuntimeDownloadJob, RuntimeDownloadProgress, RuntimeDownloadTask } from './runtime-download'
import { RuntimeStoreService } from './runtime-store-service'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

const artifact = (id: string, overrides: Partial<StoreArtifact> = {}): StoreArtifact => ({
  id, runtimeId: 'pi', platform: 'all', arch: 'all', size: 10, sha512: `sha512-${'A'.repeat(86)}==`,
  url: `/api/v1/device-sharing/store/artifacts/${id}`, ...overrides
})
const app = (id: string, versions: Record<string, StoreArtifact[]>, category = 'runtime'): StoreApp => ({
  id, name: id, description: `${id} description`, category, publisher: 'Ops',
  versions: Object.entries(versions).map(([version, artifacts]) => ({ version, artifacts }))
})

async function setup(apps: StoreApp[], source: Partial<StoreCatalogSource> = {}) {
  const downloadsPath = await mkdtemp(join(tmpdir(), 'goodbuddy-runtime-store-'))
  roots.push(downloadsPath)
  const events: string[] = []
  const manager = {
    importArchive: vi.fn<(runtimeId: string, path: string, origin?: string) => Promise<never>>(async () => { events.push('import'); return {} as never }),
    reportDownload: vi.fn(),
    reportDownloadFailure: vi.fn()
  }
  const readCatalog = vi.fn(async (): Promise<StoreCatalogSource> => ({ serverUrl: 'http://10.0.0.2:8088', member: true, apps, ...source }))
  const download = vi.fn((job: RuntimeDownloadJob, report: (progress: RuntimeDownloadProgress) => void): RuntimeDownloadTask => ({
    completion: writeFile(job.destination, 'package').then(() => report({ phase: 'verifying', completedBytes: job.size })),
    cancel: async () => undefined
  }))
  const service = new RuntimeStoreService({
    readCatalog, manager, downloadsPath, appVersion: '0.19.0', download,
    releaseIdleRuntimes: async () => { events.push('release') },
    platform: 'linux', arch: 'x64'
  })
  return { service, manager, readCatalog, download, downloadsPath, events }
}

describe('RuntimeStoreService catalog', () => {
  const offers = async (versions: Record<string, StoreArtifact[]>) =>
    (await (await setup([app('Pi', versions)])).service.getCatalog()).offers

  it('offers the newest version this machine can run', async () => {
    expect(await offers({
      '1.9.0': [artifact('old')],
      '1.12.0': [artifact('generic'), artifact('exact', { platform: 'linux', arch: 'x64', size: 20 })],
      '1.13.0': [artifact('windows', { platform: 'win32' })],
      '1.14.0': [artifact('future', { minAppVersion: '0.20.0' })],
      latest: [artifact('unversioned')]
    })).toEqual([{ runtimeId: 'pi', status: 'available', version: '1.12.0', artifactId: 'exact', size: 20, minAppVersion: null }])
  })

  it('explains why no version can be used', async () => {
    expect(await offers({ '1.12.0': [artifact('windows', { platform: 'win32' })] }))
      .toMatchObject([{ status: 'unsupported-platform', version: '1.12.0', artifactId: null }])
    expect(await offers({ '1.12.0': [artifact('future', { minAppVersion: '0.20.0' })] }))
      .toMatchObject([{ status: 'requires-app-update', version: '1.12.0', minAppVersion: '0.20.0', artifactId: null }])
  })

  it('offers only what it can install and keeps credentials in Main', async () => {
    const { service } = await setup([
      app('Pi', { '1.12.0': [artifact('pi')] }),
      app('Codex', { '0.9.0': [], '0.10.0': [artifact('codex', { runtimeId: 'codex' })] }),
      app('DSH', { '1.0.0': [artifact('dsh', { runtimeId: 'dsh' })] }),
      app('Writing', {}, 'skill')
    ], { headers: { Authorization: 'Bearer device' } })
    const catalog = await service.getCatalog()
    expect(catalog).toMatchObject({ serverUrl: 'http://10.0.0.2:8088', scope: 'device' })
    expect(catalog.offers.map(({ runtimeId }) => runtimeId)).toEqual(['pi'])
    expect(JSON.stringify(catalog)).not.toContain('Bearer')
  })

  it('tells a device without a member and one without access apart', async () => {
    const scope = async (source: Partial<StoreCatalogSource>) => (await (await setup([], source)).service.getCatalog()).scope
    expect(await scope({ headers: { Authorization: 'Bearer device' }, member: false })).toBe('anonymous')
    expect(await scope({ member: false })).toBe('public')
    expect(await scope({ member: false, connected: false })).toBe('none')
  })
})

describe('RuntimeStoreService install', () => {
  it('downloads with device credentials, closes idle Runtimes, installs, and removes the package', async () => {
    const headers = { Authorization: 'Bearer device', 'X-Device-Id': 'id' }
    const { service, manager, download, downloadsPath, events } = await setup([app('Pi', { '1.12.0': [artifact('a')] })], { headers })
    expect(await service.install({ runtimeId: 'pi', artifactId: 'a' })).toBe(true)
    const job = download.mock.calls[0]![0]
    expect(job).toMatchObject({ url: 'http://10.0.0.2:8088/api/v1/device-sharing/store/artifacts/a', headers, size: 10 })
    expect(manager.reportDownload).toHaveBeenLastCalledWith('pi', { phase: 'verifying', completedBytes: 10, totalBytes: 10 })
    expect(events).toEqual(['release', 'import'])
    expect(manager.importArchive).toHaveBeenCalledWith('pi', job.destination, 'store')
    expect(await readdir(downloadsPath)).toEqual([])
  })

  it('never sends device credentials to another address', async () => {
    const { service, download } = await setup(
      [app('Pi', { '1.12.0': [artifact('oss', { url: 'https://oss.example.com/pi.gbruntime' })] })],
      { headers: { Authorization: 'Bearer device' } }
    )
    await service.install({ runtimeId: 'pi', artifactId: 'oss' })
    expect(download.mock.calls[0]![0]).toMatchObject({ url: 'https://oss.example.com/pi.gbruntime' })
    expect(download.mock.calls[0]![0].headers).toBeUndefined()
  })

  it('refuses withdrawn packages, other protocols, and Runtimes that only ship with GoodBuddy', async () => {
    const { service, manager, download } = await setup([app('Pi', { '1.12.0': [artifact('file', { url: 'file:///etc/passwd' })] })])
    await expect(service.install({ runtimeId: 'pi', artifactId: 'gone' })).rejects.toThrow('已从商店移除')
    expect(manager.reportDownloadFailure).toHaveBeenCalledWith('pi', expect.objectContaining({ message: expect.stringContaining('已从商店移除') }))
    await expect(service.install({ runtimeId: 'pi', artifactId: 'file' })).rejects.toThrow('下载地址无效')
    await expect(service.install({ runtimeId: 'dsh', artifactId: 'file' })).rejects.toThrow('不能从商店安装')
    expect(download).not.toHaveBeenCalled()
  })

  it('keeps the verified package when installation fails', async () => {
    const { service, manager, downloadsPath } = await setup([app('Pi', { '1.12.0': [artifact('a')] })])
    manager.importArchive.mockRejectedValueOnce(new Error('磁盘错误'))
    await expect(service.install({ runtimeId: 'pi', artifactId: 'a' })).rejects.toThrow('磁盘错误')
    expect(manager.reportDownloadFailure).toHaveBeenCalledOnce()
    expect(await readdir(downloadsPath)).toHaveLength(1)
    expect(await service.install({ runtimeId: 'pi', artifactId: 'a' })).toBe(true)
  })

  it('cancels a download without reporting a failure and allows only one at a time', async () => {
    const { service, manager, download } = await setup([app('Pi', { '1.12.0': [artifact('a')] })])
    let stop!: () => void
    download.mockImplementationOnce(() => ({
      completion: new Promise((_resolve, reject) => { stop = () => reject(new Error('下载已停止')) }),
      cancel: async () => stop()
    }))
    const installing = service.install({ runtimeId: 'pi', artifactId: 'a' })
    await vi.waitFor(() => expect(download).toHaveBeenCalledOnce())
    await expect(service.install({ runtimeId: 'pi', artifactId: 'a' })).rejects.toThrow('正在下载')
    await service.cancel('pi')
    expect(await installing).toBe(false)
    expect(manager.reportDownload).toHaveBeenLastCalledWith('pi')
    expect(manager.reportDownloadFailure).not.toHaveBeenCalled()
    expect(manager.importArchive).not.toHaveBeenCalled()
    expect(await service.install({ runtimeId: 'pi', artifactId: 'a' })).toBe(true)
  })

  it('does not start a download cancelled while the catalog is read', async () => {
    const { service, download } = await setup([app('Pi', { '1.12.0': [artifact('a')] })])
    const installing = service.install({ runtimeId: 'pi', artifactId: 'a' })
    await service.cancel('pi')
    expect(await installing).toBe(false)
    expect(download).not.toHaveBeenCalled()
  })

  it('removes only unfinished downloads older than a week', async () => {
    const { service, downloadsPath } = await setup([])
    const old = new Date(Date.now() - 8 * 24 * 60 * 60_000)
    for (const name of ['old.partial', 'new.partial', 'old.txt']) await writeFile(join(downloadsPath, name), '')
    for (const name of ['old.partial', 'old.txt']) await utimes(join(downloadsPath, name), old, old)
    await service.cleanupDownloads()
    expect((await readdir(downloadsPath)).sort()).toEqual(['new.partial', 'old.txt'])
  })
})
