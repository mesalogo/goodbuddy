// @vitest-environment node
import { createHash } from 'node:crypto'
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync, zstdCompressSync } from 'node:zlib'
import { zipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { RuntimeInstallManager, type InstalledRuntime } from './runtime-install-manager'
import { offlineTarballName, type MarketplaceRuntimeLock } from './runtime-package-lock'
import { readTarGz } from './tar-gz'

function tarEntry(path: string, data: Buffer): Buffer {
  const header = Buffer.alloc(512)
  header.write(path, 0, 100, 'utf8')
  header.write('0000644\0', 100)
  header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124)
  header.write('00000000000\0', 136)
  header.write('        ', 148)
  header.write('0', 156)
  header.write('ustar\0', 257)
  header.write('00', 263)
  let sum = 0
  for (const byte of header) sum += byte
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148)
  const padding = Buffer.alloc((512 - (data.length % 512)) % 512)
  return Buffer.concat([header, data, padding])
}

function tarball(files: Record<string, string>): Buffer {
  return gzipSync(
    Buffer.concat([
      ...Object.entries(files).map(([path, text]) => tarEntry(`package/${path}`, Buffer.from(text))),
      Buffer.alloc(1024)
    ])
  )
}

const integrity = (bytes: Buffer) => `sha512-${createHash('sha512').update(bytes).digest('base64')}`

function fixture(version = '1.0.0') {
  const main = tarball({
    'package.json': '{"name":"pi"}',
    'dist/bundle/index.js': `export const VERSION = '${version}'`,
    'dist/bundle/index.js.map': '{}',
    'dist/cli.js': 'unused'
  })
  const helper = tarball({ 'package.json': '{"name":"helper"}', 'index.js': 'module.exports = 1' })
  const lock: MarketplaceRuntimeLock = {
    runtimeId: 'pi',
    version,
    entry: 'node_modules/@scope/pi/dist/bundle/index.js',
    packages: [
      { name: '@scope/pi', version, integrity: integrity(main), size: main.length, keep: ['package.json', 'dist/bundle/'] },
      { name: 'helper', version: '2.0.0', integrity: integrity(helper), size: helper.length }
    ]
  }
  const tarballs = new Map([
    [`https://registry.test/@scope/pi/-/pi-${version}.tgz`, main],
    ['https://registry.test/helper/-/helper-2.0.0.tgz', helper]
  ])
  return { lock, tarballs, main, helper }
}

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

async function createManager(
  lock: MarketplaceRuntimeLock,
  tarballs: Map<string, Buffer>,
  options: { selfCheck?: (runtime: InstalledRuntime) => Promise<void>; root?: string; bundledRuntimesPath?: string } = {}
) {
  const root = options.root ?? (await mkdtemp(join(tmpdir(), 'goodbuddy-runtime-install-')))
  if (!options.root) roots.push(root)
  const requests: string[] = []
  const fetcher = (async (input: string | URL) => {
    const url = String(input)
    requests.push(url)
    const body = tarballs.get(url)
    return body ? new Response(body, { status: 200 }) : new Response('missing', { status: 404 })
  }) as typeof fetch
  const manager = new RuntimeInstallManager({
    userDataPath: root,
    getUpdateSource: async () => 'github',
    fetch: fetcher,
    locks: { pi: lock },
    registries: {
      github: { registry: 'https://registry.test/', redirectHosts: [] },
      mirror: { registry: 'https://registry.test/', redirectHosts: [] }
    },
    selfCheck: options.selfCheck,
    bundledRuntimesPath: options.bundledRuntimesPath
  })
  return { manager, root, requests }
}

