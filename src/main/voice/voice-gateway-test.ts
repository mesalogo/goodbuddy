import {
  realtimeVoiceInputRate,
  realtimeVoiceOutputRate,
  type RealtimeVoiceTestStep
} from '../../shared/realtime-voice-contracts'
import { connectVoiceGateway, type VoiceGateway, type VoiceGatewayEvent } from './voice-gateway-client'

const PHRASE = '你好，这是一次语音连接测试。'
const SAMPLE = '你好，很高兴和你聊天。今天想先聊点什么？'
const LONG_PHRASE = '接下来这段话比较长，它会在朗读过程中被主动打断，用来确认语音服务能够及时停止朗读，而不是一直读到最后一个字才停下来。'
const STEP_TIMEOUT_MS = 30_000

type Probe = {
  gateway: VoiceGateway
  /** Runs an action and collects gateway events until one yields a result. */
  until<T>(action: () => void, onEvent: (event: VoiceGatewayEvent) => T | undefined): Promise<T>
  isLost(): boolean
}

async function connectProbe(url: string, signal: AbortSignal): Promise<Probe> {
  let listener: ((event: VoiceGatewayEvent) => void) | undefined
  let fail: ((error: Error) => void) | undefined
  let lost: string | undefined

  const gateway = await connectVoiceGateway(url, {
    onEvent: (event) => listener?.(event),
    onLost: (message) => {
      lost = message
      fail?.(new Error(message))
    }
  }, signal)
  const until = <T>(action: () => void, onEvent: (event: VoiceGatewayEvent) => T | undefined): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const timeout = setTimeout(() => fail?.(new Error('语音服务响应超时')), STEP_TIMEOUT_MS)
      const settle = (): void => {
        clearTimeout(timeout)
        listener = fail = undefined
      }
      fail = (error) => {
        settle()
        reject(error)
      }
      listener = (event) => {
        if (event.type === 'error') {
          fail?.(new Error(event.message))
          return
        }
        const result = onEvent(event)
        if (result === undefined) return
        settle()
        resolve(result)
      }
      if (lost) fail(new Error(lost))
      else action()
    })
  return { gateway, until, isLost: () => lost !== undefined }
}

async function readAloud({ gateway, until }: Probe, text: string, voice: string): Promise<{ pcm: Buffer; firstAudioMs: number }> {
  const audio: Uint8Array[] = []
  const startedAt = Date.now()
  let firstAudioMs: number | undefined
  await until(() => gateway.speak(1, text, voice, 'pcm'), (event) => {
    if (event.type === 'audio') {
      firstAudioMs ??= Date.now() - startedAt
      audio.push(event.data)
    }
    return event.type === 'speak-done' ? true : undefined
  })
  if (firstAudioMs === undefined) throw new Error('语音服务没有返回音频')
  return { pcm: Buffer.concat(audio), firstAudioMs }
}

/** A short sentence in the given voice, as 24 kHz PCM16. */
export async function synthesizeSample(url: string, voice: string, signal: AbortSignal): Promise<Uint8Array> {
  const probe = await connectProbe(url, signal)
  try {
    return (await readAloud(probe, SAMPLE, voice)).pcm
  } finally {
    probe.gateway.close()
  }
}

/** Checks speaking, hearing and interrupting with real audio; nothing reaches a conversation. */
export async function testVoiceGateway(
  url: string,
  /** What the selected provider runs; the address may belong to something else. */
  expectedModel: string,
  voice: string,
  signal: AbortSignal,
  testRuntime: () => Promise<Omit<RealtimeVoiceTestStep, 'id'>>
): Promise<RealtimeVoiceTestStep[]> {
  const steps: RealtimeVoiceTestStep[] = []
  let probe: Probe | undefined
  let pcm: Buffer
  const step = async (id: RealtimeVoiceTestStep['id'], run: () => Promise<string>): Promise<boolean> => {
    try {
      steps.push({ id, ok: true, detail: await run() })
      return true
    } catch (error) {
      steps.push({ id, ok: false, detail: error instanceof Error ? error.message : String(error) })
      return false
    }
  }

  try {
    const passed = await step('connect', async () => {
      probe = await connectProbe(url, signal)
      const { model } = probe.gateway
      if (model !== expectedModel) throw new Error(`此地址运行的是 ${model}，不是所选的 ${expectedModel}`)
      return model
    }) &&
    await step('speak', async () => {
      const speech = await readAloud(probe!, PHRASE, voice)
      pcm = speech.pcm
      return `首声 ${(speech.firstAudioMs / 1000).toFixed(1)} 秒`
    }) &&
    await step('transcribe', async () => {
      const { gateway, until, isLost } = probe!
      const speech = Buffer.concat([toInputRate(pcm), Buffer.alloc(realtimeVoiceInputRate * 2)])
      // Paced, because the client treats a large send buffer as a dead link.
      const send = async (): Promise<void> => {
        const chunk = realtimeVoiceInputRate / 5 * 2
        for (let offset = 0; offset < speech.length && !isLost(); offset += chunk) {
          gateway.sendAudio(speech.subarray(offset, offset + chunk))
          await new Promise((resolve) => setTimeout(resolve, 20))
        }
      }
      const text = await until(() => void send(), (event) => event.type === 'transcript' ? event.text : undefined)
      if (!text) throw new Error('语音服务没有识别出测试语音')
      return `识别结果：${text}`
    }) &&
    await step('interrupt', async () => {
      const { gateway, until } = probe!
      let cancelledAt = 0
      const cancelled = await until(() => gateway.speak(2, LONG_PHRASE, voice), (event) => {
        if (event.type === 'audio' && event.id === 2 && !cancelledAt) {
          cancelledAt = Date.now()
          gateway.cancel()
        }
        return event.type === 'speak-done' && event.id === 2 ? event.cancelled : undefined
      })
      if (!cancelled) throw new Error('朗读没有被打断')
      return `${((Date.now() - cancelledAt) / 1000).toFixed(1)} 秒内停止朗读`
    })
    return passed ? [...steps, { id: 'runtime', ...await testRuntime() }] : steps
  } finally {
    probe?.gateway.close()
  }
}

/** Linear 24 kHz to 16 kHz conversion; enough for a recognition check. */
function toInputRate(pcm: Buffer): Buffer {
  const ratio = realtimeVoiceOutputRate / realtimeVoiceInputRate
  const samples = Math.floor(pcm.length / 2)
  const output = Buffer.alloc(Math.floor(samples / ratio) * 2)
  for (let index = 0; index < output.length / 2; index++) {
    const position = index * ratio
    const left = Math.floor(position)
    const right = Math.min(left + 1, samples - 1)
    const value = pcm.readInt16LE(left * 2) * (1 - (position - left)) + pcm.readInt16LE(right * 2) * (position - left)
    output.writeInt16LE(Math.round(value), index * 2)
  }
  return output
}
