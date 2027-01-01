// @vitest-environment node
import { createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import type { StoreApp, StoreCatalogSource } from '../device-sharing-service'
import { createRemoteStoreTasks, type RemoteStoreTaskOptions } from './remote-store-tasks'
import { RuntimeStoreService } from './runtime-store-service'

afterEach(() => { vi.unstubAllGlobals() })

const bytes = Buffer.from('skill archive')
const sha512 = `sha512-${createHash('sha512').update(bytes).digest('base64')}`
const skillApp = (versions: string[], platform = 'all'): StoreApp => ({ id: 'skill-app', name: 'Report Skill', description: '', category: 'skill', publisher: 'Ops',
  versions: versions.map((version) => ({ version, platform, artifacts: [], skill: { skillId: 'report', size: bytes.length, sha512, url: `/api/v1/device-sharing/store/skills/${version}` } })) })
const mcpApp: StoreApp = { id: 'mcp-app', name: 'Docs MCP', description: 'Docs', category: 'mcp', publisher: 'Ops', mcp: { url: '/api/v1/device-sharing/store/mcp/mcp-app', toolCount: 2 }, versions: [{ version: '1.0.0', artifacts: [] }] }
const artifact = (version: string, minAppVersion?: string) => ({ id: `pi-${version}`, runtimeId: 'pi', platform: 'all', arch: 'all', ...(minAppVersion ? { minAppVersion } : {}), size: 10, sha512, url: `/api/v1/device-sharing/store/artifacts/pi-${version}` })
const runtimeApp = (...versions: { version: string; minAppVersion?: string }[]): StoreApp => ({ id: 'pi-app', name: 'Pi', description: '', category: 'runtime', publisher: 'Ops',
  versions: versions.map(({ version, minAppVersion }) => ({ version, artifacts: [artifact(version, minAppVersion)] })) })

function setup(apps: StoreApp[], state: { skillVersion?: string; mcpUrl?: string; runtimeVersion?: string | null } = {}) {
  const source: StoreCatalogSource = { serverUrl: 'http://192.168.0.23:8088', headers: { Authorization: 'Bearer device', 'X-Device-Id': 'desk' }, member: true, apps }
  const readCatalog = async () => source
  const snapshot = () => ({
    skills: [{ id: 'report', name: 'Report', description: 'd', tags: [], source: 'imported', ...(state.skillVersion ? { storeVersion: state.skillVersion } : {}), digest: 'a'.repeat(64), enabled: true, assignments: [] },
      { id: 'builtin', name: 'Built in', description: 'd', tags: [], source: 'builtin', digest: 'b'.repeat(64), enabled: true, assignments: [] }],
    mcpServers: [{ id: 'local', name: 'Local tools', description: '', enabled: true, allowDynamicTools: false, assignments: [], secretConfigured: false, transport: 'stdio', command: '/usr/bin/tool', args: ['--token', 'secret'] },
      ...(state.mcpUrl ? [{ id: 'store', name: 'Docs MCP', description: '', enabled: true, allowDynamicTools: false, assignments: [], secretConfigured: false, transport: 'http', url: state.mcpUrl }] : [])]
  })
  const capabilities = { getSnapshot: vi.fn(async () => snapshot()), installStoreSkill: vi.fn(async () => snapshot()), saveMcpServer: vi.fn(async () => snapshot()) }
  const onCapabilitiesChanged = vi.fn(async () => undefined)
  const runtimeStore = new RuntimeStoreService({ readCatalog, manager: {} as never, downloadsPath: '/unused', appVersion: '0.20.0', download: vi.fn() as never, releaseIdleRuntimes: async () => undefined, platform: 'linux', arch: 'x64' })
  const install = vi.spyOn(runtimeStore, 'install').mockResolvedValue(true)
  const runtimes = { getInventory: vi.fn(async () => ({ runtimes: [{ runtimeId: 'pi', state: 'installed', version: state.runtimeVersion ?? '', installedVersion: state.runtimeVersion ?? null, installedBytes: 1, source: 'store', bundledVersion: null, selectable: true, error: null, progress: null }] })) }
  const tasks = createRemoteStoreTasks({ readCatalog, capabilities, onCapabilitiesChanged, runtimeStore, runtimes, platform: 'linux' } as unknown as RemoteStoreTaskOptions)
  return { tasks, capabilities, onCapabilitiesChanged, install }
}

it('installs the newest Skill version of the chosen app, skips the same version and never downgrades', async () => {
  const fetch = vi.fn(async () => new Response(bytes))
  vi.stubGlobal('fetch', fetch)
  const fresh = setup([skillApp(['1.0.0', '1.2.0'])], { skillVersion: '1.0.0' })
  await expect(fresh.tasks.installSkill('skill-app', new AbortController().signal)).resolves.toBe('已将 Report Skill 从 1.0.0 更新到 1.2.0。')
  expect(fetch).toHaveBeenCalledWith('http://192.168.0.23:8088/api/v1/device-sharing/store/skills/1.2.0', expect.objectContaining({ redirect: 'error' }))
  expect(fresh.capabilities.installStoreSkill).toHaveBeenCalledWith(expect.objectContaining({ skillId: 'report', version: '1.2.0', sha512 }))
  expect(fresh.onCapabilitiesChanged).toHaveBeenCalledOnce()

  const same = setup([skillApp(['1.2.0'])], { skillVersion: '1.2.0' })
  await expect(same.tasks.installSkill('skill-app', new AbortController().signal)).resolves.toBe('Report Skill 1.2.0 已是最新。')
  const newer = setup([skillApp(['1.2.0'])], { skillVersion: '2.0.0' })
  await expect(newer.tasks.installSkill('skill-app', new AbortController().signal)).resolves.toContain('未降级')
  expect(same.capabilities.installStoreSkill).not.toHaveBeenCalled()
  expect(newer.capabilities.installStoreSkill).not.toHaveBeenCalled()

  await expect(setup([skillApp(['1.0.0'], 'windows')]).tasks.installSkill('skill-app', new AbortController().signal)).rejects.toThrow('没有适用于此设备的 Skill 版本')
  await expect(setup([]).tasks.installSkill('skill-app', new AbortController().signal)).rejects.toThrow('无权访问')
})

it('adds a store MCP service once', async () => {
  const fresh = setup([mcpApp])
  await expect(fresh.tasks.installMcp('mcp-app', new AbortController().signal)).resolves.toBe('已添加 Docs MCP。')
  expect(fresh.capabilities.saveMcpServer).toHaveBeenCalledWith(undefined, expect.objectContaining({ transport: 'http', url: 'http://192.168.0.23:8088/api/v1/device-sharing/store/mcp/mcp-app', enabled: true }))
  expect(fresh.onCapabilitiesChanged).toHaveBeenCalledOnce()
  const existing = setup([mcpApp], { mcpUrl: 'http://192.168.0.23:8088/api/v1/device-sharing/store/mcp/mcp-app' })
  await expect(existing.tasks.installMcp('mcp-app', new AbortController().signal)).resolves.toBe('Docs MCP 已添加。')
  expect(existing.capabilities.saveMcpServer).not.toHaveBeenCalled()
  await expect(setup([skillApp(['1.0.0'])]).tasks.installMcp('skill-app', new AbortController().signal)).rejects.toThrow('无权访问')
})

it('updates a Runtime to the newest usable package of the chosen app', async () => {
  const older = setup([runtimeApp({ version: '1.11.0' }, { version: '1.12.0' })], { runtimeVersion: '1.11.0' })
  await expect(older.tasks.updateRuntime('pi-app', new AbortController().signal)).resolves.toBe('已将 Pi 从 1.11.0 更新到 1.12.0。')
  expect(older.install).toHaveBeenCalledWith({ runtimeId: 'pi', artifactId: 'pi-1.12.0' }, 'pi-app')

  const current = setup([runtimeApp({ version: '1.12.0' })], { runtimeVersion: '1.12.0' })
  await expect(current.tasks.updateRuntime('pi-app', new AbortController().signal)).resolves.toBe('Pi 1.12.0 已是最新。')
  expect(current.install).not.toHaveBeenCalled()

  await expect(setup([runtimeApp({ version: '2.0.0', minAppVersion: '9.0.0' })]).tasks.updateRuntime('pi-app', new AbortController().signal)).rejects.toThrow('需要 GoodBuddy 9.0.0')
  const cancelled = setup([runtimeApp({ version: '1.12.0' })])
  cancelled.install.mockResolvedValue(false)
  await expect(cancelled.tasks.updateRuntime('pi-app', new AbortController().signal)).rejects.toThrow('下载已取消')
})

it('lists installed Skills, MCP servers and Runtimes without addresses, commands or arguments', async () => {
  const inventory = await setup([], { skillVersion: '1.2.0', mcpUrl: 'http://192.168.0.23:8088/api/v1/device-sharing/store/mcp/mcp-app', runtimeVersion: '1.12.0' }).tasks.inventory()
  expect(inventory).toEqual({
    skills: [{ id: 'report', version: '1.2.0', fromStore: true, enabled: true }],
    mcpServers: [{ name: 'Local tools', transport: 'stdio', fromStore: false, enabled: true }, { name: 'Docs MCP', transport: 'http', fromStore: true, enabled: true }],
    runtimes: [{ id: 'pi', state: 'installed', version: '1.12.0', source: 'store' }]
  })
  expect(JSON.stringify(inventory)).not.toMatch(/192\.168|secret|\/usr\/bin/)
})
