import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { voiceAssistantWindowName } from '../../shared/voice-assistant-contracts'
import { allowVoiceAssistantWindow, manageVoiceAssistantWindow } from './voice-assistant-window'

const workArea = { x: 0, y: 0, width: 1920, height: 1040 }
vi.mock('electron', () => ({ screen: { getDisplayMatching: vi.fn(() => ({ workArea })) } }))

class FakeWindow extends EventEmitter {
  webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler: vi.fn() })
  focused = false
  destroyed = false
  minimized = false
  isFocused = (): boolean => this.focused
  isMinimized = (): boolean => this.minimized
  isDestroyed = (): boolean => this.destroyed
  getBounds = vi.fn(() => ({ x: 0, y: 0, width: 1180, height: 760 }))
  setBounds = vi.fn()
  setAlwaysOnTop = vi.fn()
  showInactive = vi.fn()
  hide = vi.fn()
  destroy = vi.fn(() => {
    this.destroyed = true
    this.emit('closed')
  })
}

const openLink = vi.fn()
const setup = (options: { x?: number; y?: number; focused?: boolean; frameName?: string } = {}) => {
  const main = new FakeWindow()
  main.focused = options.focused ?? false
  manageVoiceAssistantWindow(main as unknown as BrowserWindow, openLink)
  const child = new FakeWindow()
  main.webContents.emit('did-create-window', child, { frameName: options.frameName ?? voiceAssistantWindowName, options })
  return { main, child }
}

describe('voice assistant window', () => {
  it('allows only its own empty window, which never takes the focus', () => {
    expect(allowVoiceAssistantWindow({ frameName: voiceAssistantWindowName, url: 'about:blank' })).toMatchObject({
      action: 'allow', overrideBrowserWindowOptions: { focusable: false, alwaysOnTop: true, show: false }
    })
    expect(allowVoiceAssistantWindow({ frameName: voiceAssistantWindowName, url: 'https://example.com/' })).toBeUndefined()
    expect(allowVoiceAssistantWindow({ frameName: '', url: 'about:blank' })).toBeUndefined()
  })

  it('is visible only while the main window is not in use', () => {
    const { main, child } = setup({ focused: true })
    expect(child.webContents.setWindowOpenHandler).toHaveBeenCalledWith(openLink)
    expect(child.showInactive).not.toHaveBeenCalled()
    main.emit('blur')
    expect(child.showInactive).toHaveBeenCalledOnce()
    main.emit('focus')
    expect(child.hide).toHaveBeenCalledOnce()
    expect(setup().child.showInactive).toHaveBeenCalledOnce()
    expect(setup({ frameName: 'other' }).child.showInactive).not.toHaveBeenCalled()
  })

  it('stays visible while the main window is minimized, whatever its focus events say', () => {
    const { main, child } = setup({ focused: true })
    main.minimized = true
    main.emit('minimize')
    expect(child.showInactive).toHaveBeenCalledOnce()
    main.emit('focus')
    expect(child.hide).not.toHaveBeenCalled()

    main.minimized = false
    main.focused = false
    main.emit('restore')
    expect(child.hide).not.toHaveBeenCalled()
    main.focused = true
    main.emit('restore')
    expect(child.hide).toHaveBeenCalledOnce()
  })

  it('opens at the remembered place, but always on a display', () => {
    const size = { width: 360, height: 220 }
    expect(setup().child.setBounds).toHaveBeenCalledWith({ x: 1536, y: 796, ...size })
    expect(setup({ x: 100, y: 50 }).child.setBounds).toHaveBeenCalledWith({ x: 100, y: 50, ...size })
    expect(setup({ x: 5000, y: -900 }).child.setBounds).toHaveBeenCalledWith({ x: 1560, y: 0, ...size })
  })

  it('closes when the main window reloads and lets go of it', () => {
    const { main, child } = setup()
    main.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
    main.webContents.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
    expect(child.destroy).not.toHaveBeenCalled()
    main.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    expect(child.destroy).toHaveBeenCalledOnce()
    expect(main.eventNames()).toEqual([])
    expect(main.webContents.eventNames()).toEqual(['did-create-window'])
  })
})
