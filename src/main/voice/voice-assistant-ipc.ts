import { ipcMain, type BrowserWindow, type IpcMainEvent } from 'electron'
import { ipcChannels } from '../../shared/ipc-channels'
import { voiceAssistantCommandResultSchema, voiceAssistantScreenSchema } from '../../shared/voice-assistant-contracts'
import { assertTrustedSender } from '../trusted-ipc-sender'
import { showWindow } from '../window'
import type { VoiceAssistantService } from './voice-assistant-service'

export function registerVoiceAssistantIpc(
  register: typeof ipcMain.handle,
  window: BrowserWindow,
  service: VoiceAssistantService
): () => void {
  register(ipcChannels.voiceAssistantProjectGet, (event) => {
    assertTrustedSender(event, window)
    return service.getProject()
  })
  register(ipcChannels.voiceAssistantPrepare, (event) => {
    assertTrustedSender(event, window)
    return service.prepare()
  })
  register(ipcChannels.voiceAssistantWindowShow, (event) => {
    assertTrustedSender(event, window)
    showWindow(window)
  })

  const onScreen = (event: IpcMainEvent, input: unknown): void => {
    if (event.sender !== window.webContents) return
    const screen = voiceAssistantScreenSchema.safeParse(input)
    if (screen.success) service.setScreen(screen.data)
  }
  const onCommandResult = (event: IpcMainEvent, input: unknown): void => {
    if (event.sender !== window.webContents) return
    const result = voiceAssistantCommandResultSchema.safeParse(input)
    if (result.success) service.onCommandResult(result.data)
  }
  ipcMain.on(ipcChannels.voiceAssistantScreen, onScreen)
  ipcMain.on(ipcChannels.voiceAssistantCommandResult, onCommandResult)

  return () => {
    ipcMain.removeListener(ipcChannels.voiceAssistantScreen, onScreen)
    ipcMain.removeListener(ipcChannels.voiceAssistantCommandResult, onCommandResult)
  }
}
