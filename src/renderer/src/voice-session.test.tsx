import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  RealtimeVoiceApi,
  RealtimeVoiceEvent,
  RealtimeVoiceSettings,
  RealtimeVoiceSettingsUpdate
} from '../../shared/realtime-voice-contracts'
import type { ApplicationSettings } from '../../shared/application-settings-contracts'
import type { VoiceAssistantApi } from '../../shared/voice-assistant-contracts'
import i18n from './i18n'
import { createVoicePlayer, openVoiceAudio, type VoiceAudio } from './voice-audio'
import { VoiceAssistantFloat } from './VoiceAssistantFloat'
import { VoiceAssistantButton, VoiceSessionBar } from './VoiceSessionBar'
import { endVoiceSession, setVoiceMuted, showVoiceAssistantAction, startVoiceSession, voiceSessionStore } from './voice-session-store'
import { loadVoiceSettings, saveVoiceSettings } from './voice-settings-store'

vi.mock('./voice-audio', async (importOriginal) => ({
  ...await importOriginal<typeof import('./voice-audio')>(),
  openVoiceAudio: vi.fn()
}))

type FakeSource = { onended: (() => void) | null; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }

function fakeContext(): { context: AudioContext; sources: FakeSource[]; clock: { currentTime: number } } {
  const sources: FakeSource[] = []
  const clock = {
    currentTime: 10,
    destination: {},
    createBuffer: (_channels: number, length: number, rate: number) => ({
      duration: length / rate,
      getChannelData: () => new Float32Array(length)
    }),
    createBufferSource: () => {
      const source = { onended: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn() }
      sources.push(source)
      return source
    }
  }
  return { context: clock as unknown as AudioContext, sources, clock }
}

describe('voice player', () => {
  /** Returns 0.1 s per packet, but only when the test asks for it, like the real asynchronous decoder. */
  class FakeDecoder {
    static current: FakeDecoder
    state = 'configured'
    packets: number[][] = []
    configure = vi.fn()
    constructor(private readonly init: AudioDecoderInit) { FakeDecoder.current = this }
    decode(chunk: { data: Uint8Array }): void { this.packets.push([...chunk.data]) }
    reset(): void { this.packets = [] }
    close(): void { this.state = 'closed' }
    output(): void {
      this.packets.splice(0).forEach(() =>
        this.init.output({ numberOfFrames: 4_800, sampleRate: 48_000, copyTo: vi.fn(), close: vi.fn() } as unknown as AudioData))
    }
  }
  beforeEach(() => {
    vi.stubGlobal('AudioDecoder', FakeDecoder)
    vi.stubGlobal('EncodedAudioChunk', class { data: Uint8Array; constructor(init: { data: Uint8Array }) { this.data = init.data } })
  })
  afterEach(() => vi.unstubAllGlobals())
  // Two packets, at an odd offset like the bytes after the gateway header can be.
  const chunk = new Uint8Array(new Uint8Array([9, 2, 0, 7, 8, 1, 0, 5]).buffer, 1)

  it('plays packets without gaps and reports an utterance once all of it was heard', () => {
    const { context, sources, clock } = fakeContext()
    const played = vi.fn()
    const player = createVoicePlayer(context, played, vi.fn())
    player.play(1, chunk)
    expect(FakeDecoder.current.packets).toEqual([[7, 8], [5]])
    player.finish(1)
    expect(played).not.toHaveBeenCalled()
    FakeDecoder.current.output()
    const first = sources[0]!.start.mock.calls[0]![0] as number
    expect(first).toBeGreaterThan(10)
    expect(sources[1]!.start.mock.calls[0]![0]).toBeCloseTo(first + 0.1)

    sources[0]!.onended!()
    expect(played).not.toHaveBeenCalled()
    sources[1]!.onended!()
    expect(played).toHaveBeenCalledExactlyOnceWith(1)

    clock.currentTime = 20
    player.play(2, chunk)
    FakeDecoder.current.output()
    expect(sources[2]!.start.mock.calls[0]![0]).toBeGreaterThan(20)
    player.finish(3)
    expect(played).toHaveBeenLastCalledWith(3)
  })

  it('stops everything on flush and does not report it as heard', () => {
    const { context, sources } = fakeContext()
    const played = vi.fn()
    const player = createVoicePlayer(context, played, vi.fn())
    player.play(1, chunk)
    FakeDecoder.current.output()
    player.play(1, chunk)
    player.finish(1)
    player.flush()
    FakeDecoder.current.output()
    expect(sources).toHaveLength(2)
    expect(sources[0]!.stop).toHaveBeenCalledOnce()
    expect(sources[0]!.onended).toBeNull()
    expect(played).not.toHaveBeenCalled()
  })
})

