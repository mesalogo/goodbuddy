import { cleanup, fireEvent, render, screen, act } from '@testing-library/react'
import { useRef, useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { applicationSettingsSchema, defaultLocalToolEnvironmentSettings, type ApplicationSettings } from '../../shared/application-settings-contracts'
import { ApplicationMenu } from './ApplicationMenu'
import { isBrowserViewportOccluded } from './browser-viewport-occlusion'

const settings = applicationSettingsSchema.parse({
  checkUpdatesOnStartup: false, updateSource: 'github', modelDownloadSource: 'modelscope',
  localToolEnvironment: defaultLocalToolEnvironmentSettings,
  conversationHtmlRenderingEnabled: true, remoteProjectsEnabled: false,
})
function Harness({ value = settings, pending = false, error, onOpen = vi.fn(), onManage = vi.fn(), onSettings, onRetry = vi.fn() }: {
  value?: ApplicationSettings | null; pending?: boolean; error?: string
  onOpen?: (id: string) => void; onManage?: () => void; onSettings?: () => void; onRetry?: () => void
}): React.JSX.Element {
  const anchorRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return <><button ref={anchorRef} onClick={() => setOpen(!open)}>Launcher</button><button>Outside</button>
    {open && <ApplicationMenu anchorRef={anchorRef} settings={value ?? undefined} pending={pending} error={error}
      onClose={() => setOpen(false)} onOpen={onOpen} onManage={onManage} onSettings={onSettings} onRetry={onRetry} />}</>
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('offers an app settings shortcut beside Manage Apps', () => {
  const onManage = vi.fn()
  const onSettings = vi.fn()
  render(<Harness onManage={onManage} onSettings={onSettings} />)
  const trigger = screen.getByText('Launcher')
  fireEvent.click(trigger)
  const gear = screen.getByRole('menuitem', { name: '应用设置' })
  expect(gear.parentElement).toBe(screen.getByRole('menuitem', { name: '管理应用与工具' }).parentElement)
  fireEvent.keyDown(document.activeElement!, { key: 'End' })
  expect(gear).toHaveFocus()
  fireEvent.click(gear)
  expect(onSettings).toHaveBeenCalledOnce()
  expect(onManage).not.toHaveBeenCalled()
  expect(trigger).toHaveFocus()
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
})

it('only shows device sharing when explicitly enabled and removes it on disable', () => {
  const onOpen = vi.fn()
  const { rerender } = render(<Harness onOpen={onOpen} />)
  fireEvent.click(screen.getByText('Launcher'))
  expect(screen.queryByRole('menuitem', { name: '设备共享（技术预览）' })).not.toBeInTheDocument()
  rerender(<Harness value={{ ...settings, deviceSharingEnabled: true }} onOpen={onOpen} />)
  fireEvent.click(screen.getByRole('menuitem', { name: '设备共享（技术预览）' }))
  expect(onOpen).toHaveBeenCalledWith('device-sharing')
  fireEvent.click(screen.getByText('Launcher'))
  rerender(<Harness value={{ ...settings, deviceSharingEnabled: false }} onOpen={onOpen} />)
  expect(screen.queryByRole('menuitem', { name: '设备共享（技术预览）' })).not.toBeInTheDocument()
})

it('lists Hosts once settings load, even while remote capability is off', () => {
  const onOpen = vi.fn()
  const { rerender } = render(<Harness value={null} pending onOpen={onOpen} />)
  fireEvent.click(screen.getByText('Launcher'))
  expect(screen.queryByRole('menuitem', { name: '主机管理' })).not.toBeInTheDocument()
  rerender(<Harness onOpen={onOpen} />)
  fireEvent.click(screen.getByRole('menuitem', { name: '主机管理' }))
  expect(onOpen).toHaveBeenCalledWith('remote-hosts')
})

it('lists apps in the fixed order, filtered by enablement only and ignoring a saved custom order', () => {
  const value = { ...settings, magicNotesEnabled: true, localInferenceEnabled: true, heartbeatEnabled: true,
    applicationNavigation: { ...settings.applicationNavigation, order: ['local-inference', 'heartbeat', 'magic-notes', 'knowledge', 'device-sharing', 'remote-hosts'] as ApplicationSettings['applicationNavigation']['order'] } }
  const onOpen = vi.fn()
  const { rerender } = render(<Harness value={value} onOpen={onOpen} />)
  fireEvent.click(screen.getByText('Launcher'))
  expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['魔法笔记', '知识库', '监督者', '主机管理', '本机推理监控', '管理应用与工具'])
  rerender(<Harness value={{ ...value, magicNotesEnabled: false }} onOpen={onOpen} />)
  expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['知识库', '监督者', '主机管理', '本机推理监控', '管理应用与工具'])
  fireEvent.click(screen.getByRole('menuitem', { name: '本机推理监控' }))
  expect(onOpen).toHaveBeenCalledWith('local-inference')
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
})

