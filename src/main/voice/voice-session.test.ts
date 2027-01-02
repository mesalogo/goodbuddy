import { describe, expect, it, vi } from 'vitest'
import type { RealtimeVoiceEvent } from '../../shared/realtime-voice-contracts'
import { VoiceAgentSession, type VoiceSessionHost } from './voice-session'
import type { VoiceAgentProvider, VoiceGatewayEvent } from './voice-gateway-client'

const sessionId = '00000000-0000-4000-8000-000000000001'
const conversationId = '00000000-0000-4000-8000-000000000002'

function fixture() {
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
  const session = new VoiceAgentSession(sessionId, conversationId, { speakReplies: true, bargeIn: true, voice: '' }, gateway, host)
  return { events, gateway, host, session, toolCalls }
}

function event<T extends VoiceGatewayEvent['type']>(type: T, value: Omit<Extract<VoiceGatewayEvent, { type: T }>, 'type'>): VoiceGatewayEvent {
  return { type, ...value } as unknown as VoiceGatewayEvent
}

describe('VoiceAgentSession native provider path', () => {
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
