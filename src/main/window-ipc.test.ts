import { EventEmitter } from 'node:events'
import type { BrowserWindow, ipcMain } from 'electron'
import { expect, it, vi } from 'vitest'
import { ipcChannels } from '../shared/ipc-channels'
import { findConversationWindow } from './conversation-window'
import { showWindow } from './window'
import { registerWindowIpcHandlers } from './window-ipc'

vi.mock('electron', () => ({ clipboard: {} }))
vi.mock('./window', () => ({ showWindow: vi.fn() }))
vi.mock('./conversation-window', () => ({ findConversationWindow: vi.fn() }))
vi.mock('./trusted-ipc-sender', () => ({ assertTrustedSender: vi.fn() }))

it('brings the own window of a conversation to the front, if it has one', () => {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const window = { webContents: new EventEmitter() }
  registerWindowIpcHandlers(((channel: string, handler: (...args: unknown[]) => unknown) => {
    handlers.set(channel, handler)
  }) as typeof ipcMain.handle, window as unknown as BrowserWindow)
  const showConversation = handlers.get(ipcChannels.windowShowConversation)!
  const id = crypto.randomUUID()
  showConversation({}, id)
  expect(showWindow).not.toHaveBeenCalled()
  const own = {} as BrowserWindow
  vi.mocked(findConversationWindow).mockReturnValue(own)
  showConversation({}, id)
  expect(findConversationWindow).toHaveBeenLastCalledWith(id)
  expect(showWindow).toHaveBeenCalledExactlyOnceWith(own)
  expect(() => showConversation({}, 'not an id')).toThrow()
})

it('relays only direct HTML preview Escape keydowns and removes the listener on disposal', () => {
  const mainFrame = { url: 'file:///app/index.html', parent: null }
  const contents = Object.assign(new EventEmitter(), {
    mainFrame, focusedFrame: mainFrame as { url: string; parent: unknown } | null, send: vi.fn()
  })
  let destroyed = false
  const window = { get webContents() {
    if (destroyed) throw new Error('Object has been destroyed')
    return contents
  } }
  const dispose = registerWindowIpcHandlers(vi.fn() as typeof ipcMain.handle, window as unknown as BrowserWindow)
  const input = (key = 'Escape', type = 'keyDown'): void => { contents.emit('before-input-event', {}, { key, type }) }
  input()
  contents.focusedFrame = null
  input()
  contents.focusedFrame = { url: 'https://example.com', parent: mainFrame }
  input()
  contents.focusedFrame = { url: 'goodbuddy-html://preview/?html=test', parent: {} }
  input()
  contents.focusedFrame = { url: 'goodbuddy-html://preview/?html=test#section', parent: mainFrame }
  input('Tab')
  input('Escape', 'keyUp')
  expect(contents.send).not.toHaveBeenCalled()
  input()
  expect(contents.send).toHaveBeenCalledExactlyOnceWith(ipcChannels.windowPreviewEscape)
  destroyed = true
  dispose()
  input()
  expect(contents.send).toHaveBeenCalledTimes(1)
  expect(contents.listenerCount('before-input-event')).toBe(0)
})
