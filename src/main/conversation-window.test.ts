import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { conversationWindowPrefix } from '../shared/conversation-window-contract'
import { ipcChannels } from '../shared/ipc-channels'
import { allowConversationWindow, findConversationWindow, manageConversationWindow } from './conversation-window'
import { loadConversationWindowBounds, saveConversationWindowBounds } from './conversation-window-state'

const workArea = { x: 0, y: 0, width: 1920, height: 1040 }
vi.mock('electron', () => ({ screen: { getDisplayMatching: vi.fn(() => ({ workArea })) } }))
vi.mock('./conversation-window-state', () => ({
  loadConversationWindowBounds: vi.fn(async () => undefined),
  saveConversationWindowBounds: vi.fn()
}))

class FakeWindow extends EventEmitter {
  webContents = Object.assign(new EventEmitter(), {
    setWindowOpenHandler: vi.fn(),
    setBackgroundThrottling: vi.fn(),
    send: vi.fn(),
    mainFrame: {},
    focusedFrame: undefined as unknown
  })
  destroyed = false
  isDestroyed = (): boolean => this.destroyed
  getNormalBounds = vi.fn(() => ({ x: 10, y: 20, width: 900, height: 700 }))
  setBounds = vi.fn()
  removeMenu = vi.fn()
  show = vi.fn()
  destroy = vi.fn(() => {
    this.destroyed = true
    this.emit('closed')
  })
}

const openLink = vi.fn()
const name = `${conversationWindowPrefix}a`
const createMain = (): FakeWindow => {
  const main = new FakeWindow()
  manageConversationWindow(main as unknown as BrowserWindow, openLink)
  return main
}
const openChild = (main: FakeWindow, frameName = name): FakeWindow => {
  const child = new FakeWindow()
  main.webContents.emit('did-create-window', child, { frameName })
  return child
}

beforeEach(() => { vi.clearAllMocks() })

describe('conversation window', () => {
  it('allows only its own empty window', () => {
    expect(allowConversationWindow({ frameName: name, url: 'about:blank', features: '' })).toMatchObject({
      action: 'allow', overrideBrowserWindowOptions: { show: false, resizable: true, width: 900, height: 700 }
    })
    expect(allowConversationWindow({ frameName: name, url: 'about:blank', features: 'left=1,top=2,width=600,height=500' })
      ?.overrideBrowserWindowOptions).not.toHaveProperty('width')
    expect(allowConversationWindow({ frameName: name, url: 'https://example.com/', features: '' })).toBeUndefined()
    expect(allowConversationWindow({ frameName: 'other', url: 'about:blank', features: '' })).toBeUndefined()
  })

  it('cannot leave its page and leaves other windows alone', () => {
    const main = createMain()
    const other = openChild(main, 'other')
    expect(other.webContents.setWindowOpenHandler).not.toHaveBeenCalled()
    const child = openChild(main)
    expect(child.webContents.setWindowOpenHandler).toHaveBeenCalledWith(openLink)
    expect(child.removeMenu).toHaveBeenCalledTimes(process.platform === 'darwin' ? 0 : 1)
    const event = { preventDefault: vi.fn() }
    child.webContents.emit('will-navigate', event)
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(child.show).not.toHaveBeenCalled()
    child.emit('ready-to-show')
    expect(child.show).toHaveBeenCalledOnce()
  })

  it('keeps the main window rendering at full speed until the last one closes', () => {
    const main = createMain()
    const throttle = main.webContents.setBackgroundThrottling
    const first = openChild(main)
    const second = openChild(main, `${conversationWindowPrefix}b`)
    expect(throttle.mock.calls).toEqual([[false]])
    first.destroy()
    expect(throttle).toHaveBeenCalledOnce()
    second.destroy()
    expect(throttle.mock.calls).toEqual([[false], [true]])
    openChild(main)
    expect(throttle).toHaveBeenLastCalledWith(false)
  })

  it('can be found by its conversation while it exists', () => {
    const main = createMain()
    const child = openChild(main)
    expect(findConversationWindow('a')).toBe(child)
    expect(findConversationWindow('b')).toBeUndefined()
    child.destroy()
    expect(findConversationWindow('a')).toBeUndefined()
  })

  it('returns to its remembered place, but always on a display', async () => {
    vi.mocked(loadConversationWindowBounds).mockResolvedValueOnce({ x: 5000, y: -900, width: 4000, height: 100 })
    const child = openChild(createMain())
    await vi.waitFor(() => expect(child.setBounds).toHaveBeenCalledWith({ x: 0, y: 0, width: 1920, height: 360 }))
    child.emit('move')
    expect(saveConversationWindowBounds).toHaveBeenCalledWith(name, { x: 10, y: 20, width: 900, height: 700 })
  })

  it('ends with the page that renders it', () => {
    const main = createMain()
    const child = openChild(main)
    main.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
    main.webContents.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
    expect(child.destroy).not.toHaveBeenCalled()
    main.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    expect(child.destroy).toHaveBeenCalledOnce()
    expect(main.webContents.eventNames()).toEqual(['did-create-window'])
    expect(main.listenerCount('closed')).toBe(0)

    const crashed = openChild(main)
    main.webContents.emit('render-process-gone')
    expect(crashed.destroy).toHaveBeenCalledOnce()
    const last = openChild(main)
    main.destroy()
    expect(last.destroy).toHaveBeenCalledOnce()
  })

  it('hands Escape in a preview to the page that owns the dialog', () => {
    const main = createMain()
    const { webContents } = openChild(main)
    const escape = (): boolean => webContents.emit('before-input-event', {}, { type: 'keyDown', key: 'Escape' })
    webContents.focusedFrame = webContents.mainFrame
    escape()
    expect(main.webContents.send).not.toHaveBeenCalled()
    webContents.focusedFrame = { parent: webContents.mainFrame, url: 'goodbuddy-html://preview/one' }
    escape()
    expect(main.webContents.send).toHaveBeenCalledExactlyOnceWith(ipcChannels.windowPreviewEscape)
  })
})
