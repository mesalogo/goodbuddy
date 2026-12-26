import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssistantProject } from '../../shared/assistant-contracts'
import type { RealtimeVoiceApi } from '../../shared/realtime-voice-contracts'
import type { VoiceAssistantCommand } from '../../shared/voice-assistant-contracts'
import i18n from './i18n'
import { useVoiceAssistant } from './use-voice-assistant'
import { openVoiceAudio, type VoiceAudio } from './voice-audio'
import { endVoiceSession, startVoiceSession, voiceSessionStore } from './voice-session-store'

vi.mock('./voice-audio', async (importOriginal) => ({
  ...await importOriginal<typeof import('./voice-audio')>(),
  openVoiceAudio: vi.fn()
}))

describe('useVoiceAssistant', () => {
  const originalApi = window.goodbuddy
  const project = { id: 'assistant-project', name: '语音助手' } as AssistantProject
  const steps: string[] = []
  let gatewayUrl: string
  let command: (value: VoiceAssistantCommand) => void
  const assistant = {
    getProject: vi.fn(),
    prepare: vi.fn(),
    reportScreen: vi.fn(),
    resolveCommand: vi.fn(),
    onCommand: vi.fn((listener: typeof command) => {
      command = listener
      return vi.fn()
    })
  }
  const start = vi.fn()
  const options = {
    page: 'chat' as const,
    conversationId: 'conversation-1' as string | undefined,
    notify: vi.fn(),
    onProject: vi.fn(() => { steps.push('project') }),
    loadConversation: vi.fn(async () => { steps.push('conversation') }),
    openConversation: vi.fn(),
    openPage: vi.fn(),
    openVoiceSettings: vi.fn()
  }

  beforeEach(async () => {
    await i18n.changeLanguage('zh-CN')
    vi.clearAllMocks()
    steps.length = 0
    gatewayUrl = 'ws://10.0.0.2:8765'
    assistant.prepare.mockResolvedValue({ project, conversationId: 'assistant-conversation' })
    start.mockResolvedValue({ model: 'MiniCPM-o 4.5' })
    vi.mocked(openVoiceAudio).mockImplementation(async () => {
      steps.push('microphone')
      return {
        player: { play: vi.fn(), finish: vi.fn(), flush: vi.fn() },
        startCapture: vi.fn(), setMuted: vi.fn(), close: vi.fn()
      } as unknown as VoiceAudio
    })
    window.goodbuddy = {
      ...originalApi,
      voiceAssistant: assistant,
      realtimeVoice: {
        getSettings: vi.fn(async () => ({ gatewayUrl })),
        start,
        stop: vi.fn().mockResolvedValue(undefined),
        onEvent: vi.fn(() => vi.fn())
      } as unknown as RealtimeVoiceApi
    }
  })
  afterEach(() => {
    act(() => endVoiceSession(false))
    cleanup()
    window.goodbuddy = originalApi
  })

  it('loads the project and conversation before the microphone opens, and ends on the next toggle', async () => {
    const { result } = renderHook(() => useVoiceAssistant(options))
    act(() => result.current())
    await waitFor(() => expect(start).toHaveBeenCalledWith(expect.objectContaining({ conversationId: 'assistant-conversation' })))
    expect(options.onProject).toHaveBeenCalledWith(project)
    expect(options.loadConversation).toHaveBeenCalledWith('assistant-conversation')
    expect(steps).toEqual(['project', 'conversation', 'microphone'])
    expect(voiceSessionStore.getSnapshot()).toMatchObject({ assistant: true })

    act(() => command({ type: 'action', action: 'sent', conversationId: 'conversation-2', title: '周报' }))
    expect(voiceSessionStore.getSnapshot()?.action).toEqual({ action: 'sent', conversationId: 'conversation-2', title: '周报' })

    act(() => command({ type: 'toggle' }))
    expect(voiceSessionStore.getSnapshot()).toBeUndefined()
    expect(options.notify).not.toHaveBeenCalled()
  })

  it('opens the settings while no voice service is set', async () => {
    gatewayUrl = ''
    const { result } = renderHook(() => useVoiceAssistant(options))
    act(() => result.current())
    await waitFor(() => expect(options.openVoiceSettings).toHaveBeenCalledOnce())
    expect(assistant.prepare).not.toHaveBeenCalled()
    expect(voiceSessionStore.getSnapshot()).toBeUndefined()
  })

  it('reports why the assistant could not be prepared', async () => {
    assistant.prepare.mockRejectedValue(new Error('无法创建目录'))
    const { result } = renderHook(() => useVoiceAssistant(options))
    act(() => result.current())
    await waitFor(() => expect(options.notify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error', message: '无法创建目录' })))
    expect(voiceSessionStore.getSnapshot()).toBeUndefined()
  })

  it('leaves a voice conversation running', async () => {
    renderHook(() => useVoiceAssistant(options))
    await act(() => startVoiceSession(async () => 'conversation-1', options.notify))
    act(() => command({ type: 'toggle' }))
    expect(options.notify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'info' }))
    expect(voiceSessionStore.getSnapshot()).toMatchObject({ assistant: false, conversationId: 'conversation-1' })
    expect(assistant.prepare).not.toHaveBeenCalled()
  })

  it('reports the visible page and conversation', () => {
    const { rerender } = renderHook((props: typeof options) => useVoiceAssistant(props), { initialProps: options })
    expect(assistant.reportScreen).toHaveBeenLastCalledWith({ page: 'chat', conversationId: 'conversation-1' })
    rerender({ ...options, page: 'settings' as never, conversationId: undefined })
    expect(assistant.reportScreen).toHaveBeenLastCalledWith({ page: 'settings' })
    rerender({ ...options, page: 'settings' as never, conversationId: undefined })
    expect(assistant.reportScreen).toHaveBeenCalledTimes(2)
  })

  it('answers an open command only once the target is shown or failed', () => {
    renderHook(() => useVoiceAssistant(options))
    act(() => command({ type: 'open', id: 'a', target: { kind: 'conversation', conversationId: 'conversation-2' } }))
    expect(options.openConversation).toHaveBeenCalledWith('conversation-2', expect.any(Function))
    expect(assistant.resolveCommand).not.toHaveBeenCalled()
    options.openConversation.mock.lastCall![1]()
    expect(assistant.resolveCommand).toHaveBeenLastCalledWith({ id: 'a' })

    act(() => command({ type: 'open', id: 'b', target: { kind: 'page', page: 'knowledge' } }))
    expect(options.openPage).toHaveBeenCalledWith('knowledge', expect.any(Function))
    options.openPage.mock.lastCall![1]('x'.repeat(2_000))
    expect(assistant.resolveCommand).toHaveBeenLastCalledWith({ id: 'b', error: 'x'.repeat(1_000) })
  })
})
