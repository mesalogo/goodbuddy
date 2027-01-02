import { z } from 'zod'
import { realtimeVoiceInputRate, realtimeVoiceOutputRate } from '../../shared/realtime-voice-contracts'

const gatewayMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('ready'),
    model: z.string(),
    inputRate: z.literal(realtimeVoiceInputRate),
    outputRate: z.literal(realtimeVoiceOutputRate),
    /** Absent on gateways that only have one voice. */
    voices: z.array(z.string()).default([])
  }),
  z.object({ type: z.literal('speech-start'), turn: z.number() }),
  z.object({ type: z.literal('speech-end'), turn: z.number() }),
  z.object({
    type: z.literal('transcript'),
    turn: z.number(),
    text: z.string(),
    audioMs: z.number(),
    computeMs: z.number()
  }),
  z.object({ type: z.literal('speak-done'), id: z.number(), cancelled: z.boolean() }),
  z.object({
    type: z.literal('error'),
    message: z.string(),
    /** Set when transcribing this turn failed; no transcript follows. */
    turn: z.number().optional(),
    /** Set when reading this utterance failed; no speak-done follows. */
    id: z.number().optional()
  })
])

export type VoiceGatewayEvent =
  | Exclude<z.infer<typeof gatewayMessageSchema>, { type: 'ready' }>
  /** Opus packets, or PCM16 when speak asked for it. */
  | { type: 'audio'; id: number; data: Uint8Array }
  /** Native provider audio: little-endian mono float32 PCM. */
  | { type: 'audio-pcm'; id: number; data: Uint8Array }
  /** Text produced directly by a model-native realtime Agent. */
  | { type: 'answer'; delta: string }
  /** The model-native Agent finished its current response. */
  | { type: 'agent-done'; cancelled: boolean }
  /** One complete tool request emitted by a model-native Agent. */
  | { type: 'tool-call'; callId: string; name: string; input: unknown }

export type VoiceGatewayHandlers = {
  onEvent(event: VoiceGatewayEvent): void
  /** Not called after close(). */
  onLost(message: string): void
}

export type VoiceGateway = {
  readonly model: string
  readonly voices: string[]
  /** 5.5 owns the Agent loop; no external queue/runtime turn is needed. */
  readonly agentDriven?: boolean
  /** Transcribes at every pause; each turn still has one transcript. Older gateways ignore it. */
  transcribeEarly(): void
  /** A pause this long ends a turn. Older gateways ignore it and use 0.7 s. */
  setTurnEndSilence(ms: number): void
  sendAudio(pcm: Uint8Array): void
  /** An empty voice means the default one. */
  speak(id: number, text: string, voice: string, format?: 'pcm'): void
  /** Stops every running and queued utterance. */
  cancel(): void
  /** Sends a completed provider-native tool result back into the same session. */
  sendToolResult?(callId: string, result: unknown): void
  close(): void
}

/** Small provider contract shared by the 4.5 and 5.5 voice implementations. */
export type VoiceAgentProvider = VoiceGateway

const CONNECT_TIMEOUT_MS = 10_000
const CLOSE_TIMEOUT_MS = 2_000
// Microphone audio flows all the time, so a dead link shows up as a growing
// send buffer long before TCP reports it. This is about 15 s of audio: lossy
// links were seen to stall for 7 s and recover, and the gateway gives up after 20 s.
const MAX_BUFFERED_BYTES = 480_000
const lostMessage = '与语音服务的连接已断开'
const unreachableMessage = '无法连接语音服务，请检查网关地址和网络'

/** A plain request, so it also works while the gateway serves a session. */
export async function listGatewayVoices(gatewayUrl: string): Promise<string[]> {
  const url = new URL(gatewayUrl)
  url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:'
  url.pathname = url.pathname.replace(/\/?$/, '/voices')
  let response: Response
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS) })
  } catch (error) {
    throw new Error(unreachableMessage, { cause: error })
  }
  const voices = z.array(z.string()).min(1).safeParse(response.ok ? await response.json().catch(() => undefined) : undefined)
  if (!voices.success) throw new Error('语音服务没有提供音色列表，请更新网关')
  return voices.data
}

// The gateway serves one session and refuses the next until it saw the last one close.
let released = Promise.resolve()

function closeSocket(socket: WebSocket): void {
  if (socket.readyState === WebSocket.CLOSED) return
  released = new Promise((resolve) => {
    // A dead link never confirms the close.
    const timeout = setTimeout(resolve, CLOSE_TIMEOUT_MS)
    socket.addEventListener('close', () => {
      clearTimeout(timeout)
      resolve()
    }, { once: true })
  })
  socket.close()
}

export async function connectVoiceGateway(
  url: string,
  handlers: VoiceGatewayHandlers,
  signal?: AbortSignal
): Promise<VoiceGateway> {
  await released
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const socket = new WebSocket(url)
    socket.binaryType = 'arraybuffer'
    let state: 'connecting' | 'open' | 'closed' = 'connecting'

    const end = (message: string): void => {
      if (state === 'closed') return
      const wasOpen = state === 'open'
      state = 'closed'
      clearTimeout(timeout)
      signal?.removeEventListener('abort', aborted)
      closeSocket(socket)
      if (wasOpen) handlers.onLost(message)
      else reject(new Error(message))
    }
    const aborted = (): void => end('已取消连接语音服务')
    const timeout = setTimeout(() => end('连接语音服务超时，请检查网关地址和网络'), CONNECT_TIMEOUT_MS)
    signal?.addEventListener('abort', aborted, { once: true })

    const send = (data: string | Uint8Array<ArrayBuffer>): void => {
      if (state !== 'open') return
      if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
        end(lostMessage)
        return
      }
      socket.send(data)
    }

    socket.addEventListener('error', () =>
      end(state === 'open' ? lostMessage : unreachableMessage))
    socket.addEventListener('close', () =>
      end(state === 'open' ? lostMessage : '语音服务拒绝了连接'))
    socket.addEventListener('message', (event) => {
      const data = event.data as string | ArrayBuffer
      if (state === 'closed') return
      if (typeof data !== 'string') {
        handlers.onEvent({ type: 'audio', id: new DataView(data).getUint32(0, true), data: new Uint8Array(data.slice(4)) })
        return
      }
      let message: z.infer<typeof gatewayMessageSchema>
      try {
        message = gatewayMessageSchema.parse(JSON.parse(data))
      } catch {
        end('语音服务返回了无法识别的消息，请确认网关版本')
        return
      }
      if (message.type === 'ready') {
        state = 'open'
        clearTimeout(timeout)
        signal?.removeEventListener('abort', aborted)
        resolve({
          model: message.model,
          voices: message.voices,
          transcribeEarly: () => send(JSON.stringify({ type: 'transcribe-early' })),
          setTurnEndSilence: (ms) => send(JSON.stringify({ type: 'turn-end-silence', ms })),
          sendAudio: (pcm) => send(new Uint8Array(pcm)),
          speak: (id, text, voice, format) => send(JSON.stringify({ type: 'speak', id, text, voice, format })),
          cancel: () => send(JSON.stringify({ type: 'cancel' })),
          close: () => {
            state = 'closed'
            closeSocket(socket)
          }
        })
      } else if (state === 'connecting') {
        // The gateway serves one session and explains why it refuses another.
        end(message.type === 'error' ? message.message : '语音服务未就绪')
      } else {
        handlers.onEvent(message)
      }
    })
  })
}
