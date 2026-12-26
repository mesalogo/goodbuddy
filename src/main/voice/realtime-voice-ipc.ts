import { ipcMain, powerMonitor, type BrowserWindow, type IpcMainEvent } from 'electron'
import { ipcChannels } from '../../shared/ipc-channels'
import {
  realtimeVoiceSettingsSchema,
  realtimeVoiceStartSchema,
  realtimeVoiceStopSchema,
  type RealtimeVoiceEndReason
} from '../../shared/realtime-voice-contracts'
import { assertTrustedSender } from '../trusted-ipc-sender'
import type { RealtimeVoiceService } from './realtime-voice-service'

export function registerRealtimeVoiceIpc(
  register: typeof ipcMain.handle,
  window: BrowserWindow,
  service: RealtimeVoiceService
): () => void {
  register(ipcChannels.realtimeVoiceSettingsGet, (event) => {
    assertTrustedSender(event, window)
    return service.settings.get()
  })
  register(ipcChannels.realtimeVoiceSettingsUpdate, (event, input: unknown) => {
    assertTrustedSender(event, window)
    return service.settings.update(input)
  })
  register(ipcChannels.realtimeVoiceVoicesList, (event) => {
    assertTrustedSender(event, window)
    return service.listVoices()
  })
  register(ipcChannels.realtimeVoiceVoicePreview, (event, voice: unknown) => {
    assertTrustedSender(event, window)
    return service.previewVoice(realtimeVoiceSettingsSchema.shape.voice.parse(voice))
  })
  register(ipcChannels.realtimeVoiceTest, (event) => {
    assertTrustedSender(event, window)
    return service.test()
  })
  register(ipcChannels.realtimeVoiceStart, (event, input: unknown) => {
    assertTrustedSender(event, window)
    return service.start(realtimeVoiceStartSchema.parse(input))
  })
  register(ipcChannels.realtimeVoiceStop, (event, input: unknown) => {
    assertTrustedSender(event, window)
    const { sessionId, cancelRun } = realtimeVoiceStopSchema.parse(input)
    service.end(sessionId, 'user', cancelRun)
  })
  register(ipcChannels.realtimeVoiceInterrupt, (event, sessionId: unknown) => {
    assertTrustedSender(event, window)
    service.interrupt(realtimeVoiceStartSchema.shape.sessionId.parse(sessionId))
  })

  const onAudio = (event: IpcMainEvent, sessionId: string, pcm: Uint8Array): void => {
    if (event.sender === window.webContents) service.sendAudio(sessionId, pcm)
  }
  const onPlayed = (event: IpcMainEvent, sessionId: string, utteranceId: number): void => {
    if (event.sender === window.webContents) service.reportPlayed(sessionId, utteranceId)
  }
  // Nobody can see that the microphone is on, so the conversation stops. The
  // running answer still finishes as text.
  const endFor = (reason: RealtimeVoiceEndReason) => (): void => service.end(undefined, reason, false)
  const onHide = endFor('hidden')
  const onLock = endFor('locked')
  const onSuspend = endFor('suspended')
  const onRendererLost = endFor('failed')
  const onNavigation = (details: { isMainFrame: boolean; isSameDocument: boolean }): void => {
    if (details.isMainFrame && !details.isSameDocument) onRendererLost()
  }
  const { webContents } = window
  ipcMain.on(ipcChannels.realtimeVoiceAudio, onAudio)
  ipcMain.on(ipcChannels.realtimeVoicePlayed, onPlayed)
  window.on('hide', onHide)
  webContents.on('render-process-gone', onRendererLost)
  webContents.on('did-start-navigation', onNavigation)
  powerMonitor.on('lock-screen', onLock)
  powerMonitor.on('suspend', onSuspend)

  return () => {
    service.end(undefined, 'user', false)
    ipcMain.removeListener(ipcChannels.realtimeVoiceAudio, onAudio)
    ipcMain.removeListener(ipcChannels.realtimeVoicePlayed, onPlayed)
    window.removeListener('hide', onHide)
    webContents.removeListener('render-process-gone', onRendererLost)
    webContents.removeListener('did-start-navigation', onNavigation)
    powerMonitor.removeListener('lock-screen', onLock)
    powerMonitor.removeListener('suspend', onSuspend)
  }
}