it('shows loading and actionable errors while keeping Supervisor unavailable until enabled', () => {
  const onRetry = vi.fn()
  const { rerender } = render(<Harness value={null} pending onRetry={onRetry} />)
  fireEvent.click(screen.getByText('Launcher'))
  expect(screen.getByRole('status')).toBeInTheDocument()
  expect(screen.getByRole('menuitem', { name: '知识库' })).toBeInTheDocument()
  expect(screen.queryByRole('menuitem', { name: '监督者' })).not.toBeInTheDocument()
  rerender(<Harness value={null} error="Cannot read settings" onRetry={onRetry} />)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('Cannot read settings')
  fireEvent.click(screen.getByRole('menuitem', { name: '重新读取' }))
  expect(onRetry).toHaveBeenCalledOnce()
})

it('keeps its height during a background refresh once settings are loaded', () => {
  const { rerender } = render(<Harness />)
  fireEvent.click(screen.getByText('Launcher'))
  const items = screen.getAllByRole('menuitem').map(item => item.textContent)
  rerender(<Harness pending />)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(items)
})

it('supports arrow, Home, End, Escape, outside focus and pointer dismissal and management focus handoff', () => {
  const onManage = vi.fn()
  render(<Harness onManage={onManage} />)
  const trigger = screen.getByText('Launcher')
  fireEvent.click(trigger)
  const items = screen.getAllByRole('menuitem')
  expect(items[0]).toHaveFocus()
  fireEvent.keyDown(document.activeElement!, { key: 'End' })
  expect(items.at(-1)).toHaveFocus()
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
  expect(items[0]).toHaveFocus()
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
  expect(items.at(-1)).toHaveFocus()
  fireEvent.keyDown(document.activeElement!, { key: 'Home' })
  expect(items[0]).toHaveFocus()
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  expect(trigger).toHaveFocus()
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  fireEvent.click(trigger)
  act(() => screen.getByText('Outside').focus())
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  expect(screen.getByText('Outside')).toHaveFocus()
  fireEvent.click(trigger)
  fireEvent.pointerDown(screen.getByText('Outside'))
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  fireEvent.click(trigger)
  fireEvent.click(screen.getByRole('menuitem', { name: '管理应用与工具' }))
  expect(onManage).toHaveBeenCalledOnce()
  expect(trigger).toHaveFocus()
})

it('anchors upward, clamps to a narrow viewport, repositions on resize and uses shared native viewport occlusion', () => {
  vi.stubGlobal('innerWidth', 320)
  vi.stubGlobal('innerHeight', 400)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('role') === 'menu' ? new DOMRect(24, 92, 280, 200) : new DOMRect(270, 300, 34, 34)
  })
  render(<Harness />)
  fireEvent.click(screen.getByText('Launcher'))
  const menu = screen.getByRole('menu')
  expect(menu).toHaveStyle({ left: '24px', top: '92px', width: '280px', maxHeight: '276px' })
  const host = screen.getByText('Outside')
  expect(isBrowserViewportOccluded(host, new DOMRect(200, 100, 100, 100))).toBe(true)
  expect(isBrowserViewportOccluded(host, new DOMRect(400, 100, 100, 100))).toBe(false)
  vi.stubGlobal('innerWidth', 240)
  vi.stubGlobal('innerHeight', 220)
  fireEvent(window, new Event('resize'))
  expect(menu).toHaveStyle({ left: '16px', top: '16px', width: '208px', maxHeight: '188px' })
  fireEvent.keyDown(menu, { key: 'Tab' })
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  expect(isBrowserViewportOccluded(host, new DOMRect(200, 100, 100, 100))).toBe(false)
})

it('flips a top anchor downward and keeps the menu in view when its anchor scrolls offscreen', () => {
  vi.stubGlobal('innerWidth', 420)
  vi.stubGlobal('innerHeight', 480)
  let anchorTop = 20
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('role') === 'menu' ? new DOMRect(124, 62, 280, 200) : new DOMRect(360, anchorTop, 34, 34)
  })
  render(<Harness />)
  fireEvent.click(screen.getByText('Launcher'))
  const menu = screen.getByRole('menu')
  Object.defineProperty(menu, 'scrollHeight', { value: 200, configurable: true })
  fireEvent(window, new Event('resize'))
  expect(menu).toHaveStyle({ top: '62px', left: '124px', maxHeight: '402px' })
  anchorTop = -100
  fireEvent(window, new Event('scroll'))
  expect(menu).toHaveStyle({ top: '16px', maxHeight: '448px' })
})