describe('RuntimeInstallManager', () => {
  it('reads files from npm tarballs', () => {
    const files = readTarGz(tarball({ 'a/b.txt': 'hello' }), 1024 * 1024)
    expect(files.map((file) => [file.path, file.data.toString()])).toEqual([['package/a/b.txt', 'hello']])
  })

  it('downloads pinned tarballs, keeps only listed files and leases the install', async () => {
    const { lock, tarballs } = fixture()
    const checked: string[] = []
    const { manager, root } = await createManager(lock, tarballs, {
      selfCheck: async (runtime) => {
        checked.push(await readFile(runtime.entryPath, 'utf8'))
      }
    })
    expect((await manager.getInventory()).runtimes[0]).toMatchObject({ state: 'not-installed', version: '1.0.0' })
    const installed = await manager.install('pi')
    expect(checked).toEqual(["export const VERSION = '1.0.0'"])
    expect(installed.entryPath).toBe(join(root, 'runtimes', 'pi', 'versions', '1.0.0', 'node_modules', '@scope', 'pi', 'dist', 'bundle', 'index.js'))
    await expect(lstat(join(installed.rootDirectory, 'node_modules', '@scope', 'pi', 'dist', 'cli.js'))).rejects.toThrow()
    await expect(lstat(join(installed.rootDirectory, 'node_modules', '@scope', 'pi', 'dist', 'bundle', 'index.js.map'))).rejects.toThrow()
    expect(await readFile(join(installed.rootDirectory, 'node_modules', 'helper', 'index.js'), 'utf8')).toBe('module.exports = 1')

    const lease = await manager.acquire('pi')
    expect((await manager.getInventory()).runtimes[0]).toMatchObject({ state: 'installed', installedVersion: '1.0.0', inUse: true })
    await expect(manager.uninstall('pi')).rejects.toThrow('正在使用')
    lease.release()
    await manager.uninstall('pi')
    expect((await manager.getInventory()).runtimes[0]?.state).toBe('not-installed')
    await expect(manager.acquire('pi')).rejects.toThrow('未安装')
  })

  it('rejects a tarball whose integrity differs from the lock and keeps nothing', async () => {
    const { lock, tarballs } = fixture()
    tarballs.set('https://registry.test/helper/-/helper-2.0.0.tgz', tarball({ 'index.js': 'tampered' }))
    const { manager, root } = await createManager(lock, tarballs)
    await expect(manager.install('pi')).rejects.toThrow()
    const item = (await manager.getInventory()).runtimes[0]
    expect(item?.state).toBe('not-installed')
    expect(item?.error).toBeTruthy()
    await expect(lstat(join(root, 'runtimes', 'pi', 'versions', '1.0.0'))).rejects.toThrow()
  })

  it('does not publish when the self check fails', async () => {
    const { lock, tarballs } = fixture()
    const { manager } = await createManager(lock, tarballs, {
      selfCheck: async () => {
        throw new Error('Host 启动失败')
      }
    })
    await expect(manager.install('pi')).rejects.toThrow('Host 启动失败')
    expect((await manager.getInventory()).runtimes[0]).toMatchObject({ state: 'not-installed', error: 'Host 启动失败' })
  })

  it('uses the shipped copy without installing, prefers a user installation and falls back after uninstall', async () => {
    const { lock, tarballs } = fixture()
    // Prepare the shipped copy the way build/pi-resources.cjs does: a normal install moved into place.
    const builder = await createManager(lock, tarballs)
    const prepared = await builder.manager.install('pi')
    const bundledRoot = join(builder.root, 'bundled')
    await mkdir(join(bundledRoot, 'pi'), { recursive: true })
    await rename(prepared.rootDirectory, join(bundledRoot, 'pi', '1.0.0'))

    const { manager, requests } = await createManager(lock, tarballs, { bundledRuntimesPath: bundledRoot })
    expect((await manager.getInventory()).runtimes[0]).toMatchObject({
      state: 'installed', source: 'bundled', bundledVersion: '1.0.0', installedVersion: '1.0.0', error: null
    })
    const shipped = await manager.acquire('pi')
    expect(shipped.entryPath).toBe(join(bundledRoot, 'pi', '1.0.0', 'node_modules', '@scope', 'pi', 'dist', 'bundle', 'index.js'))
    expect((await manager.getInventory()).runtimes[0]?.inUse).toBe(true)
    shipped.release()
    expect(requests).toEqual([])

    // Uninstalling with only the shipped copy changes nothing.
    await manager.uninstall('pi')
    expect((await manager.getInventory()).runtimes[0]).toMatchObject({ state: 'installed', source: 'bundled' })

    await manager.install('pi')
    expect((await manager.getInventory()).runtimes[0]).toMatchObject({ state: 'installed', source: 'user' })
    const user = await manager.acquire('pi')
    expect(user.rootDirectory).not.toContain(bundledRoot)
    user.release()

    await manager.uninstall('pi')
    expect((await manager.getInventory()).runtimes[0]).toMatchObject({ state: 'installed', source: 'bundled' })
    expect((await manager.acquire('pi')).rootDirectory).toBe(join(bundledRoot, 'pi', '1.0.0'))
  })

  it('ignores a shipped copy of another version', async () => {
    const { lock, tarballs } = fixture()
    const builder = await createManager(lock, tarballs)
    const prepared = await builder.manager.install('pi')
    const bundledRoot = join(builder.root, 'bundled')
    await mkdir(join(bundledRoot, 'pi'), { recursive: true })
    await rename(prepared.rootDirectory, join(bundledRoot, 'pi', '1.0.0'))
    const { manager } = await createManager({ ...lock, version: '1.1.0' }, tarballs, { bundledRuntimesPath: bundledRoot })
    expect((await manager.getInventory()).runtimes[0]).toMatchObject({ state: 'not-installed', source: null, bundledVersion: null })
    await expect(manager.acquire('pi')).rejects.toThrow('未安装')
  })

  it('exports an offline package that installs without network access', async () => {
    const { lock, tarballs } = fixture()
    const online = await createManager(lock, tarballs)
    const archive = join(online.root, 'pi.gbruntime')
    await online.manager.exportArchive('pi', archive)

    const offline = await createManager(lock, new Map())
    await offline.manager.importArchive('pi', archive)
    expect(offline.requests).toEqual([])
    expect((await offline.manager.getInventory()).runtimes[0]?.state).toBe('installed')
  })

  it('rejects offline packages for another version or with modified tarballs', async () => {
    const { lock, main, helper } = fixture()
    const { manager, root } = await createManager(lock, new Map())
    const write = async (name: string, version: string, helperBytes: Buffer) => {
      const path = join(root, name)
      await writeFile(path, zipSync({
        'runtime-package.json': Buffer.from(JSON.stringify({ runtimeId: 'pi', version })),
        [offlineTarballName(lock.packages[0]!)]: main,
        [offlineTarballName(lock.packages[1]!)]: helperBytes
      }))
      return path
    }
    await expect(manager.importArchive('pi', await write('old.gbruntime', '0.9.0', helper))).rejects.toThrow('当前 GoodBuddy 需要 1.0.0')
    await expect(manager.importArchive('pi', await write('bad.gbruntime', '1.0.0', tarball({ 'x.js': 'x' })))).rejects.toThrow('完整性')
    expect((await manager.getInventory()).runtimes[0]?.state).toBe('not-installed')
  })

  it('rejects a download that was redirected to an undeclared host', async () => {
    const { lock, tarballs } = fixture()
    const root = await mkdtemp(join(tmpdir(), 'goodbuddy-runtime-install-'))
    roots.push(root)
    const manager = new RuntimeInstallManager({
      userDataPath: root,
      getUpdateSource: async () => 'github',
      fetch: (async (input: string | URL) => {
        const response = new Response(tarballs.get(String(input)) ?? null, { status: 200 })
        Object.defineProperty(response, 'url', { value: 'https://elsewhere.test/file.tgz' })
        return response
      }) as typeof fetch,
      locks: { pi: lock },
      registries: {
        github: { registry: 'https://registry.test/', redirectHosts: ['cdn.registry.test'] },
        mirror: { registry: 'https://registry.test/', redirectHosts: [] }
      }
    })
    await expect(manager.install('pi')).rejects.toThrow('未声明的主机')
  })

  it('reports an update when GoodBuddy pins a newer version and replaces the old one', async () => {
    const first = fixture('1.0.0')
    const { manager, root } = await createManager(first.lock, first.tarballs)
    await manager.install('pi')
    const second = fixture('1.1.0')
    const updated = await createManager(second.lock, second.tarballs, { root })
    expect((await updated.manager.getInventory()).runtimes[0]).toMatchObject({ state: 'update-available', installedVersion: '1.0.0' })
    await expect(updated.manager.acquire('pi')).rejects.toThrow('需要更新到 1.1.0')
    await updated.manager.install('pi')
    expect((await updated.manager.getInventory()).runtimes[0]).toMatchObject({ state: 'installed', installedVersion: '1.1.0' })
    await expect(lstat(join(root, 'runtimes', 'pi', 'versions', '1.0.0'))).rejects.toThrow()
  })
})

