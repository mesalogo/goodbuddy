import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applicationSettingsSchema, defaultLocalToolEnvironmentSettings } from '../../shared/application-settings-contracts'
import type { AssistantProject } from '../../shared/assistant-contracts'
import { defaultRuntimeSettings } from '../../shared/contracts'
import type { RealtimeVoiceSettings, RealtimeVoiceSettingsUpdate } from '../../shared/realtime-voice-contracts'
import { defaultVoiceAssistantShortcutSettings, type GlobalShortcutSettings } from '../../shared/shortcut'
import i18n from './i18n'
import { playPcm } from './voice-audio'
import { loadVoiceSettings } from './voice-settings-store'
import { VoiceAssistantSettings } from './VoiceAssistantSettings'

vi.mock('./voice-audio', async (importOriginal) => ({
  ...await importOriginal<typeof import('./voice-audio')>(),
  playPcm: vi.fn()
}))

const application = applicationSettingsSchema.parse({
  checkUpdatesOnStartup: false,
  updateSource: 'github',
  modelDownloadSource: 'modelscope',
  localToolEnvironment: defaultLocalToolEnvironmentSettings,
  conversationHtmlRenderingEnabled: true,
  remoteProjectsEnabled: false,
  magicNotesEnabled: false,
  heartbeatEnabled: false
})
const project = {
  id: 'assistant-project', name: '语音助手', description: '', rootPath: 'C:/voice-assistant'
} as AssistantProject

