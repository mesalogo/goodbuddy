import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import { KnowledgeMcpGateway } from '../agent/knowledge-mcp-gateway'
import { RealtimeVoiceService } from './realtime-voice-service'
import { VoiceAssistantService } from './voice-assistant-service'
import { connectMiniCpmRealtime, listMiniCpmVoices, synthesizeMiniCpmSample } from './minicpm-realtime-client'

// Opt in with a mono PCM16 16 kHz WAV asking for the latest conversation title.
const url = process.env.MINICPM_LIVE_URL
const wav = process.env.MINICPM_SEARCH_WAV
it.skipIf(!url)('previews a named voice then requests a text-only reply with no tools', async () => {
  vi.stubGlobal('WebSocket', createRequire(import.meta.url)('ws'))
  try {
    const voices = await listMiniCpmVoices(url!)
    expect(voices.length).toBeGreaterThan(0)
    const sample = await synthesizeMiniCpmSample(url!, voices.at(-1)!, AbortSignal.timeout(60000))
    expect(sample.some(byte => byte !== 0)).toBe(true)
    const events: string[] = []
    let lost = ''
    const client = await connectMiniCpmRealtime(url!, '', {
      onLost(message) { lost = message },
      onEvent(event) { events.push(event.type) }
    }, undefined, { speakReplies: false, preview: true })
    try {
      for (let i = 0; i < 30 && !lost && !events.includes('agent-done'); i++) {
        client.sendAudio(new Uint8Array(32000))
        await sleep(1000)
      }
      expect(lost).toBe('')
      expect(events).toContain('answer')
      expect(events).toContain('agent-done')
      expect(events).not.toContain('audio-pcm')
      expect(events).not.toContain('tool-call')
    } finally { client.close() }
  } finally {
    vi.unstubAllGlobals()
    await sleep(1200)
  }
}, 160000)

it.skipIf(!url || !wav)('streams capture frames through the native service, MCP and playback acknowledgements', async () => {
  const file = await readFile(wav!)
  const start = file.indexOf('data') + 8
  expect(start).toBeGreaterThan(7)
  expect(file.readUInt32LE(24)).toBe(16000)
  const pcm = file.subarray(start, start + file.readUInt32LE(start - 4))
  const service = new RealtimeVoiceService({ get: async () => ({
    provider: 'minicpm-o-5.5', providers: { 'minicpm-o-5.5': { realtimeUrl: url, voice: '', useNativeAgent: true } },
    speakReplies: true, bargeIn: true
  }) } as never)
  const gateway = new KnowledgeMcpGateway({} as never)
  const fixture = { id: '00000000-0000-4000-8000-000000000022', title: '蓝色海洋', updatedAt: Date.now() }
  const assistant = new VoiceAssistantService('', '', {
    listProjects: async () => [],
    listConversationSummaries: async () => [fixture],
    searchConversations: async (query: string) => fixture.title.includes(query) ? [fixture.id] : [],
    getConversation: async (id: string) => id === fixture.id ? { ...fixture, messages: [] } : undefined
  } as never)
  assistant.bind({ statusOf: () => 'idle' } as never)
  const sessionId = 'live'
  const calls: string[] = []
  const lookups: string[] = []
  let answer = ''
  const history: string[] = []
  let samples = 0
  let phase = ''
  let failed = ''
  service.bind({
    isExecuting: () => false, canUseVoiceTools: async () => true,
    createConversation: async () => 'fixture', removeQueueItem: async () => false,
    enqueue: async () => { throw new Error('unexpected external Agent') },
    testRuntime: async () => ({ ok: false, detail: 'not used' }),
    executeVoiceTool: async (_, id, name, input, signal) => {
      calls.push(name)
      if (name !== 'goodbuddy_app_conversation_search' && name !== 'goodbuddy_app_conversation_read') throw new Error('unexpected tool')
      const token = gateway.bindAppTools({ requestId: id, call: (tool, args) => assistant.callTool(tool, args) }, signal)
      try { return await gateway.callAppTool(token, name, input, signal) } finally { gateway.revoke(token) }
    },
    send(event) {
      if (event.type === 'lookup') lookups.push(event.state)
      if (event.type === 'answer') answer += event.delta
      if (event.type === 'native-answer-complete') history.push(event.text)
      if (event.type === 'phase') phase = event.phase
      if (event.type === 'ended') failed = event.message ?? event.reason
      if (event.type === 'audio-pcm') {
        const values = new Float32Array(event.pcm.buffer)
        if (values.some(n => Math.abs(n) > 0.001)) samples += values.length
      }
      if (event.type === 'utterance-end') service.reportPlayed(sessionId, event.utteranceId)
    }
  })
  vi.stubGlobal('WebSocket', createRequire(import.meta.url)('ws'))
  try {
    await service.start({ sessionId, conversationId: 'fixture' })
    for (let i = 0; i < 1800 && !failed; i++) {
      const frame = new Uint8Array(1280)
      frame.set(pcm.subarray(i * 1280, i * 1280 + 1280))
      service.sendAudio(sessionId, frame)
      await sleep(40)
      if (answer.includes('蓝色海洋') && samples && phase === 'listening') break
    }
    console.log({ calls, answer, samples, phase, failed })
    expect(failed).toBe('')
    expect(calls).toContain('goodbuddy_app_conversation_search')
    expect(lookups).toContain('searching')
    expect(lookups).toContain('completed')
    expect(answer).toContain('蓝色海洋')
    expect(history.join('').replace(/\s/g, '')).toEqual(answer.replace(/\s/g, ''))
    expect(samples).toBeGreaterThan(0)
    expect(phase).toBe('listening')
  } finally {
    service.reset()
    vi.unstubAllGlobals()
    await gateway.dispose()
  }
}, 160000)
