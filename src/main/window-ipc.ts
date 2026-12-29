import { clipboard, type BrowserWindow, type ipcMain } from 'electron'
import { assistantIdSchema } from '../shared/assistant-contracts'
import { clipboardTextSchema } from '../shared/contracts'
import { ipcChannels } from '../shared/ipc-channels'
import { findConversationWindow } from './conversation-window'
import { forwardPreviewEscape } from './preview-escape'
import { assertTrustedSender } from './trusted-ipc-sender'
import { showWindow } from './window'

export function registerClipboardIpcHandlers(
  registerHandler: typeof ipcMain.handle,
  window: BrowserWindow
): void {
  registerHandler(ipcChannels.clipboardReadText, (event) => {
    assertTrustedSender(event, window)
    return clipboard.readText().then((text) => clipboardTextSchema.parse(text))
  })

  registerHandler(ipcChannels.clipboardWriteText, (event, input) => {
    assertTrustedSender(event, window)
    return clipboard.writeText(clipboardTextSchema.parse(input))
  })
}

export function registerWindowIpcHandlers(
  registerHandler: typeof ipcMain.handle,
  window: BrowserWindow
): () => void {
  const stopPreviewEscape = forwardPreviewEscape(window.webContents)
  registerHandler(ipcChannels.appShow, (event) => {
    assertTrustedSender(event, window)
    showWindow(window)
  })

  registerHandler(ipcChannels.windowShowConversation, (event, input: unknown) => {
    assertTrustedSender(event, window)
    const conversationWindow = findConversationWindow(assistantIdSchema.parse(input))
    if (conversationWindow) showWindow(conversationWindow)
  })

  registerHandler(ipcChannels.appHide, (event) => {
    assertTrustedSender(event, window)
    window.hide()
  })

  registerHandler(ipcChannels.windowMinimize, (event) => {
    assertTrustedSender(event, window)
    window.minimize()
  })

  registerHandler(ipcChannels.windowToggleMaximize, (event) => {
    assertTrustedSender(event, window)
    if (window.isMaximized()) {
      window.unmaximize()
    } else {
      window.maximize()
    }
  })

  registerHandler(ipcChannels.windowClose, (event) => {
    assertTrustedSender(event, window)
    window.close()
  })

  registerHandler(ipcChannels.windowIsMaximized, (event): boolean => {
    assertTrustedSender(event, window)
    return window.isMaximized()
  })
  return stopPreviewEscape
}
