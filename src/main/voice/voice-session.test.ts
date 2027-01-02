import { describe, expect, it, vi } from 'vitest'
import type { RealtimeVoiceEvent } from '../../shared/realtime-voice-contracts'
import { VoiceAgentSession, type VoiceSessionHost } from './voice-session'
import type { VoiceAgentProvider, VoiceGatewayEvent } from './voice-gateway-client'

const sessionId = '00000000-0000-4000-8000-000000000001'
const conversationId = '00000000-0000-4000-8000-000000000002'

function fixture(speakReplies = true) {
  const events: RealtimeVoiceEvent[] = []
  const toolCalls: unknown[] = []
  const gateway: VoiceAgentProvider = {
    model: 'MiniCPM-o 5.5',
    voices: [],
    agentDriven: true,
    transcribeEarly: vi.fn(),
    setTurnEndSilence: vi.fn(),
    sendAudio: vi.fn(),
    speak: vi.fn(),
    cancel: vi.fn(),
    close: vi.fn()
  }
  const host: VoiceSessionHost = {
    emit: (event) => events.push(event),
    enqueue: vi.fn(async () => undefined),
    remove: vi.fn(async () => true),
    setHeard: vi.fn(),
    onToolCall: (call) => toolCalls.push({ callId: call.callId, name: call.name, input: call.input })
  }
  const session = new VoiceAgentSession(sessionId, conversationId, { speakReplies, bargeIn: true, voice: '' }, gateway, host)
  return { events, gateway, host, session, toolCalls }
}

function event<T extends VoiceGatewayEvent['type']>(type: T, value: Omit<Extract<VoiceGatewayEvent, { type: T }>, 'type'>): VoiceGatewayEvent {
  return { type, ...value } as unknown as VoiceGatewayEvent
}

describe('VoiceAgentSession native provider path', () => {
  it('commits overlapping replies once in order, never committing interrupted playback', () => {
    const { events, session } = fixture()
    const saved = () => events.filter(e => e.type === 'native-answer-complete').map(e => e.text)
    for (const id of [1, 2, 3]) {
      session.onGatewayEvent({ type: 'answer', delta: `回答${id}` })
      session.onGatewayEvent({ type: 'audio-pcm', id, data: new Uint8Array(96) })
      session.onGatewayEvent({ type: 'speak-done', id, cancelled: false })
      session.onGatewayEvent({ type: 'agent-done', cancelled: false })
    }
    session.onPlayed(2)
    expect(saved()).toEqual([])
    session.onPlayed(1)
    session.onPlayed(1)
    session.stopAnswer()
    session.onPlayed(3)
    expect(saved()).toEqual(['回答1', '回答2'])
  })

  it('skips missing speech and waits for every packet even when playback precedes EOS', () => {
    const { events, gateway, session } = fixture()
    const packet = (id: number) => {
      session.onGatewayEvent({ type: 'audio-pcm', id, data: new Uint8Array(96) })
      session.onGatewayEvent({ type: 'speak-done', id, cancelled: false })
    }
    session.onGatewayEvent({ type: 'answer', delta: '缺少尾音' })
    packet(1)
    session.onGatewayEvent({ type: 'agent-done', cancelled: true })
    session.onGatewayEvent({ type: 'answer', delta: '下一条' })
    packet(2)
    packet(3)
    session.onPlayed(1)
    session.onPlayed(2)
    session.onGatewayEvent({ type: 'agent-done', cancelled: false })
    expect(events.some(e => e.type === 'native-answer-complete')).toBe(false)
    session.onPlayed(3)
    expect(events.filter(e => e.type === 'native-answer-complete').map(e => e.text)).toEqual(['下一条'])
    expect(gateway.cancel).not.toHaveBeenCalled()
  })

  it('commits a complete text-only reply but not a disconnected fragment', () => {
    const { events, session } = fixture(false)
    session.onGatewayEvent({ type: 'answer', delta: '三加四' })
    session.onGatewayEvent({ type: 'answer', delta: '等于七。' })
    session.onGatewayEvent({ type: 'agent-done', cancelled: false })
    session.onGatewayEvent({ type: 'agent-done', cancelled: false })
    session.onGatewayEvent({ type: 'answer', delta: '半句' })
    session.close('failed', false)
    expect(events.filter(e => e.type === 'native-answer-complete')).toEqual([
      { type: 'native-answer-complete', sessionId, text: '三加四等于七。' }
    ])
  })

  it('does not re-speak native text and plays provider PCM directly', () => {
    const { events, gateway, session } = fixture()
    session.onGatewayEvent(event('transcript', { turn: 1, text: '查一下状态', audioMs: 1, computeMs: 1 }))
    session.onGatewayEvent(event('answer', { delta: '已经完成。' }))
    session.onGatewayEvent(event('audio-pcm', { id: 8, data: new Uint8Array(24 * 4) }))
    session.onGatewayEvent(event('agent-done', { cancelled: false }))
    session.onGatewayEvent(event('speak-done', { id: 8, cancelled: false }))

    expect(gateway.speak).not.toHaveBeenCalled()
    expect(events).toContainEqual({ type: 'audio-pcm', sessionId, utteranceId: 8, pcm: new Uint8Array(24 * 4) })
    expect(events).toContainEqual({ type: 'utterance-end', sessionId, utteranceId: 8 })
  })

  it('forwards a complete native tool request to the session host', () => {
    const { session, toolCalls } = fixture()
    session.onGatewayEvent(event('transcript', { turn: 1, text: '读一下文件', audioMs: 1, computeMs: 1 }))
    session.onGatewayEvent(event('tool-call', { callId: 'call-1', name: 'workspace_read_text', input: { path: 'README.md' } }))
    expect(toolCalls).toEqual([{ callId: 'call-1', name: 'workspace_read_text', input: { path: 'README.md' } }])
  })
})
