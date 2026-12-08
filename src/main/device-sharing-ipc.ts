import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { dialog, ipcMain, type BrowserWindow } from 'electron'
import { ipcChannels } from '../shared/ipc-channels'
import { sharingIdSchema, sharingKnowledgeShareInputSchema, sharingSettingsInputSchema, sharingRegistrationInputSchema } from '../shared/device-sharing-contracts'
import { assertTrustedSender } from './trusted-ipc-sender'
import type { DeviceSharingService } from './device-sharing-service'
import { personaChatSchema, personaDraftSchema, personaKnowledgeExtensions, personaTransitionSchema, type PersonaKnowledgeFile } from '../shared/sharing-personas'

export function registerDeviceSharingIpc(window: BrowserWindow, service: DeviceSharingService): () => void {
  // Paths chosen in the system dialog; the renderer can upload only these, by token.
  const picked = new Map<string, string>()
  const handlers = {
    [ipcChannels.sharingPersonaKnowledgePick]: async (): Promise<PersonaKnowledgeFile[]> => {
      const result = await dialog.showOpenDialog(window, { properties: ['openFile', 'multiSelections'], filters: [{ name: '知识文件', extensions: [...personaKnowledgeExtensions] }] })
      if (result.canceled) return []
      return Promise.all(result.filePaths.slice(0, 8).map(async path => { const token = randomUUID(); picked.set(token, path); return { token, name: basename(path), size: (await stat(path)).size } }))
    },
    [ipcChannels.sharingPersonaKnowledgeUpload]: async (input: unknown) => {
      const token = sharingIdSchema.parse(input), path = picked.get(token)
      if (!path) throw new Error('请重新选择知识文件。')
      const source = await service.uploadPersonaKnowledge(path)
      picked.delete(token)
      return source
    },
    [ipcChannels.sharingPersonas]: () => service.getPersonas(),
    [ipcChannels.sharingPersonaSave]: (input: unknown) => service.savePersona(personaDraftSchema.parse(input)),
    [ipcChannels.sharingPersonaTransition]: (input: unknown) => service.transitionPersona(personaTransitionSchema.parse(input)),
    [ipcChannels.sharingPersonaChat]: (input: unknown) => service.chatPersona(personaChatSchema.parse(input)),
    [ipcChannels.sharingPersonaCancel]: (input: unknown) => service.cancelPersonaChat(sharingIdSchema.parse(input)),
    [ipcChannels.sharingDistributionStatus]: () => service.getDistributionStatus(),
    [ipcChannels.sharingDistributionCheck]: () => service.checkDistributionNow(),
    [ipcChannels.sharingSettingsGet]: () => service.getSettings(),
    [ipcChannels.sharingSettingsSave]: (input: unknown) => service.saveSettings(sharingSettingsInputSchema.parse(input)),
    [ipcChannels.sharingRegister]: (input: unknown) => service.registerDevice(sharingRegistrationInputSchema.parse(input)),
    [ipcChannels.sharingCatalog]: () => service.getCatalog(),
    [ipcChannels.sharingLocalKnowledge]: (input: unknown) => service.listLocalKnowledge(sharingIdSchema.optional().parse(input)),
    [ipcChannels.sharingKnowledgeList]: () => service.listSharedKnowledge(),
    [ipcChannels.sharingKnowledgeShare]: (input: unknown) => service.shareKnowledgeDocuments(sharingKnowledgeShareInputSchema.parse(input)),
    [ipcChannels.sharingKnowledgeUnshare]: (input: unknown) => service.unshareKnowledge(sharingIdSchema.parse(input))
  }
  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, (event, input: unknown) => {
      assertTrustedSender(event, window)
      return handler(input)
    })
  }
  const removeDistributionListener = service.onDistributionChanged(status => {
    if (!window.isDestroyed()) window.webContents.send(ipcChannels.sharingDistributionChanged, status)
  })
  return () => {
    removeDistributionListener(); service.disposePersonaRequests()
    for (const channel of Object.keys(handlers)) ipcMain.removeHandler(channel)
  }
}
