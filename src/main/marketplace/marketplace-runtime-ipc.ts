import { dialog, ipcMain, type BrowserWindow } from 'electron'
import { z } from 'zod'
import { ipcChannels } from '../../shared/ipc-channels'
import {
  RUNTIME_OFFLINE_PACKAGE_EXTENSION,
  marketplaceRuntimeActionSchema,
  runtimeStoreInstallSchema
} from '../../shared/marketplace-runtime-contracts'
import { assertTrustedSender } from '../trusted-ipc-sender'
import { runtimeLabel, type RuntimeInstallManager } from './runtime-install-manager'
import type { RuntimeStoreService } from './runtime-store-service'

export function registerMarketplaceRuntimeIpc(
  window: BrowserWindow,
  manager: RuntimeInstallManager,
  store: RuntimeStoreService,
  releaseIdleRuntimes: () => Promise<void>
): () => void {
  const empty = z.undefined()
  const filters = [{ name: 'GoodBuddy Runtime', extensions: [RUNTIME_OFFLINE_PACKAGE_EXTENSION.slice(1)] }]
  const handlers: Record<string, (input: unknown) => unknown> = {
    [ipcChannels.marketplaceRuntimeInventory]: (input) => {
      empty.parse(input)
      return manager.getInventory()
    },
    [ipcChannels.marketplaceRuntimeInstall]: async (input) => {
      const { runtimeId } = marketplaceRuntimeActionSchema.parse(input)
      await releaseIdleRuntimes()
      await manager.install(runtimeId)
    },
    [ipcChannels.marketplaceRuntimeImport]: async (input) => {
      const { runtimeId } = marketplaceRuntimeActionSchema.parse(input)
      const result = await dialog.showOpenDialog(window, {
        title: `导入 ${runtimeLabel(runtimeId)} 离线安装包`,
        properties: ['openFile'],
        filters
      })
      const path = result.filePaths[0]
      if (result.canceled || !path) return false
      await releaseIdleRuntimes()
      await manager.importArchive(runtimeId, path)
      return true
    },
    [ipcChannels.marketplaceRuntimeExport]: async (input) => {
      const { runtimeId } = marketplaceRuntimeActionSchema.parse(input)
      const version = await manager.runtimeVersion(runtimeId)
      const result = await dialog.showSaveDialog(window, {
        title: `导出 ${runtimeLabel(runtimeId)} 离线安装包`,
        defaultPath: `${runtimeId}-${version}${RUNTIME_OFFLINE_PACKAGE_EXTENSION}`,
        filters
      })
      if (result.canceled || !result.filePath) return false
      await manager.exportArchive(runtimeId, result.filePath)
      return true
    },
    [ipcChannels.marketplaceRuntimeUninstall]: async (input) => {
      const { runtimeId } = marketplaceRuntimeActionSchema.parse(input)
      await releaseIdleRuntimes()
      await manager.uninstall(runtimeId)
    },
    [ipcChannels.marketplaceRuntimeRestoreBundled]: async (input) => {
      const { runtimeId } = marketplaceRuntimeActionSchema.parse(input)
      await releaseIdleRuntimes()
      await manager.restoreBundled(runtimeId)
    },
    [ipcChannels.marketplaceRuntimeStoreCatalog]: (input) => {
      empty.parse(input)
      return store.getCatalog()
    },
    [ipcChannels.marketplaceRuntimeStoreInstall]: (input) => store.install(runtimeStoreInstallSchema.parse(input)),
    [ipcChannels.marketplaceRuntimeStoreCancel]: (input) =>
      store.cancel(marketplaceRuntimeActionSchema.parse(input).runtimeId)
  }
  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.handle(channel, (event, input: unknown) => {
      assertTrustedSender(event, window)
      return handler(input)
    })
  }
  return () => {
    for (const channel of Object.keys(handlers)) ipcMain.removeHandler(channel)
  }
}