describe('voice conversation', () => {
  const originalApi = window.goodbuddy
  let emit: (event: RealtimeVoiceEvent) => void
  let api: { [Key in keyof RealtimeVoiceApi]: ReturnType<typeof vi.fn> }
  let audio: { player: { play: ReturnType<typeof vi.fn>; finish: ReturnType<typeof vi.fn>; flush: ReturnType<typeof vi.fn> }; startCapture: ReturnType<typeof vi.fn>; setMuted: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> }
  let settings: RealtimeVoiceSettings
  const notify = vi.fn()
  const sessionId = (): string => (api.start.mock.calls[0]![0] as { sessionId: string }).sessionId

  beforeEach(async () => {
    await i18n.changeLanguage('zh-CN')
    notify.mockClear()
    settings = { provider: 'minicpm-o-4.5', providers: { 'minicpm-o-4.5': { gatewayUrl: 'ws://10.0.0.2:8765', voice: '' } }, speakReplies: true, bargeIn: true, earlyTranscription: true, turnEndSilenceMs: 1000 }
    api = {
      getSettings: vi.fn(async () => settings),
      updateSettings: vi.fn(async (update: RealtimeVoiceSettingsUpdate) => settings = {
        ...settings, ...update, providers: { 'minicpm-o-4.5': { ...settings.providers['minicpm-o-4.5'], ...update.providers?.['minicpm-o-4.5'] } }
      }),
      listVoices: vi.fn().mockResolvedValue(['默认女声', '男声']),
      previewVoice: vi.fn().mockResolvedValue(new Uint8Array(4)),
      test: vi.fn(),
      start: vi.fn().mockResolvedValue({ model: 'MiniCPM-o 4.5' }),
      stop: vi.fn().mockResolvedValue(undefined),
      interrupt: vi.fn().mockResolvedValue(undefined),
      sendAudio: vi.fn(),
      reportPlayed: vi.fn(),
      onEvent: vi.fn((listener: typeof emit) => {
        emit = listener
        return vi.fn()
      })
    }
    audio = {
      player: { play: vi.fn(), finish: vi.fn(), flush: vi.fn() },
      startCapture: vi.fn(),
      setMuted: vi.fn(),
      close: vi.fn()
    }
    vi.mocked(openVoiceAudio).mockReset().mockResolvedValue(audio as unknown as VoiceAudio)
    window.goodbuddy = { ...originalApi, realtimeVoice: api as unknown as RealtimeVoiceApi }
  })
  afterEach(() => {
    act(() => endVoiceSession(false))
    cleanup()
    window.goodbuddy = originalApi
  })

  it('shows native text without a transcript and clears stale feedback on a new turn', async () => {
    api.start.mockResolvedValue({ model: 'MiniCPM-o 5.5' })
    render(<VoiceSessionBar onOpenConversation={vi.fn()} visibleConversationId="assistant" />)
    await act(() => startVoiceSession(async () => 'assistant', notify, true))
    const id = sessionId()
    act(() => emit({ type: 'lookup', sessionId: id, state: 'reading' }))
    expect(screen.getByText('正在读取对话…')).toBeVisible()
    act(() => {
      emit({ type: 'turn', sessionId: id, prompt: '' })
      emit({ type: 'answer', sessionId: id, delta: '蓝色' })
      emit({ type: 'answer', sessionId: id, delta: '海洋' })
      emit({ type: 'lookup', sessionId: id, state: 'failed' })
    })
    expect(screen.getByRole('region', { name: '语音回答' })).toHaveTextContent('蓝色海洋')
    expect(screen.getByRole('alert')).toHaveTextContent('查询对话失败')
    act(() => emit({ type: 'turn', sessionId: id, prompt: '' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText('蓝色海洋')).toBeNull()
  })

  it('saves only completed native replies to the prepared conversation and ignores stale sessions', async () => {
    const save = vi.fn(async () => undefined)
    await act(() => startVoiceSession(async () => 'assistant', notify, true, save))
    const id = sessionId()
    const reply = { type: 'native-answer-complete' as const, sessionId: id, text: '七。' }
    act(() => {
      emit({ type: 'answer', sessionId: id, delta: '七' })
      emit({ ...reply, sessionId: 'stale' })
      emit(reply)
      endVoiceSession(true)
      emit(reply)
    })
    expect(save).toHaveBeenCalledExactlyOnceWith('assistant', '七。')
  })

  it('shows the state and controls of the session', async () => {
    const open = vi.fn()
    render(<VoiceSessionBar onOpenConversation={open} visibleConversationId="other" />)
    expect(screen.queryByRole('region')).toBeNull()
    await act(() => startVoiceSession(async () => 'conversation-1', notify))
    expect(api.start).toHaveBeenCalledWith({ sessionId: sessionId(), conversationId: 'conversation-1' })
    expect(audio.startCapture).toHaveBeenCalledOnce()
    expect(screen.getByText('MiniCPM-o 4.5')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '返回对话' }))
    expect(open).toHaveBeenCalledWith('conversation-1')

    act(() => emit({ type: 'phase', sessionId: sessionId(), phase: 'listening' }))
    expect(screen.getByRole('button', { name: '打断' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '静音' }))
    expect(audio.setMuted).toHaveBeenLastCalledWith(true)
    expect(screen.getByText('麦克风已静音')).toBeInTheDocument()

    act(() => {
      emit({ type: 'phase', sessionId: sessionId(), phase: 'speaking' })
      emit({ type: 'notice', sessionId: sessionId(), notice: { kind: 'error', message: '朗读失败' } })
    })
    expect(screen.getByRole('alert')).toHaveTextContent('朗读失败')
    fireEvent.click(screen.getByRole('button', { name: '打断' }))
    expect(audio.player.flush).toHaveBeenCalledOnce()
    expect(api.interrupt).toHaveBeenCalledWith(sessionId())
    act(() => emit({ type: 'phase', sessionId: sessionId(), phase: 'hearing' }))
    expect(screen.queryByRole('alert')).toBeNull()

    act(() => {
      emit({ type: 'notice', sessionId: sessionId(), notice: { kind: 'answer-on-screen' } })
      emit({ type: 'phase', sessionId: sessionId(), phase: 'waiting-answer' })
    })
    expect(screen.getByText('Agent 的提问需要在对话中点选或填写')).toBeInTheDocument()
    act(() => emit({ type: 'phase', sessionId: sessionId(), phase: 'thinking' }))
    expect(screen.queryByText('Agent 的提问需要在对话中点选或填写')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '结束' }))
    expect(audio.close).toHaveBeenCalledOnce()
    expect(api.stop).toHaveBeenCalledWith(sessionId(), true)
    expect(screen.queryByRole('region')).toBeNull()
    expect(notify).not.toHaveBeenCalled()
  })

  it('names the assistant session and links to what it did last', async () => {
    const open = vi.fn()
    const toggle = vi.fn()
    window.goodbuddy = { ...window.goodbuddy, voiceAssistant: {} as VoiceAssistantApi }
    render(<>
      <VoiceAssistantButton applicationSettings={{} as ApplicationSettings} onToggle={toggle} />
      <VoiceSessionBar onOpenConversation={open} visibleConversationId="other" />
    </>)
    const button = await screen.findByRole('button', { name: '语音助手' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(button)
    expect(toggle).toHaveBeenCalledOnce()

    await act(() => startVoiceSession(async () => 'assistant', notify, true))
    expect(button).toHaveAttribute('aria-pressed', 'true')
    act(() => showVoiceAssistantAction({ action: 'queued', conversationId: 'conversation-2', title: '周报' }))
    fireEvent.click(screen.getByRole('button', { name: /已在“周报”中排队/ }))
    expect(open).toHaveBeenLastCalledWith('conversation-2')
    fireEvent.click(screen.getByRole('button', { name: '打开助手对话' }))
    expect(open).toHaveBeenLastCalledWith('assistant')
    act(() => emit({ type: 'ended', sessionId: sessionId(), reason: 'failed' }))
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ message: '语音助手意外中断' }))

    await act(() => startVoiceSession(async () => 'conversation-1', notify))
    expect(button).toBeDisabled()
    act(() => showVoiceAssistantAction({ action: 'sent', conversationId: 'conversation-2', title: '周报' }))
    expect(screen.queryByRole('button', { name: /已发给/ })).toBeNull()
  })

  it('shows what the assistant is doing on its icon', async () => {
    window.goodbuddy = { ...window.goodbuddy, voiceAssistant: {} as VoiceAssistantApi }
    render(<VoiceAssistantButton applicationSettings={{} as ApplicationSettings} onToggle={vi.fn()} />)
    const button = await screen.findByRole('button', { name: '语音助手' })
    expect(button).not.toHaveAttribute('data-state')
    await act(() => startVoiceSession(async () => 'assistant', notify, true))
    const spins = (): boolean => button.querySelector('.context-chip__spinner') !== null
    for (const [phase, busy] of [
      ['listening', false], ['hearing', false], ['transcribing', true], ['thinking', true], ['speaking', false], ['waiting-answer', false]
    ] as const) {
      act(() => emit({ type: 'phase', sessionId: sessionId(), phase }))
      expect(button).toHaveAttribute('data-state', phase)
      expect(spins()).toBe(busy)
    }
    act(() => {
      emit({ type: 'phase', sessionId: sessionId(), phase: 'listening' })
      setVoiceMuted(true)
    })
    expect(button).toHaveAttribute('data-state', 'muted')
    expect(button).toHaveAttribute('title', '麦克风已静音 点击结束语音助手')
    expect(button).toHaveAccessibleName('语音助手')
  })

  it('renders the assistant session into its floating window', async () => {
    localStorage.setItem('goodbuddy.voice-assistant-window', 'left=-300,top=40')
    const frame = document.body.appendChild(document.createElement('iframe'))
    const nextFrame = document.body.appendChild(document.createElement('iframe'))
    const popup = { document: frame.contentDocument!, screenX: 12, screenY: 34.4, close: vi.fn() }
    const openWindow = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window)
    const showWindow = vi.fn()
    const open = vi.fn()
    window.goodbuddy = { ...window.goodbuddy, voiceAssistant: { showWindow } as unknown as VoiceAssistantApi }
    document.documentElement.dataset.theme = 'dark'
    try {
      render(<VoiceAssistantFloat onOpenConversation={open} />)
      await act(() => startVoiceSession(async () => 'conversation-1', notify))
      expect(openWindow).not.toHaveBeenCalled()
      act(() => endVoiceSession(false))

      api.start.mockClear()
      await act(() => startVoiceSession(async () => 'assistant', notify, true))
      expect(openWindow).toHaveBeenCalledExactlyOnceWith('about:blank', 'goodbuddy-voice-assistant', 'left=-300,top=40')
      expect(popup.document.documentElement.dataset.theme).toBe('dark')
      const float = within(popup.document.body)
      act(() => {
        emit({ type: 'turn', sessionId: sessionId(), prompt: '第一个问题' })
        emit({ type: 'answer', sessionId: sessionId(), delta: '旧回答' })
        emit({ type: 'turn', sessionId: sessionId(), prompt: '修好了吗' })
        emit({ type: 'answer', sessionId: sessionId(), delta: '修好' })
        emit({ type: 'answer', sessionId: sessionId(), delta: '了。\n\n见**周报**' })
        emit({ type: 'phase', sessionId: sessionId(), phase: 'speaking' })
        showVoiceAssistantAction({ action: 'sent', conversationId: 'conversation-2', title: '周报' })
      })
      expect(float.getByText('修好了吗')).toBeTruthy()
      expect(float.getByText('修好了。')).toBeTruthy()
      expect(float.getByText('周报').tagName).toBe('STRONG')
      expect(float.queryByText('旧回答')).toBeNull()
      fireEvent.click(float.getByRole('button', { name: /已发给/ }))
      expect(open).toHaveBeenLastCalledWith('conversation-2')
      expect(showWindow).toHaveBeenCalledOnce()
      fireEvent.click(float.getByRole('button', { name: '静音' }))
      expect(audio.setMuted).toHaveBeenLastCalledWith(true)
      fireEvent.click(float.getByRole('button', { name: '打断' }))
      expect(api.interrupt).toHaveBeenCalledWith(sessionId())
      const firstEnd = float.getByRole('button', { name: '结束' })
      const firstContainer = firstEnd.closest('section')!.parentElement
      fireEvent.click(firstEnd)
      expect(popup.close).toHaveBeenCalledOnce()
      expect(localStorage.getItem('goodbuddy.voice-assistant-window')).toBe('left=12,top=34')

      // Chromium drops the listeners of a closed window's elements, so nothing of it may be used again.
      openWindow.mockReturnValue({ ...popup, document: nextFrame.contentDocument! } as unknown as Window)
      await act(() => startVoiceSession(async () => 'assistant', notify, true))
      const end = within(nextFrame.contentDocument!.body).getByRole('button', { name: '结束' })
      expect(end.closest('section')!.parentElement).not.toBe(firstContainer)
      fireEvent.click(end)
      expect(voiceSessionStore.getSnapshot()).toBeUndefined()
    } finally {
      openWindow.mockRestore()
      frame.remove()
      nextFrame.remove()
      delete document.documentElement.dataset.theme
      localStorage.removeItem('goodbuddy.voice-assistant-window')
    }
  })

  it('shows the assistant only while it is on and has a voice service, or is running', async () => {
    window.goodbuddy = { ...window.goodbuddy, voiceAssistant: {} as VoiceAssistantApi }
    settings.providers['minicpm-o-4.5'].gatewayUrl = ''
    await loadVoiceSettings()
    const button = (enabled: boolean): React.JSX.Element =>
      <VoiceAssistantButton applicationSettings={{ voiceAssistantEnabled: enabled } as ApplicationSettings} onToggle={vi.fn()} />
    const shown = (): boolean => screen.queryByRole('button', { name: '语音助手' }) !== null
    const { rerender } = render(button(true))
    await act(async () => {})
    expect(shown()).toBe(false)
    await act(() => saveVoiceSettings({ providers: { 'minicpm-o-4.5': { gatewayUrl: 'ws://10.0.0.2:8765' } } }))
    expect(shown()).toBe(true)
    rerender(button(false))
    expect(shown()).toBe(false)

    // A running session can always be ended from here.
    await act(() => startVoiceSession(async () => 'assistant', notify, true))
    expect(shown()).toBe(true)
    act(() => endVoiceSession(false))
    rerender(button(true))
    await act(() => saveVoiceSettings({ providers: { 'minicpm-o-4.5': { gatewayUrl: '' } } }))
    expect(shown()).toBe(false)
  })

  it('tells where the icon is only when a settings change makes it appear', async () => {
    window.goodbuddy = { ...window.goodbuddy, voiceAssistant: {} as VoiceAssistantApi }
    await loadVoiceSettings()
    const onNotify = vi.fn()
    const button = (enabled?: boolean): React.JSX.Element => (
      <VoiceAssistantButton
        applicationSettings={enabled === undefined ? undefined : { voiceAssistantEnabled: enabled } as ApplicationSettings}
        onNotify={onNotify}
        onToggle={vi.fn()}
      />
    )
    const { rerender } = render(button())
    await act(async () => {})
    rerender(button(true))
    expect(screen.getByRole('button', { name: '语音助手' })).toBeInTheDocument()
    expect(onNotify).not.toHaveBeenCalled()

    rerender(button(false))
    expect(onNotify).not.toHaveBeenCalled()
    rerender(button(true))
    expect(onNotify).toHaveBeenCalledExactlyOnceWith({ tone: 'success', message: '语音助手已可用，点击窗口右上角的耳机图标开始' })

    await act(() => saveVoiceSettings({ providers: { 'minicpm-o-4.5': { gatewayUrl: '' } } }))
    expect(onNotify).toHaveBeenCalledOnce()
    await act(() => saveVoiceSettings({ providers: { 'minicpm-o-4.5': { gatewayUrl: 'ws://10.0.0.2:8765' } } }))
    expect(onNotify).toHaveBeenCalledTimes(2)
  })

  it('releases the microphone when the user ends the session while it connects', async () => {
    let connected!: (value: { model: string }) => void
    api.start.mockReturnValue(new Promise((resolve) => { connected = resolve }))
    const starting = startVoiceSession(async () => 'conversation-1', notify)
    await vi.waitFor(() => expect(api.start).toHaveBeenCalled())
    endVoiceSession(true)
    connected({ model: 'late' })
    await starting
    expect(audio.close).toHaveBeenCalledOnce()
    expect(audio.startCapture).not.toHaveBeenCalled()
    expect(voiceSessionStore.getSnapshot()).toBeUndefined()

    let opened!: (value: VoiceAudio) => void
    vi.mocked(openVoiceAudio).mockReturnValue(new Promise((resolve) => { opened = resolve }))
    const second = startVoiceSession(async () => 'conversation-1', notify)
    await vi.waitFor(() => expect(openVoiceAudio).toHaveBeenCalledTimes(2))
    endVoiceSession(true)
    opened(audio as unknown as VoiceAudio)
    await second
    expect(audio.close).toHaveBeenCalledTimes(2)
    expect(api.start).toHaveBeenCalledOnce()
    expect(notify).not.toHaveBeenCalled()
  })

  it('reports why a session could not start or was ended', async () => {
    vi.mocked(openVoiceAudio).mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'))
    await startVoiceSession(async () => 'conversation-1', notify)
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({
      tone: 'error', message: '麦克风权限被拒绝，请在系统隐私设置中允许 GoodBuddy 使用麦克风'
    }))

    api.start.mockRejectedValueOnce(new Error("Error invoking remote method 'realtime-voice:start': Error: 连接失败"))
    await startVoiceSession(async () => 'conversation-1', notify)
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'error', message: '连接失败' }))
    expect(audio.close).toHaveBeenCalledOnce()

    api.start.mockClear()
    await startVoiceSession(async () => 'conversation-1', notify)
    notify.mockClear()
    emit({ type: 'ended', sessionId: sessionId(), reason: 'locked' })
    expect(audio.close).toHaveBeenCalledTimes(2)
    // Shown when the user is back, not while nobody can see it.
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    fireEvent(document, new Event('visibilitychange', { bubbles: true }))
    expect(notify).not.toHaveBeenCalled()
    visibility.mockRestore()
    fireEvent(document, new Event('visibilitychange', { bubbles: true }))
    fireEvent.focus(window)
    expect(notify).toHaveBeenCalledOnce()
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'info', message: '屏幕已锁定，实时对话已结束' }))

    api.start.mockClear()
    await startVoiceSession(async () => 'conversation-1', notify)
    vi.mocked(openVoiceAudio).mock.lastCall![0].onMicrophoneLost()
    expect(api.stop).toHaveBeenLastCalledWith(sessionId(), false)
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ message: '麦克风已断开，实时对话已结束' }))
    expect(voiceSessionStore.getSnapshot()).toBeUndefined()
  })
})
