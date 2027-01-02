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
  McpStoreOffer,
  RuntimeStoreOffer,
  SkillStoreOffer,
  StoreCatalog,
} from '../../shared/marketplace-runtime-contracts'
import type { CapabilitySnapshot, McpServerSummary, SkillSummary } from '../../shared/capability-contracts'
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
  // Most tests below exercise the Installed view, which opens first without device sharing.
  deviceSharingEnabled: false,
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
      .toEqual(['魔法笔记', '知识库', '监督者', '主机管理', '本机推理监控', '设备共享'])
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
    const sharing = card('设备共享')
    expect(within(sharing).getByRole('switch', { name: '设备共享常驻左侧菜单' })).not.toBeChecked()
    expect(within(sharing).getByRole('button', { name: '打开设备共享' })).toBeDisabled()
    fireEvent.click(within(sharing).getByRole('switch', { name: '启用设备共享' }))
    expect(handlers.onUpdate).toHaveBeenLastCalledWith({ deviceSharingEnabled: true })
    rerender(<ApplicationCenter {...handlers} settings={{ ...settings, deviceSharingEnabled: true }} />)
    fireEvent.click(within(card('设备共享')).getByRole('button', { name: '打开设备共享' }))
    expect(handlers.onOpen).toHaveBeenCalledWith('device-sharing')
    fireEvent.click(within(card('设备共享')).getByRole('button', { name: '设备共享 应用设置' }))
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

  describe('Store and Installed views', () => {
    const pi: MarketplaceRuntimeItem = {
      runtimeId: 'pi', state: 'installed', version: '1.7.0', installedVersion: '1.7.0', installedBytes: 17_000_000,
      source: 'bundled', bundledVersion: '1.7.0', selectable: true, error: null, progress: null,
    }
    const notInstalled = { state: 'not-installed', installedVersion: null, installedBytes: null, source: null, selectable: false } as const
    const dsh: MarketplaceRuntimeItem = {
      ...pi, runtimeId: 'dsh', version: '0.3.0-rc.2', installedVersion: '0.3.0-rc.2', bundledVersion: '0.3.0-rc.2',
    }
    const offer: RuntimeStoreOffer = {
      runtimeId: 'pi', status: 'available', version: '1.12.0', artifactId: 'a1', size: 4_319_232, minAppVersion: null,
    }
    const catalog = (overrides: Partial<StoreCatalog> = {}): StoreCatalog =>
      ({ serverUrl: 'http://192.168.0.23:8088', scope: 'device', offers: [offer], skills: [], mcpServers: [], ...overrides })

    function open(options: {
      items?: MarketplaceRuntimeItem[]
      getStoreCatalog?: () => Promise<StoreCatalog>
      skills?: SkillSummary[]
      mcpServers?: McpServerSummary[]
      sharing?: boolean
      tab?: 'builtin' | 'connectors' | 'skills' | 'mcp' | 'runtimes'
    } = {}) {
      let inventory: MarketplaceRuntimeInventory = { runtimes: options.items ?? [pi] }
      let changed: (inventory: MarketplaceRuntimeInventory) => void = () => undefined
      const bridge = {
        getInventory: vi.fn(async () => inventory),
        install: vi.fn(async () => undefined),
        importPackage: vi.fn(async () => true),
        exportPackage: vi.fn(async () => true),
        uninstall: vi.fn(async () => undefined),
        restoreBundled: vi.fn(async () => undefined),
        getStoreCatalog: vi.fn(options.getStoreCatalog ?? (async () => catalog())),
        installFromStore: vi.fn(async () => true),
        cancelDownload: vi.fn(async () => undefined),
        onChanged: vi.fn((listener: typeof changed) => { changed = listener; return () => undefined }),
      }
      const capabilities = {
        getSnapshot: vi.fn(() => options.skills || options.mcpServers
          ? Promise.resolve({ skills: options.skills ?? [], mcpServers: options.mcpServers ?? [] } as unknown as CapabilitySnapshot)
          : new Promise<CapabilitySnapshot>(() => undefined)),
        installStoreSkill: vi.fn<(input: { skillId: string; version: string }) => Promise<CapabilitySnapshot>>(),
        importSkill: vi.fn(async () => ({ skills: [], mcpServers: [] } as unknown as CapabilitySnapshot)),
        installStoreMcp: vi.fn<(input: { url: string }) => Promise<CapabilitySnapshot>>(),
      }
      Object.defineProperty(window, 'goodbuddy', {
        configurable: true,
        value: {
          capabilities,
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
          initialTab={options.tab}
        />,
      )
      const set = (...items: MarketplaceRuntimeItem[]): void => { inventory = { runtimes: items } }
      const update = (...items: MarketplaceRuntimeItem[]): void => {
        set(...items)
        act(() => changed(inventory))
      }
      return { bridge, capabilities, handlers, onNotify, set, update }
    }
    const areaTab = (name: RegExp): HTMLElement =>
      within(screen.getByRole('tablist', { name: '商店视图' })).getByRole('tab', { name })
    const showStore = (): HTMLElement => {
      fireEvent.click(areaTab(/^商店$/u))
      return screen.getByRole('tabpanel', { name: '商店' })
    }
    const runtimeCard = async (panel: HTMLElement, name: string): Promise<HTMLElement> =>
      (await within(panel).findByText(name, { selector: 'strong' })).closest('article')!
    const more = (card: HTMLElement, name: string): HTMLElement => {
      fireEvent.click(within(card).getByRole('button', { name: `${name} 更多操作` }))
      return screen.getByRole('menu', { name: `${name} 更多操作` })
    }
    const entries = (menu: HTMLElement): (string | null)[] =>
      within(menu).getAllByRole('menuitem').map((entry) => entry.textContent)

    it('opens on Installed by default, while the Store remains available for connected and offline setups', async () => {
      const first = open()
      const local = areaTab(/^本地/u)
      expect(local).toHaveAttribute('aria-selected', 'true')
      const controls = [local, areaTab(/^商店$/u), screen.getByRole('button', { name: '导入' }), screen.getByRole('button', { name: '设置' })]
      for (const [index, control] of controls.slice(1).entries()) {
        expect(controls[index]!.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      }
      expect(screen.getByRole('tablist', { name: '商店分类' })).toBeInTheDocument()
      expect(first.bridge.getStoreCatalog).toHaveBeenCalledOnce()
      cleanup()
      open({ sharing: false })
      expect(areaTab(/^本地/u)).toHaveAttribute('aria-selected', 'true')
      expect(screen.getByRole('tablist', { name: '商店分类' })).toBeInTheDocument()
      cleanup()
      open({ tab: 'mcp' })
      expect(areaTab(/^本地/u)).toHaveAttribute('aria-selected', 'true')
      expect(screen.getByRole('tab', { name: 'MCP' })).toHaveAttribute('aria-selected', 'true')
    })

    it('opens the global import and store settings actions from the local library', async () => {
      const { bridge, capabilities } = open()
      fireEvent.click(screen.getByRole('button', { name: '导入' }))
      expect(screen.getByRole('menu')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('menuitem', { name: '导入 Skill ZIP' }))
      expect(capabilities.importSkill).toHaveBeenCalledWith('zip')
      fireEvent.click(screen.getByRole('button', { name: '设置' }))
      expect(screen.getByRole('dialog', { name: '设备共享' })).toBeInTheDocument()
      expect(bridge.getStoreCatalog).toHaveBeenCalledOnce()
    })
    it('offers shipped Runtimes without a ShareServer and leads to its settings', async () => {
      const { bridge, onNotify, set } = open({ sharing: false, items: [{ ...pi, ...notInstalled }] })
      const panel = showStore()
      const card = await runtimeCard(panel, 'Pi')
      expect(card).toHaveTextContent('内置')
      expect(card).toHaveTextContent('未安装')
      expect(card).toHaveTextContent('版本 1.7.0 · 仅本地项目')
      expect(within(card).getByText(/不提供待办清单、子代理和结构化提问/u)).toBeInTheDocument()
      set(pi)
      fireEvent.click(within(card).getByRole('button', { name: '安装 Pi' }))
      await waitFor(() => expect(onNotify).toHaveBeenCalledWith({ tone: 'success', message: 'Pi 已安装' }))
      expect(bridge.install).toHaveBeenCalledWith({ runtimeId: 'pi' })
      expect(await within(card).findByRole('button', { name: 'Pi 应用设置' })).toBeEnabled()
      expect(card).toHaveTextContent('已安装')
      expect(bridge.getStoreCatalog).not.toHaveBeenCalled()
      fireEvent.click(within(panel).getByRole('button', { name: '设置设备共享' }))
      expect(screen.getByRole('dialog', { name: '设备共享' })).toBeInTheDocument()
    })

    it('updates Pi, shows the download, and restores the shipped version', async () => {
      const { bridge, onNotify, set, update } = open({ items: [dsh, pi] })
      const order = () => within(panel).getAllByRole('article').map((entry) => entry.querySelector('strong')?.textContent)
      const panel = showStore()
      const card = await runtimeCard(panel, 'Pi')
      expect(await within(card).findByRole('button', { name: 'Pi 更新到 1.12.0' })).toHaveTextContent('更新到 1.12.0')
      // Updates come first, in both views, and are counted on the Local tab.
      expect(order()).toEqual(['Pi', 'DeepSeek Harness'])
      expect(areaTab(/^本地/u)).toHaveAccessibleName(/1 个更新$/u)

      let finish!: (installed: boolean) => void
      bridge.installFromStore.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
      fireEvent.click(within(card).getByRole('button', { name: 'Pi 更新到 1.12.0' }))
      expect(bridge.installFromStore).toHaveBeenCalledWith({ runtimeId: 'pi', artifactId: 'a1' })
      expect(within(card).getByRole('button', { name: 'Pi 更新到 1.12.0' })).toBeDisabled()

      update(dsh, { ...pi, state: 'installing', progress: { phase: 'downloading', completedBytes: 1_000_000, totalBytes: 4_319_232 } })
      expect(within(card).getByRole('progressbar', { name: '正在下载' })).toHaveAttribute('value', '1000000')
      update(dsh, { ...pi, state: 'installing', progress: { phase: 'installing', completedBytes: 0, totalBytes: 0 } })
      expect(within(card).queryByRole('progressbar')).toBeNull()
      expect(within(card).queryByRole('button', { name: '取消下载 Pi' })).toBeNull()

      const updated: MarketplaceRuntimeItem = { ...pi, version: '1.12.0', installedVersion: '1.12.0', source: 'store' }
      update(dsh, updated)
      await act(async () => finish(true))
      expect(onNotify).toHaveBeenCalledWith({ tone: 'success', message: 'Pi 1.12.0 已安装' })
      // The card stays where it was clicked until the store is refreshed.
      expect(order()).toEqual(['Pi', 'DeepSeek Harness'])
      const current = await runtimeCard(panel, 'Pi')
      expect(within(current).queryByRole('button', { name: /更新到/u })).toBeNull()
      // Pi ships with GoodBuddy, so it stays built-in; the version says where it came from.
      expect(current).toHaveTextContent('内置')
      expect(current).toHaveTextContent('版本 1.12.0，来自 ShareServer · 内置版本 1.7.0 · 仅本地项目')
      expect(areaTab(/^本地/u)).toHaveAccessibleName('本地')

      const menu = more(current, 'Pi')
      expect(entries(menu)).toEqual(['恢复内置版本 1.7.0', '导入离线包', '导出离线包', '卸载'])
      set(dsh, pi)
      fireEvent.click(within(menu).getByRole('menuitem', { name: '恢复内置版本 1.7.0' }))
      await waitFor(() => expect(onNotify).toHaveBeenCalledWith({ tone: 'success', message: 'Pi 已恢复为内置版本' }))
      expect(bridge.restoreBundled).toHaveBeenCalledWith({ runtimeId: 'pi' })
    })

    it('cancels a download without announcing an installation', async () => {
      const { bridge, onNotify, update } = open()
      const card = await runtimeCard(showStore(), 'Pi')
      let finish!: (installed: boolean) => void
      bridge.installFromStore.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
      fireEvent.click(await within(card).findByRole('button', { name: 'Pi 更新到 1.12.0' }))
      update({ ...pi, state: 'installing', progress: { phase: 'downloading', completedBytes: 0, totalBytes: 0 } })
      fireEvent.click(within(card).getByRole('button', { name: '取消下载 Pi' }))
      expect(bridge.cancelDownload).toHaveBeenCalledWith({ runtimeId: 'pi' })
      update(pi)
      await act(async () => finish(false))
      expect(within(card).getByRole('button', { name: 'Pi 更新到 1.12.0' })).toBeEnabled()
      expect(onNotify).not.toHaveBeenCalled()
    })

    it('installs the newest usable version when Pi is not installed', async () => {
      const { bridge } = open({ items: [{ ...pi, ...notInstalled }] })
      const card = await runtimeCard(showStore(), 'Pi')
      expect(await within(card).findByText(/^版本 1\.12\.0，来自 ShareServer · 内置版本 1\.7\.0 · .+ · 仅本地项目$/u)).toBeInTheDocument()
      fireEvent.click(within(card).getByRole('button', { name: '安装 Pi' }))
      await waitFor(() => expect(bridge.installFromStore).toHaveBeenCalledWith({ runtimeId: 'pi', artifactId: 'a1' }))
      expect(bridge.install).not.toHaveBeenCalled()
      expect(areaTab(/^本地/u)).toHaveAccessibleName('本地')
    })

    it.each([
      [{ status: 'requires-app-update', minAppVersion: '0.20.0' }, '版本 1.12.0 需要 GoodBuddy 0.20.0 或更高版本'],
      [{ status: 'unsupported-platform' }, '版本 1.12.0 不支持本机'],
    ] as const)('explains a version that cannot be used: %o', async (overrides, text) => {
      const getStoreCatalog = async () => catalog({ offers: [{ ...offer, artifactId: null, size: null, ...overrides }] })
      open({ getStoreCatalog })
      const installed = await runtimeCard(showStore(), 'Pi')
      expect(await within(installed).findByText(text)).toBeInTheDocument()
      expect(within(installed).getByRole('button', { name: 'Pi 应用设置' })).toBeEnabled()
      cleanup()
      // Without a shipped package there is nothing else to install.
      open({ getStoreCatalog, items: [{ ...pi, ...notInstalled, version: '', bundledVersion: null }] })
      const missing = await runtimeCard(showStore(), 'Pi')
      const install = await within(missing).findByRole('button', { name: '安装 Pi' })
      expect(install).toBeDisabled()
      expect(install).toHaveAccessibleDescription(text)
      expect(missing).toHaveTextContent('ShareServer')
    })

    it('says when the shipped version replaced a damaged one', async () => {
      open({ items: [{ ...pi, damagedVersion: '1.12.0' }] })
      const card = await runtimeCard(showStore(), 'Pi')
      expect(within(card).getByRole('alert')).toHaveTextContent('已安装的 1.12.0 文件已损坏，当前使用内置版本 1.7.0。')
      expect(await within(card).findByRole('button', { name: 'Pi 更新到 1.12.0' })).toBeEnabled()
    })

    it('keeps local Runtimes usable when the store cannot be read and reads it again on request', async () => {
      const { bridge, handlers } = open({ getStoreCatalog: async () => { throw new Error('fetch failed') } })
      const panel = showStore()
      expect(await within(panel).findByText(/^无法读取 ShareServer 商店：/u)).toBeInTheDocument()
      expect(await within(panel).findByRole('button', { name: 'Pi 应用设置' })).toBeEnabled()
      fireEvent.click(within(panel).getByRole('button', { name: '检查连接' }))
      expect(handlers.onOpen).toHaveBeenCalledWith('device-sharing')
      bridge.getStoreCatalog.mockResolvedValueOnce(catalog({ scope: 'public' }))
      fireEvent.click(within(panel).getByRole('button', { name: '刷新' }))
      expect(await within(panel).findByText(/仅显示公开内容/u)).toBeInTheDocument()
      expect(within(panel).getByRole('button', { name: 'Pi 更新到 1.12.0' })).toBeEnabled()
      expect(bridge.getStoreCatalog).toHaveBeenCalledTimes(2)
    })

    it('leads to the connection when no ShareServer address was entered yet', async () => {
      const { handlers } = open({ getStoreCatalog: async () => catalog({ serverUrl: 'http://127.0.0.1:8787', scope: 'none', offers: [] }) })
      const panel = showStore()
      expect(await within(panel).findByText('连接 ShareServer 后，可在这里安装它提供的内容和更新。')).toBeInTheDocument()
      expect(within(panel).queryByRole('alert')).toBeNull()
      expect(await within(panel).findByRole('button', { name: 'Pi 应用设置' })).toBeEnabled()
      fireEvent.click(within(panel).getByRole('button', { name: '连接 ShareServer' }))
      expect(handlers.onOpen).toHaveBeenCalledWith('device-sharing')
    })

    it('uninstalls from the Installed view after confirmation and leaves reinstalling to the Store', async () => {
      const { bridge, set } = open({ sharing: false, tab: 'runtimes' })
      const panel = screen.getByRole('tabpanel', { name: 'Runtime' })
      const card = await runtimeCard(panel, 'Pi')
      fireEvent.click(within(more(card, 'Pi')).getByRole('menuitem', { name: '卸载' }))
      const dialog = screen.getByRole('alertdialog', { name: '卸载 Pi？' })
      expect(within(dialog).getByRole('button', { name: '取消' })).toHaveFocus()
      fireEvent.keyDown(dialog, { key: 'Escape' })
      expect(screen.queryByRole('alertdialog')).toBeNull()
      expect(screen.getByRole('dialog', { name: '商店' })).toBeInTheDocument()
      expect(within(card).getByRole('button', { name: 'Pi 更多操作' })).toHaveFocus()
      expect(bridge.uninstall).not.toHaveBeenCalled()
      fireEvent.click(within(more(card, 'Pi')).getByRole('menuitem', { name: '卸载' }))
      set({ ...pi, ...notInstalled })
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '确认卸载' }))
      await waitFor(() => expect(within(panel).queryByText('Pi', { selector: 'strong' })).toBeNull())
      expect(bridge.uninstall).toHaveBeenCalledWith({ runtimeId: 'pi' })
      expect(await within(showStore()).findByRole('button', { name: '安装 Pi' })).toBeEnabled()
    })

    it('reports why a Runtime in use cannot be uninstalled and keeps it installed', async () => {
      const { bridge, onNotify } = open({ sharing: false })
      const card = await runtimeCard(showStore(), 'Pi')
      bridge.uninstall.mockRejectedValueOnce(new Error('Pi 正在使用'))
      fireEvent.click(within(more(card, 'Pi')).getByRole('menuitem', { name: '卸载' }))
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '确认卸载' }))
      await waitFor(() => expect(onNotify).toHaveBeenCalledWith(
        expect.objectContaining({ tone: 'error', message: expect.stringContaining('Pi 正在使用') })
      ))
      await waitFor(() => expect(within(card).getByRole('button', { name: 'Pi 更多操作' })).toBeEnabled())
    })

    it('closes only the menu on Escape', async () => {
      const { handlers } = open({ sharing: false, items: [dsh] })
      const card = await runtimeCard(showStore(), 'DeepSeek Harness')
      const menu = more(card, 'DeepSeek Harness')
      expect(entries(menu)).toEqual(['导入离线包', '导出离线包', '卸载'])
      fireEvent.keyDown(within(menu).getAllByRole('menuitem')[0]!, { key: 'Escape' })
      expect(screen.queryByRole('menu')).toBeNull()
      expect(within(card).getByRole('button', { name: 'DeepSeek Harness 更多操作' })).toHaveFocus()
      expect(handlers.onClose).not.toHaveBeenCalled()
    })

    describe('Skills', () => {
      const skillOffer = (skillId: string, name: string, version = '1.0.0'): SkillStoreOffer =>
        ({ skillId, name, description: `${name}的说明`, publisher: '运维组', version, size: 2048, requires: [] })
      const installed = (id: string, name: string, overrides: Partial<SkillSummary> = {}): SkillSummary => ({
        id, name, description: name, tags: [], source: 'imported', digest: 'd', enabled: true, assignments: ['model'], ...overrides
      })
      const names = (panel: HTMLElement): (string | null | undefined)[] =>
        within(within(panel).getByRole('tabpanel', { name: /^Skills/u })).getAllByRole('article')
          .map((entry) => entry.querySelector('strong')?.textContent)

      it('installs and updates Skills and leads to their settings', async () => {
        const old = installed('weekly', '周报', { storeVersion: '1.0.0' })
        const skills = [skillOffer('own', '同名'), { ...skillOffer('minutes', '纪要'), requires: ['browser'] }, skillOffer('weekly', '周报', '1.1.0')]
        const { capabilities, onNotify } = open({
          getStoreCatalog: async () => catalog({ offers: [], skills }),
          skills: [old, installed('own', '我的 Skill')],
        })
        const panel = showStore()
        fireEvent.click(await within(panel).findByRole('tab', { name: 'Skills' }))
        const minutes = await runtimeCard(panel, '纪要')
        expect(names(panel)).toEqual(['周报', '纪要', '同名'])
        expect(minutes).toHaveTextContent('版本 1.0.0 · 运维组 · 2 KB')
        expect(minutes).toHaveTextContent('需要：browser')
        expect(areaTab(/^本地/u)).toHaveAccessibleName(/1 个更新$/u)

        const added = installed('minutes', '纪要', { storeVersion: '1.0.0' })
        capabilities.installStoreSkill.mockResolvedValueOnce({ skills: [old, installed('own', '我的 Skill'), added] } as unknown as CapabilitySnapshot)
        fireEvent.click(within(minutes).getByRole('button', { name: '安装 纪要' }))
        // One at a time.
        expect(within(panel).getByRole('button', { name: '周报 更新到 1.1.0' })).toBeDisabled()
        await waitFor(() => expect(onNotify).toHaveBeenCalledWith({ tone: 'success', message: '纪要 1.0.0 已安装并启用' }))
        expect(capabilities.installStoreSkill).toHaveBeenCalledWith({ skillId: 'minutes', version: '1.0.0' })
        expect(names(panel)).toEqual(['周报', '纪要', '同名'])

        capabilities.installStoreSkill.mockRejectedValueOnce(new Error('此 Skill 版本已从商店移除，请刷新后重试'))
        fireEvent.click(within(panel).getByRole('button', { name: '周报 更新到 1.1.0' }))
        await waitFor(() => expect(onNotify).toHaveBeenCalledWith({ tone: 'error', message: '周报 安装失败：此 Skill 版本已从商店移除，请刷新后重试' }))

        const conflict = within(panel).getByRole('button', { name: '同名 设置' })
        expect(conflict).toHaveAccessibleDescription('已有自行添加的同名 Skill“我的 Skill”，删除后才能安装此版本。')
        fireEvent.click(conflict)
        expect(areaTab(/^本地/u)).toHaveAttribute('aria-selected', 'true')
        await waitFor(() => expect(screen.getByRole('switch', { name: '启用 我的 Skill' })).toHaveFocus())
      })

      it('searches Runtimes and Skills together', async () => {
        open({ getStoreCatalog: async () => catalog({ scope: 'anonymous', skills: [skillOffer('minutes', '纪要'), skillOffer('weekly', '周报')] }), skills: [] })
        const panel = showStore()
        const skillsTab = await within(panel).findByRole('tab', { name: 'Skills' })
        expect(within(panel).queryByText('周报')).toBeNull()
        fireEvent.keyDown(within(panel).getByRole('tab', { name: 'Runtime' }), { key: 'ArrowRight' })
        expect(skillsTab).toHaveFocus()
        await runtimeCard(panel, '周报')
        expect(within(panel).getByText(/用成员账号注册此设备后可查看组织内的内容/u)).toBeInTheDocument()
        const search = within(panel).getByRole('searchbox', { name: '搜索商店' })
        fireEvent.change(search, { target: { value: '周报' } })
        expect(names(panel)).toEqual(['周报'])
        expect(within(panel).queryByRole('tabpanel', { name: /^Runtime/u })).toBeNull()
        search.focus()
        fireEvent.change(search, { target: { value: 'pi' } })
        expect(search).toHaveFocus()
        expect(within(panel).getByRole('tabpanel', { name: /^Runtime/u })).toBeInTheDocument()
        expect(within(panel).queryByRole('tabpanel', { name: /^Skills/u })).toBeNull()
        fireEvent.change(search, { target: { value: '没有' } })
        expect(within(panel).getByText('未找到相关内容')).toBeInTheDocument()
        fireEvent.click(within(panel).getByRole('button', { name: '清除搜索' }))
        expect(names(panel)).toEqual(['纪要', '周报'])
      })
    })

    describe('MCP', () => {
      const mcpOffer = (id: string, name: string): McpStoreOffer => ({
        url: `http://192.168.0.23:8088/api/v1/device-sharing/store/mcp/${id}`, name, description: `${name}的说明`, publisher: '运维组', toolCount: 3
      })
      const installed = ({ url, name }: McpStoreOffer): McpServerSummary => ({
        id: `id-${name}`, name, description: '', enabled: true, allowDynamicTools: false, assignments: ['model'], transport: 'http', url, secretConfigured: false
      })
      const names = (panel: HTMLElement): (string | null | undefined)[] =>
        within(within(panel).getByRole('tabpanel', { name: /^MCP/u })).getAllByRole('article')
          .map((entry) => entry.querySelector('strong')?.textContent)
      const wiki = mcpOffer('wiki', '百科')
      const search = mcpOffer('search', '检索')

      it('installs an MCP and leads to its settings', async () => {
        const { capabilities, onNotify } = open({ getStoreCatalog: async () => catalog({ mcpServers: [wiki, search] }), mcpServers: [installed(wiki)] })
        const panel = showStore()
        fireEvent.click(await within(panel).findByRole('tab', { name: 'MCP' }))
        const card = await runtimeCard(panel, '检索')
        expect(names(panel)).toEqual(['检索', '百科'])
        expect(card).toHaveTextContent('3 个工具 · 运维组')
        expect(card).toHaveTextContent('ShareServer')

        capabilities.installStoreMcp.mockRejectedValueOnce(new Error('此 MCP 已从商店移除，请刷新后重试'))
        fireEvent.click(within(card).getByRole('button', { name: '安装 检索' }))
        await waitFor(() => expect(onNotify).toHaveBeenCalledWith({ tone: 'error', message: '检索 安装失败：此 MCP 已从商店移除，请刷新后重试' }))

        capabilities.installStoreMcp.mockResolvedValueOnce({ skills: [], mcpServers: [installed(wiki), installed(search)] } as unknown as CapabilitySnapshot)
        fireEvent.click(within(card).getByRole('button', { name: '安装 检索' }))
        await waitFor(() => expect(onNotify).toHaveBeenCalledWith({ tone: 'success', message: '检索 已安装并启用' }))
        expect(capabilities.installStoreMcp).toHaveBeenLastCalledWith({ url: search.url })
        expect(names(panel)).toEqual(['检索', '百科'])
        expect(card).toHaveTextContent('已安装')

        fireEvent.click(within(card).getByRole('button', { name: '检索 设置' }))
        expect(areaTab(/^本地/u)).toHaveAttribute('aria-selected', 'true')
        await waitFor(() => expect(screen.getByRole('button', { name: '编辑 检索' })).toHaveFocus())
        // The Installed view shows the same state without reading it again.
        expect(capabilities.getSnapshot).toHaveBeenCalledOnce()
      })

      it('asks an unregistered device to register first and is part of the search', async () => {
        open({ getStoreCatalog: async () => catalog({ scope: 'public', mcpServers: [wiki, search] }), mcpServers: [installed(wiki)] })
        const panel = showStore()
        fireEvent.click(await within(panel).findByRole('tab', { name: 'MCP' }))
        const install = within(await runtimeCard(panel, '检索')).getByRole('button', { name: '安装 检索' })
        expect(install).toBeDisabled()
        expect(install).toHaveAccessibleDescription('在“设备共享”中注册此设备后，才能安装和使用 MCP。')
        expect(within(panel).getByRole('button', { name: '百科 设置' })).toBeEnabled()
        fireEvent.change(within(panel).getByRole('searchbox', { name: '搜索商店' }), { target: { value: '百科' } })
        expect(names(panel)).toEqual(['百科'])
        expect(within(panel).queryByRole('region', { name: 'Runtime' })).toBeNull()
      })
    })

    it('offers only offline import for a Runtime that is neither shipped nor in the store', async () => {
      const { bridge } = open({ items: [{ ...dsh, ...notInstalled, version: '', bundledVersion: null, selectable: true }] })
      const card = await runtimeCard(showStore(), 'DeepSeek Harness')
      expect(within(card).queryByRole('button', { name: '安装 DeepSeek Harness' })).toBeNull()
      expect(card.querySelector('.source-tag')).toBeNull()
      expect(entries(more(card, 'DeepSeek Harness'))).toEqual(['设置'])
      fireEvent.click(within(card).getByRole('button', { name: '导入离线包 DeepSeek Harness' }))
      await waitFor(() => expect(bridge.importPackage).toHaveBeenCalledWith({ runtimeId: 'dsh' }))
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
    const voice = { provider: 'minicpm-o-4.5', providers: { 'minicpm-o-4.5': { gatewayUrl: '', voice: '' } }, speakReplies: true, bargeIn: true, earlyTranscription: true, turnEndSilenceMs: 1000 }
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
    const voice = { provider: 'minicpm-o-4.5', providers: { 'minicpm-o-4.5': { gatewayUrl: '', voice: '' } }, speakReplies: true, bargeIn: true, earlyTranscription: true, turnEndSilenceMs: 1000 }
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
