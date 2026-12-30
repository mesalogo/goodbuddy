// @vitest-environment node
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { RuntimeInstallManager } from './runtime-install-manager'
import { archiveRuntimeEntries } from './runtime-package-lock'

const require = createRequire(import.meta.url)
const { packRuntimeArchive } = require('../../../build/runtime-archive-pack.cjs') as {
  packRuntimeArchive: (
    root: string,
    output: string,
    options: { runtimeId: string; version: string }
  ) => Promise<{ sha512: string }>
}
type StoreTarget = { platform: string; arch: string; minAppVersion?: string; executables?: string[] }
const { writeStorePackage } = require('../../../build/store-runtime-package.cjs') as {
  writeStorePackage: (
    directory: string,
    manifest: { sha512: string },
    target: StoreTarget,
    output: string
  ) => Promise<{ packagePath: string; descriptor: Record<string, unknown> }>
}

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

async function temporaryRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'goodbuddy-runtime-install-'))
  roots.push(root)
  return root
}

/** Packs a minimal Pi tree into `<bundled>/pi` the way build/pi-resources.cjs does. */
async function packPi(bundled: string, version: string, content = 'export {}'): Promise<{ sha512: string }> {
  const source = await temporaryRoot()
  const entry = join(source, ...archiveRuntimeEntries.pi.split('/'))
  await mkdir(join(entry, '..'), { recursive: true })
  await writeFile(entry, content)
  return packRuntimeArchive(source, join(bundled, 'pi'), { runtimeId: 'pi', version })
}

/** A package as build/store-runtime-package.cjs writes it. */
async function storePackage(version: string, target: Partial<StoreTarget> = {}, content = `export const version = '${version}'`) {
  const packed = await temporaryRoot()
  const manifest = await packPi(packed, version, content)
  return writeStorePackage(join(packed, 'pi'), manifest, { platform: 'all', arch: 'all', ...target }, await temporaryRoot())
}

async function setup(options: { freshInstall?: boolean; bundled?: boolean; userData?: string; appVersion?: string } = {}) {
  const userData = options.userData ?? (await temporaryRoot())
  const bundled = await temporaryRoot()
  if (options.bundled !== false) await packPi(bundled, '1.7.0')
  const manager = new RuntimeInstallManager({
    userDataPath: userData,
    bundledRuntimesPath: bundled,
    freshInstall: options.freshInstall,
    appVersion: options.appVersion
  })
  const pi = async () => (await manager.getInventory()).runtimes.find((item) => item.runtimeId === 'pi')!
  return { manager, userData, bundled, pi }
}