describe('voice assistant settings', () => {
  const originalApi = window.goodbuddy
  let settings: RealtimeVoiceSettings
  let savedProject: AssistantProject | undefined
  const voice = {
    getSettings: vi.fn(), updateSettings: vi.fn(), listVoices: vi.fn(), previewVoice: vi.fn(), test: vi.fn()
  }
  const shortcuts = { getVoiceAssistantSettings: vi.fn(), updateVoiceAssistantSettings: vi.fn() }
  const prepare = vi.fn()
  const updateProject = vi.fn()
  const getRuntime = vi.fn()
  const getSnapshot = vi.fn()
  const props = { onManageMcp: vi.fn(), onProjectUpdated: vi.fn(), onUpdate: vi.fn(async () => true) }
  const shortcutSnapshot = (value: GlobalShortcutSettings): object => ({
    settings: value, registered: value.enabled, status: value.enabled ? 'registered' : 'disabled', platform: 'win32'
  })
  const show = (settingsOverride: object = {}): ReturnType<typeof render> =>
    render(<VoiceAssistantSettings {...props} pending={false} settings={{ ...application, ...settingsOverride }} />)
  const openTab = (name: string): void => { fireEvent.click(screen.getByRole('tab', { name })) }

  beforeEach(async () => {
    await i18n.changeLanguage('zh-CN')
    vi.resetAllMocks()
    settings = { provider: 'minicpm-o-4.5', providers: { 'minicpm-o-4.5': { gatewayUrl: 'ws://10.0.0.2:8765', voice: '' } }, speakReplies: true, bargeIn: true, earlyTranscription: true, turnEndSilenceMs: 1000 }
    savedProject = undefined
    voice.getSettings.mockImplementation(async () => settings)
    voice.updateSettings.mockImplementation(async (update: RealtimeVoiceSettingsUpdate) => settings = {
        ...settings, ...update, providers: { 'minicpm-o-4.5': { ...settings.providers['minicpm-o-4.5'], ...update.providers?.['minicpm-o-4.5'] } }
      })
    voice.listVoices.mockResolvedValue(['默认女声', '男声'])
    voice.previewVoice.mockResolvedValue(new Uint8Array(4))
    shortcuts.getVoiceAssistantSettings.mockResolvedValue(shortcutSnapshot({ ...defaultVoiceAssistantShortcutSettings }))
    prepare.mockResolvedValue({ project, conversationId: 'assistant-conversation' })
    updateProject.mockImplementation(async (_id: string, input: object) => ({ ...project, ...input }))
    getRuntime.mockResolvedValue({ ...defaultRuntimeSettings, provider: 'opencode' })
    getSnapshot.mockResolvedValue({ skills: [], mcpServers: [], builtinMcpServers: [], computerCapabilities: [] })
    window.goodbuddy = {
      ...originalApi,
      realtimeVoice: voice,
      voiceAssistant: { getProject: vi.fn(async () => savedProject), prepare },
      shortcuts,
      projects: { update: updateProject },
      settings: { getRuntime },
      capabilities: { getSnapshot }
    } as unknown as typeof window.goodbuddy
    // The settings are kept between pages, so also between tests.
    await act(loadVoiceSettings)
  })
  afterEach(() => {
    cleanup()
    window.goodbuddy = originalApi
  })

  it('switches the assistant and leads to the missing service address', async () => {
    settings.providers['minicpm-o-4.5'].gatewayUrl = ''
    show({ voiceAssistantEnabled: false })
    const enable = screen.getByRole('switch', { name: '启用语音助手' })
    expect(enable).not.toBeChecked()
    fireEvent.click(enable)
    expect(props.onUpdate).toHaveBeenCalledWith({ voiceAssistantEnabled: true })

    fireEvent.click(await screen.findByRole('button', { name: '前往模型设置' }))
    const tab = screen.getByRole('tab', { name: '模型设置' })
    expect(tab).toHaveAttribute('aria-selected', 'true')
    expect(tab).toHaveFocus()
    const address = await screen.findByRole('textbox', { name: /语音服务地址/ })
    fireEvent.change(address, { target: { value: 'http://10.0.0.3' } })
    fireEvent.blur(address)
    expect(await screen.findByRole('alert')).toHaveTextContent('ws://')

    // Neither the draft nor its error is lost while another tab is open.
    openTab('通用设置')
    expect(screen.queryByRole('textbox', { name: /语音服务地址/ })).toBeNull()
    openTab('模型设置')
    expect(address).toHaveValue('http://10.0.0.3')
    fireEvent.change(address, { target: { value: 'ws://10.0.0.3:8765' } })
    fireEvent.blur(address)
    await waitFor(() => expect(voice.updateSettings).toHaveBeenCalledWith({ providers: { 'minicpm-o-4.5': { gatewayUrl: 'ws://10.0.0.3:8765' } } }))
    openTab('通用设置')
    await waitFor(() => expect(screen.queryByRole('button', { name: '前往模型设置' })).toBeNull())
  })

  it('saves the shortcut as soon as it is recorded or cleared', async () => {
    show()
    const recorder = await screen.findByRole('textbox', { name: '开始或结束的快捷键' })
    expect(recorder).toHaveValue('')
    expect(recorder).toHaveAttribute('placeholder', '未设置，点击录制')
    const clear = screen.getByRole('button', { name: '清除' })
    expect(clear).toBeDisabled()

    shortcuts.updateVoiceAssistantSettings.mockResolvedValueOnce({
      ok: false, error: 'conflict', snapshot: shortcutSnapshot({ ...defaultVoiceAssistantShortcutSettings })
    })
    fireEvent.focus(recorder)
    fireEvent.keyDown(recorder, { key: 'k', ctrlKey: true, altKey: true })
    expect(await screen.findByRole('alert')).toHaveTextContent('已被全局快捷唤起或其他应用占用')
    expect(recorder).toHaveValue('')

    shortcuts.updateVoiceAssistantSettings.mockImplementation(async (value: GlobalShortcutSettings) => ({
      ok: true, snapshot: shortcutSnapshot(value)
    }))
    fireEvent.click(recorder)
    fireEvent.keyDown(recorder, { key: 'j', ctrlKey: true, altKey: true })
    await waitFor(() => expect(recorder).toHaveValue('Ctrl+Alt+J'))
    expect(shortcuts.updateVoiceAssistantSettings).toHaveBeenLastCalledWith({ enabled: true, accelerator: 'CommandOrControl+Alt+J' })
    expect(screen.queryByRole('alert')).toBeNull()

    fireEvent.click(clear)
    await waitFor(() => expect(recorder).toHaveValue(''))
    expect(shortcuts.updateVoiceAssistantSettings).toHaveBeenLastCalledWith({ ...defaultVoiceAssistantShortcutSettings })
  })

  it('limits native voice settings to supported controls and read-only tools', async () => {
    settings = { ...settings, provider: 'minicpm-o-5.5' }
    await act(loadVoiceSettings)
    show()
    expect(screen.queryByRole('switch', { name: '边说边转写' })).toBeNull()
    expect(screen.queryByRole('spinbutton')).toBeNull()
    openTab('模型设置')
    expect(await screen.findByRole('switch', { name: /原生 Agent/ })).toBeDisabled()
    openTab('MCP')
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(getSnapshot).not.toHaveBeenCalled()
  })

  it('saves how answers are read aloud', async () => {
    show()
    const bargeIn = screen.getByRole('switch', { name: '朗读时可以插话' })
    fireEvent.click(bargeIn)
    await waitFor(() => expect(bargeIn).not.toBeChecked())
    fireEvent.click(screen.getByRole('switch', { name: '朗读回答' }))
    await waitFor(() => expect(bargeIn).toBeDisabled())
    expect(settings).toMatchObject({ speakReplies: false, bargeIn: false })
    const early = screen.getByRole('switch', { name: '边说边转写' })
    fireEvent.click(early)
    await waitFor(() => expect(early).not.toBeChecked())
    expect(settings).toMatchObject({ earlyTranscription: false })

    const pause = screen.getByRole('spinbutton', { name: '停顿多久算说完（秒）' })
    expect(pause).toHaveValue(1)
    fireEvent.change(pause, { target: { value: '6' } })
    fireEvent.blur(pause)
    expect(await screen.findByRole('alert')).toHaveTextContent('0.2～5')
    fireEvent.change(pause, { target: { value: '2.5' } })
    fireEvent.keyDown(pause, { key: 'Enter' })
    await waitFor(() => expect(settings).toMatchObject({ turnEndSilenceMs: 2500 }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('spinbutton', { name: '停顿多久算说完（秒）' })).toHaveValue(2.5)
    // The voice service is only contacted for the model settings.
    expect(voice.listVoices).not.toHaveBeenCalled()

    voice.updateSettings.mockRejectedValueOnce(new Error('磁盘已满'))
    fireEvent.click(screen.getByRole('switch', { name: '朗读回答' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('磁盘已满')
  })

  it('saves the service address before testing it and lists every step', async () => {
    voice.test.mockResolvedValue([
      { id: 'connect', ok: true, detail: 'MiniCPM-o 4.5' },
      { id: 'speak', ok: false, detail: '语音服务响应超时' }
    ])
    show()
    openTab('模型设置')
    expect(screen.getByRole('combobox', { name: '模型' })).toHaveDisplayValue('MiniCPM-o 4.5')
    expect(screen.getByRole('option', { name: 'MiniCPM-o 5.5' })).toBeInTheDocument()
    const input = screen.getByRole('textbox', { name: /语音服务地址/ })
    expect(input).toHaveValue('ws://10.0.0.2:8765')
    fireEvent.change(input, { target: { value: 'http://10.0.0.3' } })
    fireEvent.click(screen.getByRole('button', { name: '测试连接' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('ws://')
    expect(voice.test).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: 'ws://10.0.0.3:8765' } })
    fireEvent.click(screen.getByRole('button', { name: '测试连接' }))
    expect(await screen.findByText('语音服务响应超时')).toBeInTheDocument()
    expect(voice.updateSettings).toHaveBeenCalledWith({ providers: { 'minicpm-o-4.5': { gatewayUrl: 'ws://10.0.0.3:8765' } } })
    expect(screen.getByLabelText('通过')).toBeInTheDocument()
    expect(screen.getByLabelText('未通过')).toBeInTheDocument()
  })

  it('keeps the active model address on save failure and rejects invalid realtime paths', async () => {
    settings = { ...settings, provider: 'minicpm-o-5.5' }
    await act(loadVoiceSettings)
    show()
    openTab('模型设置')
    const url = screen.getByRole('textbox', { name: '语音服务地址' })
    fireEvent.change(url, { target: { value: 'ws://test/backend' } })
    fireEvent.blur(url)
    expect(await screen.findByRole('alert')).toHaveTextContent('/v1/realtime')
    expect(voice.updateSettings).not.toHaveBeenCalled()
    fireEvent.change(url, { target: { value: '' } })
    voice.updateSettings.mockRejectedValueOnce(new Error('保存失败'))
    fireEvent.change(screen.getByRole('combobox', { name: '模型' }), { target: { value: 'minicpm-o-4.5' } })
    expect(await screen.findByRole('alert')).toHaveTextContent('保存失败')
    expect(url).toHaveValue('')
  })

  it('offers retry for an empty voice list and discards a late preview after leaving the tab', async () => {
    voice.listVoices.mockResolvedValueOnce([])
    let finish!: (pcm: Uint8Array) => void
    voice.previewVoice.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    show()
    openTab('模型设置')
    expect(await screen.findByText('语音服务暂未提供音色')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '重新读取' }))
    await screen.findByRole('option', { name: '男声' })
    fireEvent.click(screen.getByRole('button', { name: '试听' }))
    expect(screen.getByRole('button', { name: '测试连接' })).toBeDisabled()
    openTab('通用设置')
    openTab('模型设置')
    await act(async () => finish(new Uint8Array(4)))
    expect(playPcm).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '测试连接' })).toBeEnabled()
  })

  it('saves and plays the chosen voice', async () => {
    const stop = vi.fn()
    vi.mocked(playPcm).mockReturnValue(stop)
    const { unmount } = show()
    openTab('模型设置')
    await screen.findByRole('option', { name: '默认女声' })
    const select = screen.getByRole('combobox', { name: '音色' })
    expect(select).toHaveValue('默认女声')
    fireEvent.change(select, { target: { value: '男声' } })
    await waitFor(() => expect(select).toHaveValue('男声'))
    expect(voice.updateSettings).toHaveBeenLastCalledWith({ providers: { 'minicpm-o-4.5': { voice: '男声' } } })

    fireEvent.click(screen.getByRole('button', { name: '试听' }))
    expect(await screen.findByRole('button', { name: '停止' })).toBeInTheDocument()
    expect(voice.previewVoice).toHaveBeenCalledWith('男声')
    act(() => vi.mocked(playPcm).mock.lastCall![1]())
    fireEvent.click(screen.getByRole('button', { name: '试听' }))
    await screen.findByRole('button', { name: '停止' })
    stop.mockClear()
    unmount()
    expect(stop).toHaveBeenCalledOnce()
  })

  it('explains a missing voice and reads a failed list again', async () => {
    settings.providers['minicpm-o-4.5'].voice = '旧音色'
    voice.listVoices.mockRejectedValueOnce(new Error('无法连接语音服务'))
    show()
    openTab('模型设置')
    expect(await screen.findByRole('alert')).toHaveTextContent('无法连接语音服务')
    expect(screen.getByRole('combobox', { name: '音色' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '重新读取' }))
    expect(await screen.findByRole('option', { name: '旧音色（语音服务上没有）' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: '试听' })).toBeDisabled()
  })

  it('reads the voices again once a test reached the service', async () => {
    voice.listVoices.mockRejectedValueOnce(new Error('无法连接语音服务'))
    voice.test.mockResolvedValue([{ id: 'connect', ok: true, detail: 'MiniCPM-o 4.5' }])
    show()
    openTab('模型设置')
    expect(await screen.findByRole('alert')).toHaveTextContent('无法连接语音服务')
    fireEvent.click(screen.getByRole('button', { name: '测试连接' }))
    expect(await screen.findByRole('option', { name: '男声' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('creates the assistant project only when its Agent is changed', async () => {
    show()
    openTab('模型设置')
    const agent = within(await screen.findByRole('group', { name: '助手使用的 Agent' }))
    expect(prepare).not.toHaveBeenCalled()
    fireEvent.change(agent.getAllByRole('combobox')[0]!, { target: { value: 'continue' } })
    await waitFor(() => expect(props.onProjectUpdated).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'assistant-project', runtimeSelection: { provider: 'continue' } })
    ))
    expect(prepare).toHaveBeenCalledOnce()
    expect(updateProject).toHaveBeenCalledWith('assistant-project', {
      name: '语音助手', description: '', rootPath: 'C:/voice-assistant', runtimeSelection: { provider: 'continue' }
    })
    openTab('MCP')
    expect(await screen.findByText('Continue 可用的 MCP')).toBeInTheDocument()
  })

  it('lists only the MCP servers the Agent of the assistant can use', async () => {
    savedProject = { ...project, runtimeSelection: { provider: 'continue' } }
    const assigned = { enabled: true, assignments: ['continue'] }
    getSnapshot.mockResolvedValue({
      skills: [],
      computerCapabilities: [{ id: 'host-browser-control', supported: false }],
      builtinMcpServers: [
        { id: 'computer-use', ...assigned, available: true },
        { id: 'knowledge-base', enabled: false, assignments: ['continue'] },
        { id: 'goodbuddy-config', enabled: true, assignments: ['opencode'] },
        // Listed on its own, since the assistant has it whatever its switch says.
        { id: 'goodbuddy-app', ...assigned },
        { id: 'magic-notes', ...assigned },
        { id: 'story-graph', ...assigned },
        { id: 'builtin-browser', ...assigned }
      ],
      mcpServers: [
        { id: 'crm', name: 'CRM', description: '客户数据', ...assigned },
        { id: 'off', name: '停用的服务', description: '', ...assigned, enabled: false },
        { id: 'other', name: '其他 Agent 的服务', description: '', enabled: true, assignments: ['model'] }
      ]
    })
    show()
    openTab('MCP')
    const names = (region: RegExp): (string | null)[] => within(screen.getByRole('region', { name: region }))
      .queryAllByRole('listitem').map((item) => item.querySelector('strong')!.textContent)
    const servers = (): (string | null)[] => names(/可用的 MCP|MCP servers available/)
    expect(await screen.findByText('Continue 可用的 MCP')).toBeInTheDocument()
    await waitFor(() => expect(servers()).toEqual(['电脑操作', 'CRM']))
    expect(names(/GoodBuddy 控制/)).toEqual(['查找对话', '读取对话', '新建对话', '发送消息', '停止任务', '打开对话或页面'])
    expect(screen.queryByRole('switch')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '管理' }))
    expect(props.onManageMcp).toHaveBeenCalledOnce()

    cleanup()
    show({ magicNotesEnabled: true, heartbeatEnabled: true })
    openTab('MCP')
    await waitFor(() => expect(servers()).toEqual(['故事图谱', '笔记', '电脑操作', 'CRM']))

    await act(() => i18n.changeLanguage('en-US'))
    expect(servers()).toEqual(['Story Graph', 'Notes', 'Computer Use', 'CRM'])
    // All but the custom server, whose description is the user's own.
    for (const item of screen.getAllByRole('listitem').slice(0, -1)) expect(item).not.toHaveTextContent(/\p{Script=Han}/u)
  })

  it('keeps the other settings usable when the Agent or the MCP servers cannot be read', async () => {
    getRuntime.mockRejectedValue(new Error('设置文件损坏'))
    getSnapshot.mockRejectedValue(new Error('能力服务未就绪'))
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent('设置文件损坏')
    openTab('模型设置')
    expect(await screen.findByRole('option', { name: '男声' })).toBeInTheDocument()
    openTab('MCP')
    expect(await screen.findByText('能力服务未就绪')).toBeInTheDocument()
    expect(screen.getByText('GoodBuddy 控制')).toBeInTheDocument()
  })
})
