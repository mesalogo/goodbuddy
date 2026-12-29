import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  MarketplaceRuntimeInventory,
  MarketplaceRuntimeItem,
  RuntimeStoreCatalog,
  RuntimeStoreListing,
  RuntimeStoreOffer,
} from '../../shared/marketplace-runtime-contracts'
import { changeUiLocale } from './i18n'
import {
  applicationSettingsSchema,
  defaultApplicationNavigation,
  defaultLocalToolEnvironmentSettings,
} from '../../shared/application-settings-contracts'
import {
  ApplicationAvailability,
  ApplicationCenter,
  ApplicationSettingsView,
  isApplicationEnabled,
  isApplicationOpenable,
} from './ApplicationCenter'
import { loadVoiceSettings } from './voice-settings-store'

const settings = applicationSettingsSchema.parse({
  checkUpdatesOnStartup: false,
  updateSource: 'github',
  modelDownloadSource: 'modelscope',
  localToolEnvironment: defaultLocalToolEnvironmentSettings,
  conversationHtmlRenderingEnabled: true,
  remoteProjectsEnabled: false,
})
const props = () => ({
  settings,
  pending: false,
  onClose: vi.fn(),
  onOpen: vi.fn(),
  onUpdate: vi.fn(async () => true),
  onRetry: vi.fn(),
})
afterEach(async () => {
  cleanup()
  await changeUiLocale('zh-CN')
})

