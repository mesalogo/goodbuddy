import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { connectMiniCpmRealtime, normalizeMiniCpmRealtimeUrl } from './minicpm-realtime-client'

class FakeSocket extends EventTarget {
  static readonly CLOSED = 3
  static current?: FakeSocket
  readyState = 1
  bufferedAmount = 0
  close = vi.fn()
  send = vi.fn()

  constructor(readonly url: string, readonly protocols: string[]) {
    super()
    FakeSocket.current = this
  }

  message(value: unknown): void {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(value) }))
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', FakeSocket)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('initializes a 5.5 session and maps realtime events to the voice gateway', async () => {
  const events: unknown[] = []
  const connecting = connectMiniCpmRealtime('ws://realtime/v1/realtime', 'default', {
    onEvent: (event) => events.push(event),
    onLost: vi.fn()
  })
  const socket = FakeSocket.current!
  socket.dispatchEvent(new Event('open'))
  expect(socket.protocols).toEqual(['map.realtime'])
  expect(socket.send).not.toHaveBeenCalled()
  socket.message({ type: 'session.queue_done' })
  expect(JSON.parse(socket.send.mock.calls[0]![0])).toMatchObject({
    type: 'session.init',
    payload: { voice: 'default', fc_duplex: true, generate_audio: true, input_mode: 'audio' }
  })
  socket.message({ type: 'session.created' })
  const gateway = await connecting

  gateway.sendAudio(new Uint8Array(16_000 * 2 - 2))
  expect(socket.send).toHaveBeenCalledTimes(1)
  gateway.sendAudio(new Uint8Array([0, 0]))
  const input = JSON.parse(socket.send.mock.calls[1]![0])
  expect(input).toMatchObject({ type: 'input.append', input: { input_id: 'input_000000' } })
  expect(Buffer.from(input.input.audio_base64, 'base64')).toHaveLength(16_000 * 4)
  gateway.speak(7, '你好', 'default', 'pcm')
  expect(socket.send).toHaveBeenCalledTimes(2)
  socket.message({ type: 'response.spoken.delta', unit_index: 7, steps: [{ kind: 'text', text: '你好' }] })
  socket.message({ type: 'response.spoken.end', unit_index: 7, reason: 'turn_eos' })
  socket.message({ type: 'response.unit.committed', unit_index: 7 })
  expect(events).toEqual([{ type: 'answer', delta: '你好' }])
  socket.message({ type: 'response.spoken.delta', unit_index: 7, audio: 'AAAAPw==', sample_rate: 24000 })
  expect(events).toEqual([
    { type: 'answer', delta: '你好' },
    { type: 'audio-pcm', id: 1, data: new Uint8Array([0, 0, 0, 63]) },
    { type: 'speak-done', id: 1, cancelled: false },
    { type: 'agent-done', cancelled: false }
  ])
  gateway.close()
  expect(socket.send).toHaveBeenLastCalledWith('{"type":"session.close"}')
})

it('allows cancellation during queue backoff and never replays an initialized session', async () => {
  const control = new AbortController()
  const handlers = { onEvent: vi.fn(), onLost: vi.fn() }
  const first = connectMiniCpmRealtime('ws://test/v1/realtime', '', handlers, control.signal)
  const busy = { type: 'session.closed', reason: 'local_model_busy' }
  const socket = FakeSocket.current!
  socket.message(busy)
  await Promise.resolve()
  control.abort()
  await expect(first).rejects.toMatchObject({ name: 'AbortError' })
  expect(FakeSocket.current).toBe(socket)
  const second = connectMiniCpmRealtime('ws://test/v1/realtime', '', handlers)
  FakeSocket.current!.message({ type: 'session.queue_done' })
  FakeSocket.current!.message(busy)
  await expect(second).rejects.toThrow('正在使用中')
  expect(handlers.onLost).not.toHaveBeenCalled()
})

it('drops cancelled audio after EOS without muting the next response', async () => {
  const onEvent = vi.fn()
  const connecting = connectMiniCpmRealtime('ws://test/v1/realtime', '', { onEvent, onLost: vi.fn() })
  const socket = FakeSocket.current!
  socket.message({ type: 'session.queue_done' })
  socket.message({ type: 'session.created' })
  const gateway = await connecting
  const text = { type: 'response.spoken.delta', steps: [{ kind: 'text', text: '你好' }] }
  socket.message({ ...text, unit_index: 1 })
  socket.message({ type: 'response.spoken.end', unit_index: 1, reason: 'turn_eos' })
  socket.message({ type: 'session.metrics' })
  gateway.cancel()
  onEvent.mockClear()
  socket.message({ type: 'response.spoken.delta', unit_index: 1, audio: 'AAAAPw==', sample_rate: 24000 })
  socket.message({ ...text, unit_index: 2 })
  expect(onEvent.mock.calls).toEqual([[{ type: 'answer', delta: '你好' }]])
  gateway.close()
})