describe('RuntimeInstallManager archive Runtimes', () => {
  const entry = 'node_modules/@deepseek-ai/dsh/lib/bin.js'

  async function shipArchive(bundled: string, version: string, entries: Buffer[]): Promise<void> {
    const directory = join(bundled, 'dsh')
    await mkdir(directory, { recursive: true })
    const tar = Buffer.concat([...entries, Buffer.alloc(1024)])
    const archive = zstdCompressSync(tar)
    await writeFile(join(directory, 'dsh.tar.zst'), archive)
    await writeFile(join(directory, 'runtime-archive.json'), JSON.stringify({
      runtimeId: 'dsh', version, archive: 'dsh.tar.zst', sha512: integrity(archive), bytes: archive.length,
      expandedBytes: entries.reduce((total, item) => total + item.length, 0), files: entries.length
    }))
  }

  async function archiveManager(bundled: string, root?: string) {
    const created = await createManager(fixture().lock, new Map(), { bundledRuntimesPath: bundled, root })
    return created
  }

  it('extracts the shipped archive on first use and reuses it until the archive changes', async () => {
    const { root } = await createManager(fixture().lock, new Map())
    const bundled = join(root, 'resources')
    await shipArchive(bundled, '1.0.0', [tarEntry(entry, Buffer.from('first'))])
    const { manager } = await archiveManager(bundled, root)
    const first = await manager.acquire('dsh')
    expect(first.version).toBe('1.0.0')
    expect(first.entryPath).toBe(join(root, 'runtimes', 'dsh', 'versions', '1.0.0', ...entry.split('/')))
    expect(await readFile(first.entryPath, 'utf8')).toBe('first')
    first.release()

    // A later GoodBuddy with the same archive reuses the extraction even if the archive is gone.
    await rm(join(bundled, 'dsh', 'dsh.tar.zst'))
    const later = (await archiveManager(bundled, root)).manager
    const reused = await later.acquire('dsh')
    expect(reused.rootDirectory).toBe(first.rootDirectory)
    reused.release()

    // Same DSH version with changed archive content (for example, updated dependencies) is re-extracted.
    await shipArchive(bundled, '1.0.0', [tarEntry(entry, Buffer.from('rebuilt'))])
    const rebuiltManager = (await archiveManager(bundled, root)).manager
    const rebuilt = await rebuiltManager.acquire('dsh')
    expect(await readFile(rebuilt.entryPath, 'utf8')).toBe('rebuilt')

    // A new version is extracted beside the leased copy, which stays until released.
    await shipArchive(bundled, '1.1.0', [tarEntry(entry, Buffer.from('second'))])
    const upgraded = rebuiltManager
    const second = await upgraded.acquire('dsh')
    expect(await readFile(second.entryPath, 'utf8')).toBe('second')
    expect(await readFile(rebuilt.entryPath, 'utf8')).toBe('rebuilt')
    rebuilt.release()
    second.release()
    // Pi's marketplace inventory is unaffected by the internal archive Runtime.
    expect((await upgraded.getInventory()).runtimes.map((item) => item.runtimeId)).toEqual(['pi'])
  })

  it('rejects a modified archive or an escaping entry and publishes nothing', async () => {
    const { root } = await createManager(fixture().lock, new Map())
    const bundled = join(root, 'resources')
    await shipArchive(bundled, '1.0.0', [tarEntry(entry, Buffer.from('ok'))])
    await writeFile(join(bundled, 'dsh', 'dsh.tar.zst'), zstdCompressSync(Buffer.concat([tarEntry(entry, Buffer.from('changed')), Buffer.alloc(1024)])))
    const { manager } = await archiveManager(bundled, root)
    await expect(manager.acquire('dsh')).rejects.toThrow('完整性')

    await shipArchive(bundled, '1.0.1', [tarEntry('../escape.js', Buffer.from('x')), tarEntry(entry, Buffer.from('ok'))])
    await expect((await archiveManager(bundled, root)).manager.acquire('dsh')).rejects.toThrow()
    await expect(lstat(join(root, 'runtimes', 'escape.js'))).rejects.toThrow()
    await expect(lstat(join(root, 'runtimes', 'dsh', 'versions', '1.0.1'))).rejects.toThrow()
  })

  it('explains a missing shipped archive', async () => {
    const { manager } = await createManager(fixture().lock, new Map())
    await expect(manager.acquire('dsh')).rejects.toThrow('重新安装 GoodBuddy')
  })
})