describe('Application Center', () => {
  const card = (name: string): HTMLElement => screen.getByText(name, { exact: true, selector: 'strong' }).closest('article')!

  it('shows cards in the fixed order with enable and pin switches and a settings button in the footer', () => {
    const handlers = props()
    render(<ApplicationCenter {...handlers} />)
    const work = document.querySelector<HTMLElement>('.application-center__cards')!
    expect(within(work).getAllByRole('article').map((item) => item.querySelector('strong')?.textContent))
      .toEqual(['魔法笔记', '知识库', '监督者', '主机管理', '本机推理监控', '设备共享（技术预览）'])
    expect(screen.queryByRole('button', { name: /上移|下移/u })).not.toBeInTheDocument()
    for (const item of within(work).getAllByRole('article')) expect(item).not.toHaveAttribute('draggable')
    const notes = card('魔法笔记')
    const footer = notes.querySelector('footer')!
    expect(within(footer).getByRole('switch', { name: '启用魔法笔记' })).toBeChecked()
    expect(within(footer).getByRole('switch', { name: '魔法笔记常驻左侧菜单' })).toBeChecked()
    expect(within(footer).getByRole('button', { name: '魔法笔记 应用设置' })).toBeInTheDocument()
  })

  it('switches enablement and pinning straight from the card, waiting for confirmed settings', () => {
    const handlers = props()
    const { rerender } = render(<ApplicationCenter {...handlers} settings={{ ...settings, localInferenceEnabled: false }} />)
    const inference = card('本机推理监控')
    const enable = within(inference).getByRole('switch', { name: '启用本机推理监控' })
    expect(enable).not.toBeChecked()
    expect(within(inference).getByRole('button', { name: '打开本机推理监控' })).toBeDisabled()
    fireEvent.click(enable)
    expect(handlers.onUpdate).toHaveBeenLastCalledWith({ localInferenceEnabled: true })
    expect(enable).not.toBeChecked()
    // Local inference is a dialog: it cannot be pinned to the left navigation.
    expect(within(inference).queryByRole('switch', { name: '本机推理监控常驻左侧菜单' })).not.toBeInTheDocument()
    const pin = within(card('主机管理')).getByRole('switch', { name: '主机管理常驻左侧菜单' })
    fireEvent.click(pin)
    expect(handlers.onUpdate).toHaveBeenLastCalledWith({
      applicationNavigation: { ...defaultApplicationNavigation, pinned: { ...defaultApplicationNavigation.pinned, 'remote-hosts': false } },
    })
    rerender(<ApplicationCenter {...handlers} pending />)
    for (const toggle of screen.getAllByRole('switch')) expect(toggle).toBeDisabled()
    rerender(<ApplicationCenter {...handlers} locked error="无法确认保存结果" />)
    expect(screen.getByRole('alert')).toHaveTextContent('无法确认保存结果')
    for (const toggle of screen.getAllByRole('switch')) expect(toggle).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '重新读取' }))
    expect(handlers.onRetry).toHaveBeenCalledOnce()
  })

  it('keeps 知识库 always enabled: only a pin switch, no enable switch or settings', () => {
    const handlers = props()
    render(<ApplicationCenter {...handlers} />)
    const knowledge = card('知识库')
    expect(within(knowledge).queryByRole('switch', { name: /^启用/u })).not.toBeInTheDocument()
    const pin = within(knowledge).getByRole('switch', { name: '知识库常驻左侧菜单' })
    expect(pin).toBeChecked()
    expect(within(knowledge).queryByRole('button', { name: /应用设置/u })).not.toBeInTheDocument()
    fireEvent.click(pin)
    expect(handlers.onUpdate).toHaveBeenLastCalledWith({
      applicationNavigation: { ...defaultApplicationNavigation, pinned: { ...defaultApplicationNavigation.pinned, knowledge: false } },
    })
    fireEvent.click(within(knowledge).getByRole('button', { name: '打开知识库' }))
    expect(handlers.onOpen).toHaveBeenCalledWith('knowledge')
  })

  it('offers device sharing a pin switch and its settings, and opens it once enabled', () => {
    const handlers = props()
    const { rerender } = render(<ApplicationCenter {...handlers} />)
    expect(isApplicationEnabled(undefined, 'device-sharing')).toBe(false)
    const sharing = card('设备共享（技术预览）')
    expect(within(sharing).getByRole('switch', { name: '设备共享（技术预览）常驻左侧菜单' })).not.toBeChecked()
    expect(within(sharing).getByRole('button', { name: '打开设备共享（技术预览）' })).toBeDisabled()
    fireEvent.click(within(sharing).getByRole('switch', { name: '启用设备共享（技术预览）' }))
    expect(handlers.onUpdate).toHaveBeenLastCalledWith({ deviceSharingEnabled: true })
    rerender(<ApplicationCenter {...handlers} settings={{ ...settings, deviceSharingEnabled: true }} />)
    fireEvent.click(within(card('设备共享（技术预览）')).getByRole('button', { name: '打开设备共享（技术预览）' }))
    expect(handlers.onOpen).toHaveBeenCalledWith('device-sharing')
    fireEvent.click(within(card('设备共享（技术预览）')).getByRole('button', { name: '设备共享（技术预览） 应用设置' }))
    expect(screen.getByRole('switch', { name: '常驻左侧菜单' })).toBeInTheDocument()
  })

  it('opens Hosts while remote capability is off and switches it through the shared remote projects setting', () => {
    const handlers = props()
    render(<ApplicationCenter {...handlers} />)
    expect(isApplicationEnabled(settings, 'remote-hosts')).toBe(false)
    expect(isApplicationOpenable(settings, 'remote-hosts')).toBe(true)
    expect(isApplicationOpenable(undefined, 'remote-hosts')).toBe(false)
    const hosts = card('主机管理')
    fireEvent.click(within(hosts).getByRole('button', { name: '打开主机管理' }))
    expect(handlers.onOpen).toHaveBeenCalledWith('remote-hosts')
    fireEvent.click(within(hosts).getByRole('switch', { name: '启用主机管理' }))
    expect(handlers.onUpdate).toHaveBeenLastCalledWith({ remoteProjectsEnabled: true })
    fireEvent.click(within(hosts).getByRole('button', { name: '主机管理 应用设置' }))
    expect(screen.getByRole('switch', { name: '启用远程能力' })).not.toBeChecked()
    expect(screen.getByText(/主机、凭据、远程项目和 Agent 离线包都会保留/u)).toBeVisible()
  })

  it.each([undefined, false])('keeps the supervisor disabled with preference %s until explicitly enabled', (heartbeatEnabled) => {
    const handlers = props()
    render(<ApplicationCenter {...handlers} settings={{ ...settings, heartbeatEnabled }} />)
    const supervisor = card('监督者')
    const open = within(supervisor).getByRole('button', { name: '打开监督者' })
    expect(open).toBeDisabled()
    fireEvent.click(open)
    expect(handlers.onOpen).not.toHaveBeenCalled()
    fireEvent.click(within(supervisor).getByRole('switch', { name: '启用监督者' }))
    expect(handlers.onUpdate).toHaveBeenLastCalledWith({ heartbeatEnabled: true })
  })

  it('searches cards, opens without pinning, and restores focus', () => {
    const handlers = props()
    const trigger = document.createElement('button')
    document.body.append(trigger)
    trigger.focus()
    const { unmount } = render(<ApplicationCenter {...handlers} settings={{
      ...settings,
      applicationNavigation: { ...defaultApplicationNavigation, pinned: { ...defaultApplicationNavigation.pinned, 'magic-notes': false } },
    }} />)
    const search = screen.getByRole('searchbox', { name: '搜索内置应用' })
    expect(search).toHaveFocus()
    fireEvent.change(search, { target: { value: '笔记' } })
    fireEvent.click(screen.getByRole('button', { name: '打开魔法笔记' }))
    expect(handlers.onOpen).toHaveBeenCalledWith('magic-notes')
    expect(handlers.onUpdate).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(handlers.onClose).toHaveBeenCalledOnce()
    unmount()
    expect(trigger).toHaveFocus()
    trigger.remove()
  })

  it.each(['zh-CN', 'en-US'] as const)('keeps disable consequences visible and pin help separate in %s', async (locale) => {
    await changeUiLocale(locale)
    const onUpdate = vi.fn(async () => true)
    const { container } = render(<ApplicationSettingsView id="magic-notes" settings={settings} pending={false} onUpdate={onUpdate} />)
    const pinLabel = locale === 'zh-CN' ? '常驻左侧菜单' : 'Pin to sidebar'
    const explanation = locale === 'zh-CN' ? '常驻只控制左侧捷径。' : 'Pinning only controls the sidebar shortcut.'
    const consequence = locale === 'zh-CN' ? /不停止已有请求或后台服务/ : /without stopping existing requests or background services/
    expect(screen.getByText(explanation)).not.toBeVisible()
    expect(screen.getByText(consequence)).toBeVisible()
    const help = screen.getByRole('button', { name: pinLabel })
    expect(container.querySelector('label .inline-help, button .inline-help, summary .inline-help')).toBeNull()
    const pin = screen.getByRole('switch', { name: pinLabel })
    expect(pin).toHaveAccessibleDescription(explanation)
    const checked = (pin as HTMLInputElement).checked
    fireEvent.click(help)
    expect(onUpdate).not.toHaveBeenCalled()
    expect((pin as HTMLInputElement).checked).toBe(checked)
    expect(screen.getByRole('tooltip')).toHaveTextContent(explanation)
    expect(screen.getByRole('tooltip')).not.toHaveTextContent(consequence)
    expect(pin).toHaveAccessibleDescription(explanation)
  })

  it('returns from compact settings through header navigation without losing the search', () => {
    render(<ApplicationCenter {...props()} />)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '笔记' } })
    const body = screen.getByRole('searchbox').closest('.application-center__body')!
    body.scrollTop = 200
    fireEvent.click(screen.getByRole('button', { name: '魔法笔记 应用设置' }))
    const dialog = screen.getByRole('dialog', { name: '魔法笔记' })
    expect(dialog).toHaveClass('application-center--detail')
    // Same layout as system settings: app tabs on the left, settings on the right.
    const tabs = within(dialog).getByRole('tablist', { name: '应用' })
    expect(within(tabs).getByRole('tab', { name: '魔法笔记' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(within(tabs).getByRole('tab', { name: '监督者' }))
    expect(screen.getByRole('dialog', { name: '监督者' })).toBe(dialog)
    expect(within(dialog).getByRole('switch', { name: '启用应用' })).toBeInTheDocument()
    const back = within(dialog).getByRole('button', { name: '返回商店' })
    expect(back.closest('.settings-panel__header')).not.toBeNull()
    fireEvent.click(back)
    expect(screen.getByRole('searchbox')).toHaveValue('笔记')
    expect(screen.getByRole('searchbox')).toHaveFocus()
    expect(dialog).not.toHaveClass('application-center--detail')
  })

  it.each([
    { state: 'loading', settings: undefined },
    { state: 'missing preference', settings },
    { state: 'explicitly disabled', settings: { ...settings, heartbeatEnabled: false } },
  ])('hides supervisor content when settings are $state', ({ settings: current }) => {
    const enabled = isApplicationEnabled(current, 'heartbeat')
    expect(enabled).toBe(false)
    const { rerender } = render(
      <ApplicationAvailability enabled={enabled}>
        <button>Supervisor content</button>
      </ApplicationAvailability>,
    )
    expect(screen.queryByRole('button', { name: 'Supervisor content' })).not.toBeInTheDocument()
    expect(screen.getByText('Supervisor content')).not.toBeVisible()
    expect(screen.getByText('Supervisor content').closest('.application-page-content')).toHaveAttribute('inert')
    rerender(
      <ApplicationAvailability enabled={isApplicationEnabled({ ...settings, heartbeatEnabled: true }, 'heartbeat')}>
        <button>Supervisor content</button>
      </ApplicationAvailability>,
    )
    expect(screen.getByRole('button', { name: 'Supervisor content' })).toBeVisible()
  })
  it('provides a recoverable search empty state and no market or system tools', () => {
    render(<ApplicationCenter {...props()} />)
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.queryByText('安装')).not.toBeInTheDocument()
    expect(screen.queryByText('终端')).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'absent' },
    })
    expect(screen.getByText('未找到相关应用')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '清除搜索' }))
    expect(screen.getAllByRole('article')).toHaveLength(6)
  })

  it('edits all notes preferences through the shared settings form', () => {
    const onUpdate = vi.fn(async () => true)
    render(
      <ApplicationSettingsView
        id="magic-notes"
        settings={settings}
        pending={false}
        onUpdate={onUpdate}
      />,
    )
    fireEvent.click(screen.getByRole('switch', { name: '启用应用' }))
    expect(onUpdate).toHaveBeenLastCalledWith({ magicNotesEnabled: false })
    const pageCount = screen.getByRole('combobox', { name: '发送画布页数' })
    expect(pageCount).toHaveValue('1')
    expect(within(pageCount).getAllByRole('option')).toHaveLength(8)
    expect(pageCount.parentElement).toHaveClass('field')
    const help = screen.getByRole('button', { name: '发送画布页数' })
    expect(help).toHaveClass('inline-help')
    expect(help).not.toHaveAttribute('title')
    expect(help.closest('label, summary')).toBeNull()
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    fireEvent.click(help)
    expect(pageCount).toHaveValue('1')
    expect(onUpdate).toHaveBeenCalledTimes(1)
    expect(pageCount).toHaveAccessibleDescription(expect.stringContaining('不是笔记记录数量'))
    expect(screen.getByRole('tooltip')).toHaveAttribute('id', 'magic-note-canvas-page-count-help')
    fireEvent.change(pageCount, { target: { value: '8' } })
    expect(onUpdate).toHaveBeenLastCalledWith({ magicNoteCanvasPageCount: 8 })
    fireEvent.click(screen.getByRole('switch', { name: '显示未完成待办数量' }))
    expect(onUpdate).toHaveBeenLastCalledWith({
      magicNotesShowIncompleteTodoCount: false,
    })
    fireEvent.click(screen.getByRole('button', { name: '保存后自动' }))
    expect(onUpdate).toHaveBeenLastCalledWith({
      magicNoteCommentMode: 'after-save-auto',
    })
    fireEvent.click(screen.getByRole('button', { name: '要点' }))
    expect(onUpdate).toHaveBeenLastCalledWith({
      magicNoteCommentFormat: 'structured',
    })
  })

  it('lists platform applications with channel status, opens their project, and edits one channel', async () => {
    const snapshot = {
      telegram: { enabled: false, secretConfigured: false, source: 'none', readOnly: false, allowedSenderIds: [], allowGroupMessages: false, status: { state: 'disabled' } },
      weixin: { enabled: true, bindingConfigured: true, source: 'encrypted', status: { state: 'running' } },
      wecom: { enabled: false, botId: '', secretConfigured: false, source: 'none', readOnly: false, allowedSenderIds: [], allowGroupMessages: false, status: { state: 'disabled' } },
      dingtalk: { enabled: true, clientId: 'c', secretConfigured: true, source: 'encrypted', readOnly: false, allowedSenderIds: [], allowGroupMessages: false, status: { state: 'error', lastError: 'x' } },
      feishu: { enabled: false, appId: '', domain: 'feishu', secretConfigured: false, source: 'none', readOnly: false, allowedSenderIds: [], allowGroupMessages: false, status: { state: 'disabled' } },
    }
    Object.defineProperty(window, 'goodbuddy', {
      configurable: true,
      value: {
        channels: {
          getSnapshot: vi.fn(async () => snapshot),
          onStatusChanged: vi.fn(() => () => undefined),
          getWeixinBinding: vi.fn(async () => ({ status: 'stopped' })),
          onWeixinBindingChanged: vi.fn(() => () => undefined),
        },
        settings: { getRuntime: vi.fn(() => new Promise(() => undefined)), detectAgentRuntimes: vi.fn(() => new Promise(() => undefined)) },
      },
    })
    const handlers = props()
    const onOpenChannel = vi.fn()
    const channelProject = { id: 'p1', kind: 'channel', channel: 'weixin' } as never
    render(<ApplicationCenter {...handlers} platform={{ projects: [channelProject], onOpenChannel, onUpdateProject: vi.fn() }} />)
    fireEvent.click(screen.getByRole('tab', { name: '连接器' }))
    const group = await screen.findByRole('region', { name: '平台应用' })
    const weixin = (await within(group).findByText('微信 ClawBot', { exact: true })).closest('article')!
    expect(await within(weixin).findByText(/已连接/u)).toBeInTheDocument()
    const telegram = within(group).getByText('Telegram', { exact: true }).closest('article')!
    expect(within(telegram).getByText(/未配置/u)).toBeInTheDocument()
    // Unconfigured platforms offer "连接" instead of open/settings.
    expect(within(telegram).queryByRole('button', { name: '打开Telegram' })).not.toBeInTheDocument()
    expect(within(telegram).queryByRole('switch')).not.toBeInTheDocument()
    expect(within(telegram).getByRole('button', { name: '连接 Telegram' })).toBeInTheDocument()
    const dingtalk = within(group).getByText('钉钉', { exact: true }).closest('article')!
    expect(dingtalk).toHaveTextContent('连接失败')
    expect(dingtalk.querySelector('.application-card__status')).toHaveAttribute('data-tone', 'error')
    expect(dingtalk.querySelector('.application-card__account')).toHaveTextContent('c')
    expect(within(dingtalk).getByRole('switch', { name: '启用钉钉' })).toBeChecked()
    expect(within(dingtalk).getByRole('button', { name: '钉钉 应用设置' })).toBeInTheDocument()
    expect(dingtalk).toHaveTextContent('消息 · 未设置发送者')
    expect(dingtalk).toHaveTextContent('只有消息')
    // Platforms with tools come first.
    expect(within(group).getAllByRole('article').map((row) => row.querySelector('strong')?.textContent))
      .toEqual(['飞书', '企业微信', '钉钉', '微信 ClawBot', 'Telegram'])
    expect(within(group).getByText(/每个平台连接一个账号/u)).toBeInTheDocument()
    expect(within(group).queryByRole('button', { name: /上移|下移/u })).not.toBeInTheDocument()
    fireEvent.click(within(weixin).getByRole('button', { name: '打开微信 ClawBot' }))
    expect(onOpenChannel).toHaveBeenCalledWith('weixin')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Telegram' } })
    expect(screen.queryByText('微信 ClawBot', { exact: true })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '连接 Telegram' }))
    expect(screen.getByRole('dialog', { name: 'Telegram' })).toHaveClass('application-center--detail')
    expect(await screen.findByText('正在读取消息通道设置…')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '返回商店' }))
    expect(screen.getByRole('searchbox')).toHaveValue('Telegram')
  })

  it('turns a platform application off from its card without touching its other settings', async () => {
    const dingtalk = { enabled: true, clientId: 'c', secretConfigured: true, source: 'encrypted', readOnly: false, allowedSenderIds: ['u1'], allowGroupMessages: true, status: { state: 'running' } }
    const off = { state: 'disabled' }
    const snapshot = {
      telegram: { enabled: false, secretConfigured: false, source: 'none', readOnly: false, allowedSenderIds: [], allowGroupMessages: false, status: off },
      weixin: { enabled: false, bindingConfigured: false, source: 'none', status: off },
      wecom: { enabled: false, botId: '', secretConfigured: false, source: 'none', readOnly: false, allowedSenderIds: [], allowGroupMessages: false, status: off },
      dingtalk,
      feishu: { enabled: false, appId: '', domain: 'feishu', secretConfigured: false, source: 'none', readOnly: false, allowedSenderIds: [], allowGroupMessages: false, status: off },
    }
    const apply = vi.fn(async () => ({ ...snapshot, dingtalk: { ...dingtalk, enabled: false, status: off } }))
    Object.defineProperty(window, 'goodbuddy', {
      configurable: true,
      value: {
        channels: {
          getSnapshot: vi.fn(async () => snapshot), apply,
          onStatusChanged: vi.fn(() => () => undefined),
          getWeixinBinding: vi.fn(async () => ({ status: 'stopped' })),
          onWeixinBindingChanged: vi.fn(() => () => undefined),
        },
        settings: { getRuntime: vi.fn(() => new Promise(() => undefined)), detectAgentRuntimes: vi.fn(() => new Promise(() => undefined)) },
      },
    })
    render(<ApplicationCenter {...props()} platform={{ projects: [], onOpenChannel: vi.fn(), onUpdateProject: vi.fn() }} />)
    fireEvent.click(screen.getByRole('tab', { name: '连接器' }))
    const toggle = await screen.findByRole('switch', { name: '启用钉钉' })
    expect(toggle).toBeChecked()
    fireEvent.click(toggle)
    await vi.waitFor(() => expect(apply).toHaveBeenCalledWith({ dingtalk: {
      enabled: false, clientId: 'c', secret: { action: 'keep' }, allowedSenderIds: ['u1'], allowGroupMessages: true
    } }))
    await vi.waitFor(() => expect(screen.getByRole('switch', { name: '启用钉钉' })).not.toBeChecked())
  })

  it('opens directly on a requested platform application', async () => {
    Object.defineProperty(window, 'goodbuddy', {
      configurable: true,
      value: {
        channels: {
          getSnapshot: vi.fn(() => new Promise(() => undefined)),
          onStatusChanged: vi.fn(() => () => undefined),
          getWeixinBinding: vi.fn(async () => ({ status: 'stopped' })),
          onWeixinBindingChanged: vi.fn(() => () => undefined),
        },
        settings: { getRuntime: vi.fn(() => new Promise(() => undefined)), detectAgentRuntimes: vi.fn(() => new Promise(() => undefined)) },
      },
    })
    render(<ApplicationCenter {...props()} platform={{ projects: [], initialChannel: 'wecom', onOpenChannel: vi.fn(), onUpdateProject: vi.fn() }} />)
    expect(screen.getByRole('dialog', { name: '企业微信' })).toBeInTheDocument()
    expect(await screen.findByText('正在读取消息通道设置…')).toBeInTheDocument()
  })

  it('separates built-in apps, connectors, Skills, and MCP into tabs', async () => {
    const getSnapshot = vi.fn(async () => ({
      skills: [{
        id: 'document-writing', name: '文档写作', description: '起草专业办公文档', version: '1.0.0', tags: [],
        source: 'builtin', digest: 'a'.repeat(64), enabled: true, assignments: ['model'],
      }],
      builtinMcpServers: [], mcpServers: [], obsidian: { vaultPath: '' },
      webSearch: { provider: 'exa', enabled: true, tools: ['web_search', 'web_fetch'] },
      computerCapabilities: [], browserProfiles: { profiles: [], defaultProfileId: null },
    }))
    Object.defineProperty(window, 'goodbuddy', {
      configurable: true,
      value: {
        capabilities: { getSnapshot },
        channels: {
          getSnapshot: vi.fn(() => new Promise(() => undefined)),
          onStatusChanged: vi.fn(() => () => undefined),
          getWeixinBinding: vi.fn(async () => ({ status: 'stopped' })),
          onWeixinBindingChanged: vi.fn(() => () => undefined),
        },
        settings: { getRuntime: vi.fn(() => new Promise(() => undefined)), detectAgentRuntimes: vi.fn(() => new Promise(() => undefined)) },
      },
    })
    render(
      <ApplicationCenter
        {...props()}
        platform={{ projects: [], onOpenChannel: vi.fn(), onUpdateProject: vi.fn() }}
        capabilities={{ magicNotesEnabled: true, onOpenImageModelSettings: vi.fn() }}
      />,
    )
    const tabs = screen.getByRole('tablist', { name: '商店分类' })
    expect(within(tabs).getAllByRole('tab').map((tab) => tab.textContent))
      .toEqual(['内置应用', '连接器', 'Skills', 'MCP', 'Runtime'])
    expect(screen.getByRole('tabpanel', { name: '内置应用' })).toContainElement(card('魔法笔记'))
    expect(screen.queryByRole('region', { name: '平台应用' })).not.toBeInTheDocument()
    expect(getSnapshot).not.toHaveBeenCalled()

    fireEvent.click(within(tabs).getByRole('tab', { name: '连接器' }))
    expect(screen.getByRole('searchbox', { name: '搜索连接器' })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: '平台应用' })).toBeInTheDocument()
    const local = screen.getByRole('region', { name: '本机应用' })
    expect(await within(local).findByRole('switch', { name: '启用 Obsidian 内置 MCP' })).toBeInTheDocument()
    expect(screen.queryByText('魔法笔记', { selector: 'strong' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '飞书' } })
    expect(screen.queryByRole('region', { name: '本机应用' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } })

    fireEvent.click(within(tabs).getByRole('tab', { name: 'Skills' }))
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    expect(await screen.findByText('文档写作')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toHaveClass('application-center--capabilities')

    fireEvent.click(within(tabs).getByRole('tab', { name: 'MCP' }))
    expect(await screen.findByRole('tablist', { name: 'MCP 设置分类' })).toBeInTheDocument()
    expect(within(screen.getByRole('tabpanel', { name: 'MCP' })).queryByText('Obsidian')).not.toBeInTheDocument()
    // Revisiting a capability tab keeps it mounted instead of reloading.
    expect(screen.getByText('文档写作')).not.toBeVisible()
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Skills' }))
    expect(screen.getByText('文档写作')).toBeVisible()
  })

  it('installs Pi from the archive shipped with GoodBuddy and shows its installed state', async () => {
    const item: MarketplaceRuntimeItem = {
      runtimeId: 'pi', state: 'not-installed', version: '1.7.0', installedVersion: null, installedBytes: null,
      source: null, bundledVersion: '1.7.0', selectable: false, inUse: false, error: null, progress: null,
    }
    let inventory: { runtimes: MarketplaceRuntimeItem[] } = { runtimes: [item] }
    const install = vi.fn(async () => {
      inventory = { runtimes: [{ ...item, state: 'installed', installedVersion: '1.7.0', installedBytes: 17_000_000, source: 'bundled', selectable: true }] }
    })
    const onNotify = vi.fn()
    Object.defineProperty(window, 'goodbuddy', {
      configurable: true,
      value: {
        capabilities: { getSnapshot: vi.fn(() => new Promise(() => undefined)) },
        channels: {
          getSnapshot: vi.fn(() => new Promise(() => undefined)),
          onStatusChanged: vi.fn(() => () => undefined),
          getWeixinBinding: vi.fn(async () => ({ status: 'stopped' })),
          onWeixinBindingChanged: vi.fn(() => () => undefined),
        },
        settings: { getRuntime: vi.fn(() => new Promise(() => undefined)), detectAgentRuntimes: vi.fn(() => new Promise(() => undefined)) },
        marketplaceRuntimes: {
          getInventory: vi.fn(async () => inventory),
          install,
          importPackage: vi.fn(),
          exportPackage: vi.fn(),
          uninstall: vi.fn(),
          onChanged: vi.fn(() => () => undefined),
        },
      },
    })
    render(
      <ApplicationCenter
        {...props()}
        platform={{ projects: [], onOpenChannel: vi.fn(), onUpdateProject: vi.fn(), onNotify }}
        capabilities={{ magicNotesEnabled: true, onOpenImageModelSettings: vi.fn() }}
        initialTab="runtimes"
      />,
    )
    const panel = screen.getByRole('tabpanel', { name: 'Runtime' })
    expect(await within(panel).findByText('未安装')).toBeInTheDocument()
    expect(within(panel).getByText(/不提供待办清单、子代理和结构化提问/u)).toBeInTheDocument()
    expect(within(panel).getByRole('heading', { name: '可安装 Runtime' })).toBeInTheDocument()
    fireEvent.click(within(panel).getByRole('button', { name: '安装 Pi' }))
    await waitFor(() => expect(install).toHaveBeenCalledWith({ runtimeId: 'pi' }))
    expect(await within(panel).findByText('已安装')).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: '卸载 Pi' })).toBeEnabled()
    expect(onNotify).toHaveBeenCalledWith({ tone: 'success', message: 'Pi 已安装' })
  })

  it('shows the DeepSeek Harness shipped with GoodBuddy as installed with uninstall, import and export', async () => {
    const item: MarketplaceRuntimeItem = {
      runtimeId: 'dsh', state: 'installed', version: '0.3.0-rc.2', installedVersion: '0.3.0-rc.2', installedBytes: 517_000_000,
      source: 'bundled', bundledVersion: '0.3.0-rc.2', selectable: true, inUse: false, error: null, progress: null,
    }
    Object.defineProperty(window, 'goodbuddy', {
      configurable: true,
      value: {
        capabilities: { getSnapshot: vi.fn(() => new Promise(() => undefined)) },
        channels: {
          getSnapshot: vi.fn(() => new Promise(() => undefined)),
          onStatusChanged: vi.fn(() => () => undefined),
          getWeixinBinding: vi.fn(async () => ({ status: 'stopped' })),
          onWeixinBindingChanged: vi.fn(() => () => undefined),
        },
        settings: { getRuntime: vi.fn(() => new Promise(() => undefined)), detectAgentRuntimes: vi.fn(() => new Promise(() => undefined)) },
        marketplaceRuntimes: {
          getInventory: vi.fn(async () => ({ runtimes: [item] })),
          install: vi.fn(),
          importPackage: vi.fn(),
          exportPackage: vi.fn(),
          uninstall: vi.fn(),
          onChanged: vi.fn(() => () => undefined),
        },
      },
    })
    render(
      <ApplicationCenter
        {...props()}
        platform={{ projects: [], onOpenChannel: vi.fn(), onUpdateProject: vi.fn(), onNotify: vi.fn() }}
        capabilities={{ magicNotesEnabled: true, onOpenImageModelSettings: vi.fn() }}
        initialTab="runtimes"
      />,
    )
    const panel = screen.getByRole('tabpanel', { name: 'Runtime' })
    expect(await within(panel).findByText('已安装')).toBeInTheDocument()
    expect(within(panel).getByText(/0\.3\.0-rc\.2.*随 GoodBuddy 安装/u)).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: '导出离线包 DeepSeek Harness' })).toBeEnabled()
    expect(within(panel).getByRole('button', { name: '导入离线包 DeepSeek Harness' })).toBeEnabled()
    expect(within(panel).queryByRole('button', { name: '安装 DeepSeek Harness' })).toBeNull()
    expect(within(panel).getByRole('button', { name: '卸载 DeepSeek Harness' })).toBeEnabled()
  })

  it('offers only offline import for DeepSeek Harness when GoodBuddy does not ship it', async () => {
    const item: MarketplaceRuntimeItem = {
      runtimeId: 'dsh', state: 'not-installed', version: '', installedVersion: null, installedBytes: null,
      source: null, bundledVersion: null, selectable: true, inUse: false, error: null, progress: null,
    }
    Object.defineProperty(window, 'goodbuddy', {
      configurable: true,
      value: {
        capabilities: { getSnapshot: vi.fn(() => new Promise(() => undefined)) },
        channels: {
          getSnapshot: vi.fn(() => new Promise(() => undefined)),
          onStatusChanged: vi.fn(() => () => undefined),
          getWeixinBinding: vi.fn(async () => ({ status: 'stopped' })),
          onWeixinBindingChanged: vi.fn(() => () => undefined),
        },
        settings: { getRuntime: vi.fn(() => new Promise(() => undefined)), detectAgentRuntimes: vi.fn(() => new Promise(() => undefined)) },
        marketplaceRuntimes: {
          getInventory: vi.fn(async () => ({ runtimes: [item] })),
          install: vi.fn(),
          importPackage: vi.fn(),
          exportPackage: vi.fn(),
          uninstall: vi.fn(),
          onChanged: vi.fn(() => () => undefined),
        },
      },
    })
    render(
      <ApplicationCenter
        {...props()}
        platform={{ projects: [], onOpenChannel: vi.fn(), onUpdateProject: vi.fn(), onNotify: vi.fn() }}
        capabilities={{ magicNotesEnabled: true, onOpenImageModelSettings: vi.fn() }}
        initialTab="runtimes"
      />,
    )
    const panel = screen.getByRole('tabpanel', { name: 'Runtime' })
    expect(await within(panel).findByText('未安装')).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: '安装 DeepSeek Harness' })).toBeNull()
    expect(within(panel).getByRole('button', { name: '导入离线包 DeepSeek Harness' })).toBeEnabled()
    expect(within(panel).getByRole('button', { name: '导出离线包 DeepSeek Harness' })).toBeDisabled()
  })

  it('uninstalls the Pi bundled with GoodBuddy and offers to install it again', async () => {
    const item: MarketplaceRuntimeItem = {
      runtimeId: 'pi', state: 'installed', version: '1.7.0', installedVersion: '1.7.0', installedBytes: 17_000_000,
      source: 'bundled', bundledVersion: '1.7.0', selectable: true, inUse: false, error: null, progress: null,
    }
    let inventory: { runtimes: MarketplaceRuntimeItem[] } = { runtimes: [item] }
    const uninstall = vi.fn(async () => {
      inventory = { runtimes: [{ ...item, state: 'not-installed', installedVersion: null, installedBytes: null, source: null, selectable: false }] }
    })
    Object.defineProperty(window, 'goodbuddy', {
      configurable: true,
      value: {
        capabilities: { getSnapshot: vi.fn(() => new Promise(() => undefined)) },
        channels: {
          getSnapshot: vi.fn(() => new Promise(() => undefined)),
          onStatusChanged: vi.fn(() => () => undefined),
          getWeixinBinding: vi.fn(async () => ({ status: 'stopped' })),
          onWeixinBindingChanged: vi.fn(() => () => undefined),
        },
        settings: { getRuntime: vi.fn(() => new Promise(() => undefined)), detectAgentRuntimes: vi.fn(() => new Promise(() => undefined)) },
        marketplaceRuntimes: {
          getInventory: vi.fn(async () => inventory),
          install: vi.fn(),
          importPackage: vi.fn(),
          exportPackage: vi.fn(),
          uninstall,
          onChanged: vi.fn(() => () => undefined),
        },
      },
    })
    render(
      <ApplicationCenter
        {...props()}
        platform={{ projects: [], onOpenChannel: vi.fn(), onUpdateProject: vi.fn(), onNotify: vi.fn() }}
        capabilities={{ magicNotesEnabled: true, onOpenImageModelSettings: vi.fn() }}
        initialTab="runtimes"
      />,
    )
    const panel = screen.getByRole('tabpanel', { name: 'Runtime' })
    expect(await within(panel).findByText('已安装')).toBeInTheDocument()
    const card = within(panel).getByRole('button', { name: '卸载 Pi' }).closest('[role="listitem"]') as HTMLElement
    expect(within(card).getByText(/随 GoodBuddy 安装/u)).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: '安装 Pi' })).toBeNull()
    fireEvent.click(within(panel).getByRole('button', { name: '卸载 Pi' }))
    const confirmDialog = screen.getByRole('alertdialog', { name: '卸载 Pi？' })
    expect(within(confirmDialog).getByRole('button', { name: '取消' })).toHaveFocus()
    fireEvent.keyDown(confirmDialog, { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(uninstall).not.toHaveBeenCalled()
    fireEvent.click(within(panel).getByRole('button', { name: '卸载 Pi' }))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '确认卸载' }))
    await waitFor(() => expect(uninstall).toHaveBeenCalledWith({ runtimeId: 'pi' }))
    expect(await within(panel).findByRole('button', { name: '安装 Pi' })).toBeEnabled()
    expect(within(panel).getByText('未安装')).toBeInTheDocument()
  })

  describe('with a ShareServer store', () => {
    const pi: MarketplaceRuntimeItem = {
      runtimeId: 'pi', state: 'installed', version: '1.7.0', installedVersion: '1.7.0', installedBytes: 17_000_000,
      source: 'bundled', bundledVersion: '1.7.0', selectable: true, inUse: false, error: null, progress: null,
    }
    const offer: RuntimeStoreOffer = {
      runtimeId: 'pi', status: 'available', version: '1.12.0', artifactId: 'a1', size: 4_319_232, minAppVersion: null,
    }
    const listing = (name: string, category: string): RuntimeStoreListing =>
      ({ id: name, name, description: `${name} 说明`, category, publisher: '运维', version: '1.0.0' })
    const catalog = (overrides: Partial<RuntimeStoreCatalog> = {}): RuntimeStoreCatalog =>
      ({ serverUrl: 'http://192.168.0.23:8088', scope: 'device', offers: [offer], listings: [], ...overrides })

    function open(options: {
      item?: MarketplaceRuntimeItem
      getStoreCatalog?: () => Promise<RuntimeStoreCatalog>
      sharing?: boolean
      tab?: 'builtin' | 'connectors' | 'skills' | 'mcp' | 'runtimes'
    } = {}) {
      let inventory: MarketplaceRuntimeInventory = { runtimes: [options.item ?? pi] }
      let changed: (inventory: MarketplaceRuntimeInventory) => void = () => undefined
      const bridge = {
        getInventory: vi.fn(async () => inventory),
        install: vi.fn(), importPackage: vi.fn(), exportPackage: vi.fn(), uninstall: vi.fn(),
        restoreBundled: vi.fn(async () => undefined),
        getStoreCatalog: vi.fn(options.getStoreCatalog ?? (async () => catalog())),
        installFromStore: vi.fn(async () => true),
        cancelDownload: vi.fn(async () => undefined),
        onChanged: vi.fn((listener: typeof changed) => { changed = listener; return () => undefined }),
      }
      Object.defineProperty(window, 'goodbuddy', {
        configurable: true,
        value: {
          capabilities: { getSnapshot: vi.fn(() => new Promise(() => undefined)) },
          channels: {
            getSnapshot: vi.fn(() => new Promise(() => undefined)),
            onStatusChanged: vi.fn(() => () => undefined),
            getWeixinBinding: vi.fn(async () => ({ status: 'stopped' })),
            onWeixinBindingChanged: vi.fn(() => () => undefined),
          },
          settings: { getRuntime: vi.fn(() => new Promise(() => undefined)), detectAgentRuntimes: vi.fn(() => new Promise(() => undefined)) },
          marketplaceRuntimes: bridge,
        },
      })
      const handlers = props()
      const onNotify = vi.fn()
      render(
        <ApplicationCenter
          {...handlers}
          settings={{ ...settings, deviceSharingEnabled: options.sharing ?? true }}
          platform={{ projects: [], onOpenChannel: vi.fn(), onUpdateProject: vi.fn(), onNotify }}
          capabilities={{ magicNotesEnabled: true, onOpenImageModelSettings: vi.fn() }}
          initialTab={options.tab ?? 'runtimes'}
        />,
      )
      const update = (item: MarketplaceRuntimeItem): void => {
        inventory = { runtimes: [item] }
        act(() => changed(inventory))
      }
      return { bridge, handlers, onNotify, update }
    }

    it('does not contact ShareServer while device sharing is off and leads to its settings', async () => {
      const { bridge } = open({ sharing: false })
      expect(await screen.findByText('已安装')).toBeInTheDocument()
      expect(bridge.getStoreCatalog).not.toHaveBeenCalled()
      expect(screen.queryByRole('button', { name: /更新 Pi/u })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: '设置设备共享' }))
      expect(screen.getByRole('dialog', { name: '设备共享（技术预览）' })).toBeInTheDocument()
    })

    it('updates Pi from the store, shows the download, and restores the shipped version', async () => {
      const { bridge, onNotify, update } = open()
      expect(await screen.findByText('商店内容来自 http://192.168.0.23:8088')).toBeInTheDocument()
      let finish!: (installed: boolean) => void
      bridge.installFromStore.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
      fireEvent.click(await screen.findByRole('button', { name: '更新 Pi 到 1.12.0' }))
      expect(bridge.installFromStore).toHaveBeenCalledWith({ runtimeId: 'pi', artifactId: 'a1' })
      expect(screen.queryByRole('button', { name: '更新 Pi 到 1.12.0' })).toBeNull()

      update({ ...pi, state: 'installing', progress: { phase: 'downloading', completedBytes: 1_000_000, totalBytes: 4_319_232 } })
      expect(screen.getByRole('progressbar', { name: '正在下载' })).toHaveAttribute('value', '1000000')
      // The installed version stays in its group while the new one is downloaded.
      expect(screen.getByRole('heading', { name: '已安装 Runtime' })).toBeInTheDocument()
      update({ ...pi, state: 'installing', progress: { phase: 'installing', completedBytes: 0, totalBytes: 0 } })
      expect(screen.queryByRole('progressbar')).toBeNull()
      expect(screen.queryByRole('button', { name: '取消下载 Pi' })).toBeNull()

      update({ ...pi, version: '1.12.0', installedVersion: '1.12.0', source: 'user' })
      await act(async () => finish(true))
      expect(onNotify).toHaveBeenCalledWith({ tone: 'success', message: 'Pi 已安装' })
      expect(screen.queryByRole('button', { name: /更新 Pi/u })).toBeNull()
      expect(screen.getByText('内置版本 1.7.0')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: '恢复 Pi 内置版本' }))
      await waitFor(() => expect(onNotify).toHaveBeenCalledWith({ tone: 'success', message: 'Pi 已恢复为内置版本' }))
      expect(bridge.restoreBundled).toHaveBeenCalledWith({ runtimeId: 'pi' })
    })

    it('cancels a download without announcing an installation', async () => {
      const { bridge, onNotify, update } = open()
      let finish!: (installed: boolean) => void
      bridge.installFromStore.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
      fireEvent.click(await screen.findByRole('button', { name: '更新 Pi 到 1.12.0' }))
      update({ ...pi, state: 'installing', progress: { phase: 'downloading', completedBytes: 0, totalBytes: 0 } })
      fireEvent.click(screen.getByRole('button', { name: '取消下载 Pi' }))
      expect(bridge.cancelDownload).toHaveBeenCalledWith({ runtimeId: 'pi' })
      update(pi)
      await act(async () => finish(false))
      expect(await screen.findByRole('button', { name: '更新 Pi 到 1.12.0' })).toBeEnabled()
      expect(onNotify).not.toHaveBeenCalled()
    })

    it('offers the store version beside the shipped one while Pi is not installed', async () => {
      const { bridge } = open({ item: { ...pi, state: 'not-installed', installedVersion: null, installedBytes: null, source: null, selectable: false } })
      fireEvent.click(await screen.findByRole('button', { name: '从商店安装 Pi 1.12.0' }))
      await waitFor(() => expect(bridge.installFromStore).toHaveBeenCalledWith({ runtimeId: 'pi', artifactId: 'a1' }))
      expect(await screen.findByRole('button', { name: '安装 Pi' })).toBeEnabled()
    })

    it.each([
      [{ status: 'requires-app-update', minAppVersion: '0.20.0' }, '商店版本 1.12.0 需要 GoodBuddy 0.20.0 或更高版本'],
      [{ status: 'unsupported-platform' }, '商店版本 1.12.0 不支持本机'],
    ] as const)('explains a version that cannot be installed: %o', async (overrides, text) => {
      open({ getStoreCatalog: async () => catalog({ offers: [{ ...offer, artifactId: null, size: null, ...overrides }] }) })
      expect(await screen.findByText(text)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /更新 Pi/u })).toBeNull()
    })

    it('says when the shipped version replaced a damaged one', async () => {
      open({ item: { ...pi, damagedVersion: '1.12.0' } })
      expect(await screen.findByText('已安装的 1.12.0 文件已损坏，当前使用内置版本 1.7.0。')).toHaveAttribute('role', 'alert')
      expect(await screen.findByRole('button', { name: '更新 Pi 到 1.12.0' })).toBeEnabled()
    })

    it('keeps local Runtimes usable when the store cannot be read and reads it again on request', async () => {
      const { bridge, handlers } = open({ getStoreCatalog: async () => { throw new Error('fetch failed') } })
      expect(await screen.findByText(/^无法读取 ShareServer 商店：/u)).toBeInTheDocument()
      expect(await screen.findByRole('button', { name: '卸载 Pi' })).toBeEnabled()
      fireEvent.click(screen.getByRole('button', { name: '检查连接' }))
      expect(handlers.onOpen).toHaveBeenCalledWith('device-sharing')
      bridge.getStoreCatalog.mockResolvedValueOnce(catalog({ scope: 'public' }))
      fireEvent.click(screen.getByRole('button', { name: '刷新' }))
      expect(await screen.findByText(/仅显示公开内容/u)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '更新 Pi 到 1.12.0' })).toBeEnabled()
      expect(bridge.getStoreCatalog).toHaveBeenCalledTimes(2)
    })

    it('lists other store entries under their tab and includes them in search', async () => {
      const { bridge } = open({
        tab: 'builtin',
        getStoreCatalog: async () => catalog({ listings: [
          listing('Codex', 'runtime'), listing('写作技能', 'skill'), listing('工单 MCP', 'mcp'),
          listing('网盘插件', 'plugin'), listing('报表应用', 'application'), listing('自定义条目', '内部工具'),
        ] }),
      })
      const listed = (): (string | null | undefined)[] => {
        const region = screen.queryByRole('region', { name: '来自 ShareServer（仅供查看）' })
        return region ? within(region).getAllByRole('article').map((entry) => entry.querySelector('strong')?.textContent) : []
      }
      await waitFor(() => expect(listed()).toEqual(['报表应用', '自定义条目']))
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: '报表' } })
      expect(listed()).toEqual(['报表应用'])
      expect(screen.queryByText('未找到相关应用')).toBeNull()
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } })
      for (const [tab, names] of [['连接器', ['网盘插件']], ['Skills', ['写作技能']], ['MCP', ['工单 MCP']], ['Runtime', ['Codex']]] as const) {
        fireEvent.click(screen.getByRole('tab', { name: tab }))
        await waitFor(() => expect(listed()).toEqual(names))
      }
      expect(bridge.getStoreCatalog).toHaveBeenCalledOnce()
    })
  })

  it('opens on the connectors tab for a requested channel and on a requested tab', () => {
    Object.defineProperty(window, 'goodbuddy', {
      configurable: true,
      value: {
        capabilities: { getSnapshot: vi.fn(() => new Promise(() => undefined)) },
        channels: {
          getSnapshot: vi.fn(() => new Promise(() => undefined)),
          onStatusChanged: vi.fn(() => () => undefined),
          getWeixinBinding: vi.fn(async () => ({ status: 'stopped' })),
          onWeixinBindingChanged: vi.fn(() => () => undefined),
        },
        settings: { getRuntime: vi.fn(() => new Promise(() => undefined)), detectAgentRuntimes: vi.fn(() => new Promise(() => undefined)) },
      },
    })
    const platform = { projects: [], onOpenChannel: vi.fn(), onUpdateProject: vi.fn() }
    const capabilities = { magicNotesEnabled: false, onOpenImageModelSettings: vi.fn() }
    const { unmount } = render(<ApplicationCenter {...props()} platform={{ ...platform, initialChannel: 'feishu' }} capabilities={capabilities} />)
    fireEvent.click(screen.getByRole('button', { name: '返回商店' }))
    expect(screen.getByRole('tab', { name: '连接器' })).toHaveAttribute('aria-selected', 'true')
    unmount()
    render(<ApplicationCenter {...props()} platform={platform} capabilities={capabilities} initialTab="mcp" />)
    expect(screen.getByRole('tab', { name: 'MCP' })).toHaveAttribute('aria-selected', 'true')
  })

  it('opens Obsidian settings from a compact connector card and reflects saved enablement on return', async () => {
    let enabled = false
    const snapshot = () => ({
      skills: [], mcpServers: [], computerCapabilities: [],
      builtinMcpServers: [{ id: 'obsidian', enabled, assignments: ['model'] }],
      obsidian: { vaultPath: '' },
    })
    const setBuiltinMcpServerEnabled = vi.fn(async (_id: string, value: boolean) => {
      enabled = value
      return snapshot()
    })
    Object.defineProperty(window, 'goodbuddy', {
      configurable: true,
      value: { capabilities: { getSnapshot: vi.fn(async () => snapshot()), setBuiltinMcpServerEnabled } },
    })
    render(<ApplicationCenter {...props()} initialTab="connectors"
      capabilities={{ magicNotesEnabled: true, onOpenImageModelSettings: vi.fn() }} />)
    const toggle = await screen.findByRole('switch', { name: '启用 Obsidian 内置 MCP' })
    await waitFor(() => expect(toggle).toBeEnabled())
    expect(toggle.closest('article')).toHaveClass('application-card')
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toBeChecked())
    expect(setBuiltinMcpServerEnabled).toHaveBeenCalledWith('obsidian', true)
    fireEvent.click(screen.getByRole('button', { name: 'Obsidian 应用设置' }))
    expect(screen.getByRole('dialog', { name: 'Obsidian' })).toBeInTheDocument()
    expect(await screen.findByRole('combobox')).toBeInTheDocument()
    const detailToggle = screen.getByRole('switch', { name: '启用 Obsidian 内置 MCP' })
    await waitFor(() => expect(detailToggle).toBeChecked())
    fireEvent.click(detailToggle)
    await waitFor(() => expect(detailToggle).not.toBeChecked())
    fireEvent.click(screen.getByRole('button', { name: '返回商店' }))
    expect(screen.getByRole('tab', { name: '连接器' })).toHaveAttribute('aria-selected', 'true')
    await waitFor(() => {
      const returned = screen.getByRole('switch', { name: '启用 Obsidian 内置 MCP' })
      expect(returned).toBeEnabled()
      expect(returned).not.toBeChecked()
    })
  })

  it('offers the voice assistant only its switch and settings, and leads from there to the MCP tab', async () => {
    const voice = { provider: 'minicpm-o-4.5', providers: { 'minicpm-o-4.5': { gatewayUrl: '', voice: '' } }, speakReplies: true, bargeIn: true, earlyTranscription: true }
    Object.defineProperty(window, 'goodbuddy', {
      configurable: true,
      value: {
        realtimeVoice: { getSettings: vi.fn(async () => voice) },
        voiceAssistant: { getProject: vi.fn(async () => undefined) },
        settings: { getRuntime: vi.fn(async () => ({ provider: 'model', modelProfiles: [] })) },
        capabilities: {
          getSnapshot: vi.fn(async () => ({ skills: [], mcpServers: [], computerCapabilities: [], builtinMcpServers: [], obsidian: { vaultPath: '' } })),
        },
      },
    })
    const handlers = props()
    render(<ApplicationCenter {...handlers} capabilities={{ magicNotesEnabled: true, onOpenImageModelSettings: vi.fn() }} />)
    const assistant = card('语音助手')
    expect(within(assistant).getAllByRole('switch')).toHaveLength(1)
    fireEvent.click(within(assistant).getByRole('switch', { name: '启用语音助手' }))
    expect(handlers.onUpdate).toHaveBeenCalledWith({ voiceAssistantEnabled: false })
    expect(within(assistant).getAllByRole('button')).toHaveLength(1)
    fireEvent.click(within(assistant).getByRole('button', { name: '语音助手 应用设置' }))
    expect(screen.getByRole('dialog', { name: '语音助手' })).toBeInTheDocument()

    fireEvent.click(await screen.findByRole('tab', { name: 'MCP' }))
    fireEvent.click(await screen.findByRole('button', { name: '管理' }))
    expect(screen.getByRole('dialog', { name: '商店' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'MCP' })).toHaveAttribute('aria-selected', 'true')
    // This tab has no search field; the focus must stay inside the dialog for Escape.
    expect(screen.getByRole('button', { name: '关闭商店' })).toHaveFocus()
  })

  it('says that the voice assistant still needs an address when it is turned on without one', async () => {
    const voice = { provider: 'minicpm-o-4.5', providers: { 'minicpm-o-4.5': { gatewayUrl: '', voice: '' } }, speakReplies: true, bargeIn: true, earlyTranscription: true }
    Object.defineProperty(window, 'goodbuddy', {
      configurable: true,
      value: { realtimeVoice: { getSettings: vi.fn(async () => structuredClone(voice)) }, voiceAssistant: {} },
    })
    await loadVoiceSettings()
    const onNotify = vi.fn()
    const handlers = { ...props(), onNotify, settings: { ...settings, voiceAssistantEnabled: false } }
    render(<ApplicationCenter {...handlers} />)
    const toggle = within(card('语音助手')).getByRole('switch', { name: '启用语音助手' })
    handlers.onUpdate.mockResolvedValueOnce(false)
    fireEvent.click(toggle)
    await act(async () => {})
    expect(onNotify).not.toHaveBeenCalled()

    fireEvent.click(toggle)
    await waitFor(() => expect(onNotify).toHaveBeenCalledExactlyOnceWith({
      tone: 'info',
      message: '语音助手已启用。在它的应用设置中填写语音服务地址后，窗口右上角才会出现图标',
    }))

    // With an address the icon itself appears, and its button tells where it is.
    voice.providers['minicpm-o-4.5'].gatewayUrl = 'ws://10.0.0.2:8765'
    await act(() => loadVoiceSettings())
    fireEvent.click(toggle)
    await act(async () => {})
    expect(onNotify).toHaveBeenCalledOnce()
  })

  it('keeps disabled page drafts mounted without a generic settings shortcut', () => {
    const page = (enabled: boolean) => (
      <ApplicationAvailability enabled={enabled}>
        <input aria-label="draft" defaultValue="original" />
      </ApplicationAvailability>
    )
    const { rerender } = render(page(true))
    expect(screen.queryByRole('button', { name: '应用设置' })).not.toBeInTheDocument()
    const draft = screen.getByRole('textbox', { name: 'draft' })
    fireEvent.change(draft, { target: { value: 'keep this draft' } })
    rerender(page(false))
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(draft).toBeInTheDocument()
    expect(screen.getByText('应用已关闭')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '应用设置' })).not.toBeInTheDocument()
    rerender(page(true))
    expect(screen.getByRole('textbox')).toHaveValue('keep this draft')
  })
})
