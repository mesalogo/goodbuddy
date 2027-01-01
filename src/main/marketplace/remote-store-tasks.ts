import { storeRuntimeIds } from '../../shared/marketplace-runtime-contracts'
import { isNewerVersion } from '../../shared/semantic-version'
import { isStoreMcpUrl } from '../../shared/store-mcp'
import type { CapabilityService } from '../capabilities/capability-service'
import type { SharingStoreTasks, StoreCatalogSource } from '../device-sharing-service'
import { mcpOffers, storeMcpServerInput } from './mcp-store'
import type { RuntimeInstallManager } from './runtime-install-manager'
import type { RuntimeStoreService } from './runtime-store-service'
import { downloadStoreSkill, newestStoreSkill } from './skill-store'

export type RemoteStoreTaskOptions = {
  readCatalog: () => Promise<StoreCatalogSource>
  capabilities: Pick<CapabilityService, 'getSnapshot' | 'installStoreSkill' | 'saveMcpServer'>
  /** Applies changed Skills and MCP servers to the Runtimes, as a capability change from the UI does. */
  onCapabilitiesChanged: () => Promise<void>
  runtimeStore: Pick<RuntimeStoreService, 'offerFromApp' | 'install' | 'cancel'>
  runtimes: Pick<RuntimeInstallManager, 'getInventory'>
  platform?: string
}

/**
 * Remote tasks a ShareServer administrator queues for this device. Each one names a store app;
 * the device installs the newest version of it that it can see, through the same code as the store UI.
 */
export function createRemoteStoreTasks(options: RemoteStoreTaskOptions): SharingStoreTasks {
  const platform = options.platform ?? process.platform
  const find = async (appId: string, category: string, signal: AbortSignal) => {
    const source = await options.readCatalog()
    signal.throwIfAborted()
    if (!source.headers) throw new Error('当前设备未获 ShareServer 授权。')
    const app = source.apps.find((item) => item.id === appId && item.category === category)
    if (!app) throw new Error('商店中没有此应用，或此设备无权访问。')
    return { source, app }
  }
  /** Reports whether `installed` already satisfies `available`; never downgrades. */
  const current = (name: string, installed: string | null | undefined, available: string): string | undefined => {
    if (installed === available) return `${name} ${available} 已是最新。`
    if (installed && isNewerVersion(installed, available)) return `已安装更新的 ${name} ${installed}，未降级到 ${available}。`
    return undefined
  }
  const done = (name: string, installed: string | null | undefined, version: string) =>
    installed ? `已将 ${name} 从 ${installed} 更新到 ${version}。` : `已安装 ${name} ${version}。`

  return {
    async installSkill(appId, signal) {
      const { source, app } = await find(appId, 'skill', signal)
      const newest = newestStoreSkill(app, platform)
      if (!newest) throw new Error(`${app.name} 没有适用于此设备的 Skill 版本。`)
      const { version, skill: { skillId } } = newest
      const installed = (await options.capabilities.getSnapshot()).skills.find((item) => item.id === skillId)?.storeVersion
      const skip = current(app.name, installed, version)
      if (skip) return skip
      const archive = await downloadStoreSkill({ ...source, apps: [app] }, { skillId, version }, platform, signal)
      signal.throwIfAborted()
      await options.capabilities.installStoreSkill(archive)
      await options.onCapabilitiesChanged()
      return done(app.name, installed, version)
    },

    async installMcp(appId, signal) {
      const { source, app } = await find(appId, 'mcp', signal)
      const offer = mcpOffers({ serverUrl: source.serverUrl, apps: [app] })[0]
      if (!offer) throw new Error(`${app.name} 不是此设备可用的 MCP 服务。`)
      const snapshot = await options.capabilities.getSnapshot()
      if (snapshot.mcpServers.some((item) => item.transport !== 'stdio' && item.url === offer.url)) return `${app.name} 已添加。`
      signal.throwIfAborted()
      await options.capabilities.saveMcpServer(undefined, storeMcpServerInput(source, offer.url))
      await options.onCapabilitiesChanged()
      return `已添加 ${app.name}。`
    },

    async updateRuntime(appId, signal) {
      const { app } = await find(appId, 'runtime', signal)
      const runtimeId = storeRuntimeIds.find((id) => app.versions.some(({ artifacts }) => artifacts.some((artifact) => artifact.runtimeId === id)))
      const offer = runtimeId && options.runtimeStore.offerFromApp(runtimeId, app)
      if (!runtimeId || !offer) throw new Error(`${app.name} 没有此版本 GoodBuddy 可安装的 Runtime。`)
      if (offer.status === 'unsupported-platform') throw new Error(`${app.name} 没有适用于此设备的安装包。`)
      if (offer.status === 'requires-app-update' || !offer.artifactId) throw new Error(`${app.name} ${offer.version} 需要 GoodBuddy ${offer.minAppVersion ?? '更新版本'} 或更高版本。`)
      const installed = (await options.runtimes.getInventory()).runtimes.find((item) => item.runtimeId === runtimeId)?.installedVersion
      const skip = current(app.name, installed, offer.version)
      if (skip) return skip
      // Stopping the sync (application exit) stops the download; the partial file is kept for the next attempt.
      const cancel = () => void options.runtimeStore.cancel(runtimeId)
      signal.throwIfAborted()
      signal.addEventListener('abort', cancel, { once: true })
      try {
        if (!await options.runtimeStore.install({ runtimeId, artifactId: offer.artifactId }, appId)) throw new Error('下载已取消。')
      } finally {
        signal.removeEventListener('abort', cancel)
      }
      return done(app.name, installed, offer.version)
    },

    async inventory() {
      const [snapshot, { runtimes }] = await Promise.all([options.capabilities.getSnapshot(), options.runtimes.getInventory()])
      // Names, versions and states only: no paths, addresses, commands or credentials.
      return {
        skills: snapshot.skills.filter((skill) => skill.source === 'imported')
          .map((skill) => ({ id: skill.id, version: skill.storeVersion ?? skill.version ?? null, fromStore: Boolean(skill.storeVersion), enabled: skill.enabled })),
        mcpServers: snapshot.mcpServers
          .map((server) => ({ name: server.name, transport: server.transport, fromStore: server.transport !== 'stdio' && isStoreMcpUrl(server.url), enabled: server.enabled })),
        runtimes: runtimes.map((runtime) => ({ id: runtime.runtimeId, state: runtime.state, version: runtime.installedVersion, source: runtime.source }))
      }
    }
  }
}
