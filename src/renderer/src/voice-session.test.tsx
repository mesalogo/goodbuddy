import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  RealtimeVoiceApi,
  RealtimeVoiceEvent,
  RealtimeVoiceSettings,
  RealtimeVoiceSettingsUpdate
} from '../../shared/realtime-voice-contracts'
import type { VoiceAssistantApi } from '../../shared/voice-assistant-contracts'
import i18n from './i18n'
import { RealtimeVoiceSettingsSection } from './RealtimeVoiceSettingsSection'
import { createVoicePlayer, openVoiceAudio, playPcm, type VoiceAudio } from './voice-audio'
import { VoiceAssistantButton, VoiceSessionBar } from './VoiceSessionBar'
import { endVoiceSession, showVoiceAssistantAction, startVoiceSession, voiceSessionStore } from './voice-session-store'

vi.mock('./voice-audio', async (importOriginal) => ({
  ...await importOriginal<typeof import('./voice-audio')>(),
  openVoiceAudio: vi.fn(),
  playPcm: vi.fn()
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
    settings = { gatewayUrl: 'ws://10.0.0.2:8765', speakReplies: true, voice: '', bargeIn: true }
    api = {
      getSettings: vi.fn(async () => settings),
      updateSettings: vi.fn(async (update: RealtimeVoiceSettingsUpdate) => settings = { ...settings, ...update }),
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
      <VoiceAssistantButton onToggle={toggle} />
      <VoiceSessionBar onOpenConversation={open} visibleConversationId="other" />
    </>)
    const button = screen.getByRole('button', { name: '语音助手' })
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

  it('saves the service address before testing it and lists every step', async () => {
    api.test.mockResolvedValue([
      { id: 'connect', ok: true, detail: 'MiniCPM-o 4.5' },
      { id: 'speak', ok: false, detail: '语音服务响应超时' }
    ])
    render(<RealtimeVoiceSettingsSection onProjectUpdated={vi.fn()} runtimeSettings={undefined} />)
    const input = screen.getByRole('textbox')
    await waitFor(() => expect(input).toHaveValue('ws://10.0.0.2:8765'))

    fireEvent.change(input, { target: { value: 'http://10.0.0.3' } })
    fireEvent.click(screen.getByRole('button', { name: '测试连接' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('ws://')
    expect(api.test).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: 'ws://10.0.0.3:8765' } })
    fireEvent.click(screen.getByRole('button', { name: '测试连接' }))
    expect(await screen.findByText('语音服务响应超时')).toBeInTheDocument()
    expect(api.updateSettings).toHaveBeenCalledWith({ gatewayUrl: 'ws://10.0.0.3:8765' })
    expect(screen.getByLabelText('通过')).toBeInTheDocument()
    expect(screen.getByLabelText('未通过')).toBeInTheDocument()
  })

  it('saves each option on its own and plays the chosen voice', async () => {
    const stop = vi.fn()
    vi.mocked(playPcm).mockReturnValue(stop)
    const { unmount } = render(<RealtimeVoiceSettingsSection onProjectUpdated={vi.fn()} runtimeSettings={undefined} />)
    await screen.findByRole('option', { name: '默认女声' })
    const voice = screen.getByRole('combobox', { name: '音色' })
    expect(voice).toHaveValue('默认女声')
    fireEvent.change(voice, { target: { value: '男声' } })
    await waitFor(() => expect(voice).toHaveValue('男声'))
    expect(api.updateSettings).toHaveBeenLastCalledWith({ voice: '男声' })

    fireEvent.click(screen.getByRole('button', { name: '试听' }))
    expect(await screen.findByRole('button', { name: '停止' })).toBeInTheDocument()
    expect(api.previewVoice).toHaveBeenCalledWith('男声')
    act(() => vi.mocked(playPcm).mock.lastCall![1]())
    fireEvent.click(screen.getByRole('button', { name: '试听' }))
    await screen.findByRole('button', { name: '停止' })

    const bargeIn = screen.getByRole('switch', { name: '朗读时可以插话' })
    fireEvent.click(bargeIn)
    await waitFor(() => expect(bargeIn).not.toBeChecked())
    fireEvent.click(screen.getByRole('switch', { name: '朗读回答' }))
    await waitFor(() => expect(bargeIn).toBeDisabled())
    expect(settings).toEqual({ gatewayUrl: 'ws://10.0.0.2:8765', speakReplies: false, voice: '男声', bargeIn: false })
    stop.mockClear()
    unmount()
    expect(stop).toHaveBeenCalledOnce()
  })

  it('explains a missing voice and a list that could not be read', async () => {
    settings.voice = '旧音色'
    api.listVoices.mockRejectedValueOnce(new Error('无法连接语音服务'))
    render(<RealtimeVoiceSettingsSection onProjectUpdated={vi.fn()} runtimeSettings={undefined} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('无法连接语音服务')
    expect(screen.getByRole('combobox')).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '重新读取' }))
    expect(await screen.findByRole('option', { name: '旧音色（语音服务上没有）' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: '试听' })).toBeDisabled()
  })

  it('reads the voices again once a test reached the service', async () => {
    api.listVoices.mockRejectedValueOnce(new Error('无法连接语音服务'))
    api.test.mockResolvedValue([{ id: 'connect', ok: true, detail: 'MiniCPM-o 4.5' }])
    render(<RealtimeVoiceSettingsSection onProjectUpdated={vi.fn()} runtimeSettings={undefined} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('无法连接语音服务')
    fireEvent.click(screen.getByRole('button', { name: '测试连接' }))
    expect(await screen.findByRole('option', { name: '男声' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
