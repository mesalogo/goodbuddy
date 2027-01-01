import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { connectVoiceGateway, type VoiceGateway } from './voice-gateway-client'

class FakeSocket extends EventTarget {
  static readonly CLOSED = 3
  static readonly all: FakeSocket[] = []
  readyState = 1
  bufferedAmount = 0
  close = vi.fn()
  send = vi.fn()

  constructor() {
    super()
    FakeSocket.all.push(this)
  }

  ready(): void {
    this.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'ready', model: 'm', inputRate: 16000, outputRate: 24000 })
    }))
  }

  closed(): void {
    this.readyState = FakeSocket.CLOSED
    this.dispatchEvent(new Event('close'))
  }
}

const connect = (): Promise<VoiceGateway> =>
  connectVoiceGateway('ws://gateway', { onEvent: vi.fn(), onLost: vi.fn() })

async function open(): Promise<{ gateway: VoiceGateway; socket: FakeSocket }> {
  const connecting = connect()
  await vi.advanceTimersByTimeAsync(0)
  const socket = FakeSocket.all.at(-1)!
  socket.ready()
  return { gateway: await connecting, socket }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', FakeSocket)
  FakeSocket.all.length = 0
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('connects again only after the previous connection has closed', async () => {
  const { gateway, socket } = await open()
  gateway.close()
  const next = connect()
  await vi.advanceTimersByTimeAsync(100)
  expect(FakeSocket.all).toHaveLength(1)

  socket.closed()
  await vi.advanceTimersByTimeAsync(0)
  expect(FakeSocket.all).toHaveLength(2)
  FakeSocket.all[1]!.ready()
  await expect(next).resolves.toMatchObject({ model: 'm' })
})

it('asks for early transcription only when told to', async () => {
  const { gateway, socket } = await open()
  expect(socket.send).not.toHaveBeenCalled()
  gateway.transcribeEarly()
  expect(socket.send).toHaveBeenCalledExactlyOnceWith('{"type":"transcribe-early"}')
  gateway.setTurnEndSilence(1500)
  expect(socket.send).toHaveBeenLastCalledWith('{"type":"turn-end-silence","ms":1500}')
  gateway.close()
  socket.closed()
})

it('survives a stalled link and reports a dead one', async () => {
  const onLost = vi.fn()
  const connecting = connectVoiceGateway('ws://gateway', { onEvent: vi.fn(), onLost })
  await vi.advanceTimersByTimeAsync(0)
  const socket = FakeSocket.all.at(-1)!
  socket.ready()
  const gateway = await connecting

  socket.bufferedAmount = 7 * 32_000
  gateway.sendAudio(new Uint8Array(2))
  expect(socket.send).toHaveBeenCalledOnce()
  expect(onLost).not.toHaveBeenCalled()

  socket.bufferedAmount = 16 * 32_000
  gateway.sendAudio(new Uint8Array(2))
  expect(socket.send).toHaveBeenCalledOnce()
  expect(onLost).toHaveBeenCalledOnce()
  socket.closed()
})

it('does not wait forever for a dead connection, nor for one the gateway closed', async () => {
  const { gateway } = await open()
  gateway.close()
  void connect()
  await vi.advanceTimersByTimeAsync(2_000)
  expect(FakeSocket.all).toHaveLength(2)

  FakeSocket.all[1]!.ready()
  FakeSocket.all[1]!.closed()
  void connect()
  await vi.advanceTimersByTimeAsync(0)
  expect(FakeSocket.all).toHaveLength(3)
  FakeSocket.all[2]!.ready()
})