describe('RuntimeInstallManager', () => {
  it('treats a shipped archive as installed on an upgraded installation and extracts it on first use', async () => {
    const { manager, userData, pi } = await setup()
    expect(await pi()).toMatchObject({
      state: 'installed',
      source: 'bundled',
      installedVersion: '1.7.0',
      bundledVersion: '1.7.0',
      selectable: true
    })
    expect(manager.uninstalledRuntimeIds()).toEqual([])
    const lease = await manager.acquire('pi')
    expect(lease.version).toBe('1.7.0')
    expect(lease.entryPath.startsWith(join(userData, 'runtimes', 'pi', 'versions', '1.7.0'))).toBe(true)
    expect(await readFile(lease.entryPath, 'utf8')).toBe('export {}')
    await expect(manager.uninstall('pi')).rejects.toThrow('正在使用')
    lease.release()
    // A second use reuses the extraction.
    const again = await manager.acquire('pi')
    expect(again.rootDirectory).toBe(lease.rootDirectory)
    again.release()
  })

  it('starts uninstalled on a fresh installation until the user installs it', async () => {
    const { manager, pi } = await setup({ freshInstall: true })
    expect(await pi()).toMatchObject({ state: 'not-installed', selectable: false, installedVersion: null })
    expect(manager.uninstalledRuntimeIds()).toEqual(expect.arrayContaining(['pi', 'dsh']))
    await expect(manager.acquire('pi')).rejects.toThrow('未安装')

    await manager.install('pi')
    expect(await pi()).toMatchObject({ state: 'installed', selectable: true })
    expect(manager.uninstalledRuntimeIds()).not.toContain('pi')
    const lease = await manager.acquire('pi')
    lease.release()
  })

  it('keeps an uninstall across restarts and leaves other Runtime state alone', async () => {
    const { manager, userData, bundled, pi } = await setup()
    ;(await manager.acquire('pi')).release()
    const agentState = join(userData, 'runtimes', 'pi', 'agent', 'settings.json')
    await mkdir(join(agentState, '..'), { recursive: true })
    await writeFile(agentState, '{}')

    await manager.uninstall('pi')
    expect(await pi()).toMatchObject({ state: 'not-installed', selectable: false })
    await expect(lstat(join(userData, 'runtimes', 'pi', 'versions'))).rejects.toThrow()
    expect(await readFile(agentState, 'utf8')).toBe('{}')

    const restarted = new RuntimeInstallManager({ userDataPath: userData, bundledRuntimesPath: bundled })
    const item = (await restarted.getInventory()).runtimes.find((runtime) => runtime.runtimeId === 'pi')
    expect(item).toMatchObject({ state: 'not-installed', selectable: false })
    expect(restarted.uninstalledRuntimeIds()).toContain('pi')
  })

  it('refuses to uninstall a Runtime in use', async () => {
    const { manager } = await setup()
    const lease = await manager.acquire('pi')
    await expect(manager.uninstall('pi')).rejects.toThrow('正在使用')
    lease.release()
    await manager.uninstall('pi')
  })

  it('cannot install without a shipped archive', async () => {
    const { manager, pi } = await setup({ bundled: false })
    expect(await pi()).toMatchObject({ state: 'not-installed', bundledVersion: null })
    await expect(manager.install('pi')).rejects.toThrow('请导入离线包')
    expect((await pi()).error).toContain('请导入离线包')
  })

  it('exports the shipped archive and imports it on another installation', async () => {
    const source = await setup()
    const packagePath = join(await temporaryRoot(), 'pi.gbruntime')
    await source.manager.exportArchive('pi', packagePath)

    // A GoodBuddy without the archive installs from the package.
    const target = await setup({ bundled: false })
    await target.manager.importArchive('pi', packagePath)
    expect(await target.pi()).toMatchObject({ state: 'installed', source: 'offline', installedVersion: '1.7.0', selectable: true })
    const lease = await target.manager.acquire('pi')
    expect(await readFile(lease.entryPath, 'utf8')).toBe('export {}')
    lease.release()

    // An uninstalled copy with the same shipped archive is installed again by import.
    const fresh = await setup({ freshInstall: true })
    await packPi(fresh.bundled, '1.7.0')
    await fresh.manager.importArchive('pi', packagePath)
    expect(await fresh.pi()).toMatchObject({ state: 'installed', selectable: true })
  })

  it('rejects a changed copy of the shipped version, an older version and a package of another Runtime', async () => {
    const other = await temporaryRoot()
    await packPi(other, '1.7.0', 'export const changed = true')
    const exporter = new RuntimeInstallManager({ userDataPath: await temporaryRoot(), bundledRuntimesPath: other })
    const packagePath = join(await temporaryRoot(), 'pi.gbruntime')
    await exporter.exportArchive('pi', packagePath)

    const { manager } = await setup()
    await expect(manager.importArchive('pi', packagePath)).rejects.toThrow('不一致')
    await expect(manager.importArchive('pi', (await storePackage('1.6.9')).packagePath)).rejects.toThrow('低于当前 GoodBuddy 自带的 1.7.0')
    await expect(manager.importArchive('dsh', packagePath)).rejects.toThrow('不属于所选 Runtime')
    const garbage = join(await temporaryRoot(), 'bad.gbruntime')
    await writeFile(garbage, 'not a package')
    await expect(manager.importArchive('pi', garbage)).rejects.toThrow('不是有效的')
  })

  it('re-extracts when a same-version archive changes', async () => {
    const userData = await temporaryRoot()
    const first = await setup({ userData })
    ;(await first.manager.acquire('pi')).release()

    const bundled = await temporaryRoot()
    await packPi(bundled, '1.7.0', 'export const patched = true')
    const upgraded = new RuntimeInstallManager({ userDataPath: userData, bundledRuntimesPath: bundled })
    const lease = await upgraded.acquire('pi')
    expect(await readFile(lease.entryPath, 'utf8')).toBe('export const patched = true')
    lease.release()
  })

  it('prefers a newer store version until GoodBuddy ships the same or a newer one', async () => {
    const { manager, userData, bundled, pi } = await setup()
    await manager.importArchive('pi', (await storePackage('1.12.0')).packagePath, 'store')
    expect(await pi()).toMatchObject({ state: 'installed', source: 'store', installedVersion: '1.12.0', bundledVersion: '1.7.0' })

    const restarted = new RuntimeInstallManager({ userDataPath: userData, bundledRuntimesPath: bundled })
    const lease = await restarted.acquire('pi')
    expect(lease.version).toBe('1.12.0')
    lease.release()

    const newer = await temporaryRoot()
    await packPi(newer, '1.13.0')
    const upgraded = new RuntimeInstallManager({ userDataPath: userData, bundledRuntimesPath: newer })
    expect((await upgraded.getInventory()).runtimes[0]).toMatchObject({ source: 'bundled', installedVersion: '1.13.0' })
    const latest = await upgraded.acquire('pi')
    expect(latest.version).toBe('1.13.0')
    latest.release()
  })

  it('keeps the version a conversation uses while upgrading and restoring the shipped one', async () => {
    const { manager, userData, pi } = await setup()
    const versions = join(userData, 'runtimes', 'pi', 'versions')
    const running = await manager.acquire('pi')
    await manager.importArchive('pi', (await storePackage('1.12.0')).packagePath)
    expect(await readFile(running.entryPath, 'utf8')).toBe('export {}')
    expect(await pi()).toMatchObject({ installedVersion: '1.12.0' })
    await expect(manager.uninstall('pi')).rejects.toThrow('正在使用')

    // The shipped version is still extracted for the running conversation: only the pointer moves.
    await manager.restoreBundled('pi')
    expect(await pi()).toMatchObject({ source: 'bundled', installedVersion: '1.7.0' })
    expect(await readdir(versions)).toEqual(['1.7.0'])
    running.release()
    const lease = await manager.acquire('pi')
    expect(lease.rootDirectory).toBe(running.rootDirectory)
    lease.release()
  })

  it('falls back to the shipped version when the newer files are damaged', async () => {
    const { manager, userData, pi } = await setup()
    await manager.importArchive('pi', (await storePackage('1.12.0')).packagePath)
    await rm(join(userData, 'runtimes', 'pi', 'versions', '1.12.0', ...archiveRuntimeEntries.pi.split('/')))

    expect(await pi()).toMatchObject({ source: 'bundled', installedVersion: '1.7.0', damagedVersion: '1.12.0' })
    const lease = await manager.acquire('pi')
    expect(lease.version).toBe('1.7.0')
    lease.release()
    // Still reported after the shipped version replaced it, until the next installation.
    expect(await pi()).toMatchObject({ damagedVersion: '1.12.0' })
    await manager.importArchive('pi', (await storePackage('1.12.0')).packagePath)
    const item = await pi()
    expect(item.installedVersion).toBe('1.12.0')
    expect(item.damagedVersion).toBeUndefined()
  })

  it('rejects packages for another platform or a newer GoodBuddy and keeps the current version', async () => {
    const { manager, pi } = await setup({ appVersion: '0.19.0' })
    const foreign = await storePackage('1.12.0', { platform: process.platform === 'linux' ? 'win32' : 'linux' })
    await expect(manager.importArchive('pi', foreign.packagePath)).rejects.toThrow('不支持本机')
    const future = await storePackage('1.12.0', { minAppVersion: '0.20.0' })
    await expect(manager.importArchive('pi', future.packagePath)).rejects.toThrow('需要 GoodBuddy 0.20.0')
    expect(await pi()).toMatchObject({ state: 'installed', installedVersion: '1.7.0' })

    const supported = await storePackage('1.12.0', { platform: process.platform, arch: process.arch, minAppVersion: '0.19.0' })
    await manager.importArchive('pi', supported.packagePath)
    expect(await pi()).toMatchObject({ installedVersion: '1.12.0', error: null })
  })

  it('makes the listed files executable and rejects a package without them', async () => {
    const { manager, pi } = await setup()
    const missing = await storePackage('1.12.0', { executables: ['node_modules/missing'] })
    await expect(manager.importArchive('pi', missing.packagePath)).rejects.toThrow('缺少可执行文件')
    expect(await pi()).toMatchObject({ installedVersion: '1.7.0' })
    const outside = await storePackage('1.12.0', { executables: ['../outside'] })
    await expect(manager.importArchive('pi', outside.packagePath)).rejects.toThrow('有效的清单')

    const complete = await storePackage('1.12.0', { executables: [archiveRuntimeEntries.pi] })
    const installed = await manager.importArchive('pi', complete.packagePath)
    // Windows has no executable bit.
    if (process.platform !== 'win32') expect((await stat(installed.entryPath)).mode & 0o777).toBe(0o755)
  })

  it('shows a store download without making the installed version unavailable', async () => {
    const { manager, pi } = await setup()
    manager.reportDownload('pi', { phase: 'downloading', completedBytes: 1, totalBytes: 2 })
    expect(await pi()).toMatchObject({ state: 'installing', installedVersion: '1.7.0', selectable: true, progress: { completedBytes: 1 } })
    ;(await manager.acquire('pi')).release()
    manager.reportDownloadFailure('pi', new Error('下载中断'))
    expect(await pi()).toMatchObject({ state: 'installed', progress: null, error: '下载中断' })
    manager.reportDownload('pi')
    expect((await pi()).error).toBeNull()
  })

  it('writes byte-identical store packages whose descriptor matches the file', async () => {
    const [first, second] = [await storePackage('1.12.0'), await storePackage('1.12.0')]
    const bytes = await readFile(first.packagePath)
    expect(bytes.equals(await readFile(second.packagePath))).toBe(true)
    expect(first.descriptor).toEqual({
      runtimeId: 'pi', version: '1.12.0', platform: 'all', arch: 'all',
      filename: 'pi-1.12.0-all-all.gbruntime',
      size: bytes.length,
      sha512: `sha512-${createHash('sha512').update(bytes).digest('base64')}`
    })
    // ShareServer reads the manifest from the first tar entry.
    expect(bytes.subarray(0, 100).toString('utf8').replace(/\0+$/u, '')).toBe('runtime-archive.json')
  })
})
