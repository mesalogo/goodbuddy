// @vitest-environment node
import { createRequire } from 'node:module'
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { RuntimeInstallManager } from './runtime-install-manager'
import { archiveRuntimeEntries } from './runtime-package-lock'

const { packRuntimeArchive } = createRequire(import.meta.url)('../../../build/runtime-archive-pack.cjs') as {
  packRuntimeArchive: (
    root: string,
    output: string,
    options: { runtimeId: string; version: string }
  ) => Promise<{ sha512: string }>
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
async function packPi(bundled: string, version: string, content = 'export {}'): Promise<void> {
  const source = await temporaryRoot()
  const entry = join(source, ...archiveRuntimeEntries.pi.split('/'))
  await mkdir(join(entry, '..'), { recursive: true })
  await writeFile(entry, content)
  await packRuntimeArchive(source, join(bundled, 'pi'), { runtimeId: 'pi', version })
}

async function setup(options: { freshInstall?: boolean; bundled?: boolean; userData?: string } = {}) {
  const userData = options.userData ?? (await temporaryRoot())
  const bundled = await temporaryRoot()
  if (options.bundled !== false) await packPi(bundled, '1.7.0')
  const manager = new RuntimeInstallManager({
    userDataPath: userData,
    bundledRuntimesPath: bundled,
    freshInstall: options.freshInstall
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
    expect((await pi()).inUse).toBe(true)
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
    expect(await target.pi()).toMatchObject({ state: 'installed', source: 'user', installedVersion: '1.7.0', selectable: true })
    const lease = await target.manager.acquire('pi')
    expect(await readFile(lease.entryPath, 'utf8')).toBe('export {}')
    lease.release()

    // An uninstalled copy with the same shipped archive is installed again by import.
    const fresh = await setup({ freshInstall: true })
    await packPi(fresh.bundled, '1.7.0')
    await fresh.manager.importArchive('pi', packagePath)
    expect(await fresh.pi()).toMatchObject({ state: 'installed', selectable: true })
  })

  it('rejects a package that differs from the shipped archive or belongs to another Runtime', async () => {
    const other = await temporaryRoot()
    await packPi(other, '1.8.0', 'export const changed = true')
    const exporter = new RuntimeInstallManager({ userDataPath: await temporaryRoot(), bundledRuntimesPath: other })
    const packagePath = join(await temporaryRoot(), 'pi.gbruntime')
    await exporter.exportArchive('pi', packagePath)

    const { manager } = await setup()
    await expect(manager.importArchive('pi', packagePath)).rejects.toThrow('不一致')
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
})