it('distinguishes an empty final slot from lost speech and isolates late PCM', async () => {
  const events: { type: string }[] = []
  const connecting = connectMiniCpmRealtime('ws://test/v1/realtime', '', {
    onEvent: e => events.push(e), onLost: vi.fn()
  })
  const socket = FakeSocket.current!
  socket.message({ type: 'session.queue_done' })
  socket.message({ type: 'session.created' })
  const gateway = await connecting
  const text = (unit_index: number) => socket.message({ type: 'response.spoken.delta', unit_index, steps: [{ kind: 'text', text: '好' }] })
  const pcm = (unit_index: number) => socket.message({ type: 'response.spoken.delta', unit_index, audio: 'AAAAPw==', sample_rate: 24000 })
  const end = (unit_index: number) => socket.message({ type: 'response.spoken.end', unit_index, reason: 'turn_eos' })
  text(1); pcm(1); end(2)
  text(3); pcm(3); text(4); end(4)
  text(5); pcm(4); end(4); pcm(5); end(5)
  expect(events.filter(e => e.type === 'agent-done')).toEqual([
    { type: 'agent-done', cancelled: false },
    { type: 'agent-done', cancelled: true },
    { type: 'agent-done', cancelled: false }
  ])
  expect(events.filter(e => e.type === 'audio-pcm')).toHaveLength(3)
  gateway.close()
})

it('ends a runaway burst even with distinct valid tool arguments and IDs', async () => {
  const onLost = vi.fn(), onEvent = vi.fn()
  const connecting = connectMiniCpmRealtime('ws://test/v1/realtime', '', { onEvent, onLost }, undefined, { assistantTools: true })
  const socket = FakeSocket.current!
  socket.message({ type: 'session.queue_done' })
  socket.message({ type: 'session.created' })
  await connecting
  for (let limit = 1; limit <= 8; limit++) {
    const tool_call_id = String(limit)
    socket.message({ type: 'response.tool_call.begin', tool_call_id })
    socket.message({ type: 'response.tool_call.done', tool_call_id, call: { name: 'goodbuddy_app_conversation_search', arguments: { limit } } })
  }
  expect(onEvent).toHaveBeenCalledTimes(6)
  expect(onLost).toHaveBeenCalledOnce()
  expect(socket.close).toHaveBeenCalledOnce()
})

it('promotes the old engine URL to the colocated official Realtime gateway', () => {
  expect(normalizeMiniCpmRealtimeUrl('ws://10.7.0.152:19095/backend')).toBe('ws://10.7.0.152:8066/v1/realtime')
  expect(normalizeMiniCpmRealtimeUrl('wss://voice.example/v1/realtime')).toBe('wss://voice.example/v1/realtime')
})

it('accepts only validated final calls, ignoring incremental code and duplicate ids', async () => {
  const events: unknown[] = []
  const connecting = connectMiniCpmRealtime('ws://realtime/v1/realtime', 'default', {
    onEvent: (event) => events.push(event),
    onLost: vi.fn()
  }, undefined, { assistantTools: true })
  const socket = FakeSocket.current!
  socket.dispatchEvent(new Event('open'))
  socket.message({ type: 'session.queue_done' })
  socket.message({ type: 'session.created' })
  const gateway = await connecting
  const name = 'goodbuddy_app_conversation_search'
  socket.message({ type: 'response.tool_call.begin', tool_call_id: 'call-1' })
  socket.message({ type: 'response.tool_call.delta', tool_call_id: 'call-1', steps: [{ kind: 'text', text: 'other()' }] })
  const done = { type: 'response.tool_call.done', tool_call_id: 'call-1', call: { name, arguments: { limit: 1 } } }
  socket.message(done)
  socket.message(done)
  expect(events).toEqual([{ type: 'tool-call', callId: 'call-1', name, input: { limit: 1 } }])
  socket.message({ type: 'response.tool_call.begin', tool_call_id: 'bad' })
  socket.message({ ...done, tool_call_id: 'bad', call: { name, arguments: { limit: 999 } } })
  expect(events.at(-1)).toMatchObject({ type: 'error' })
  gateway.sendToolResult?.('call-1', { text: '内容' })
  expect(JSON.parse(socket.send.mock.calls.at(-1)![0])).toEqual({
    type: 'input.tool_result', tool_call_id: 'call-1', content: '{"text":"内容"}'
  })
  gateway.close()
})

it('reads the official call object and rejects internal step plans safely', async () => {
  const events: unknown[] = []
  const connecting = connectMiniCpmRealtime('ws://realtime/backend', '', {
    onEvent: (event) => events.push(event),
    onLost: vi.fn()
  })
  const socket = FakeSocket.current!
  socket.dispatchEvent(new Event('open'))
  socket.message({ type: 'session.queue_done' })
  socket.message({ type: 'session.created' })
  const gateway = await connecting

  socket.message({ type: 'response.tool_call.begin', tool_call_id: 'tc-1' })
  socket.message({ type: 'response.tool_call.delta', tool_call_id: 'tc-1', steps: [{ kind: 'text', text: 'workspace_read_text(...)' }] })
  socket.message({
    type: 'response.tool_call.done',
    tool_call_id: 'tc-1',
    call: { name: 'workspace_read_text', arguments: '{"path":"README.md"}' }
  })
  expect(events).toContainEqual({
    type: 'error',
    message: '工具不可用或参数无效'
  })
  expect(events).not.toContainEqual(expect.objectContaining({ type: 'tool-call' }))
  gateway.close()
})
