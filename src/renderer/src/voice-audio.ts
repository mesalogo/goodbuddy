import {
  realtimeVoiceInputRate,
  realtimeVoiceOutputRate,
  realtimeVoiceStartDelayMs
} from '../../shared/realtime-voice-contracts'
import captureWorkletUrl from './voice-capture-worklet.js?url&no-inline'

export type VoicePlayer = {
  /** Opus packets, each with a little-endian 16-bit length in front. */
  play: (utteranceId: number, opus: Uint8Array) => void
  /** Little-endian mono float32 PCM at 24 kHz. */
  playFloat32: (utteranceId: number, pcm: Uint8Array) => void
  /** No more audio follows for this utterance. */
  finish: (utteranceId: number) => void
  flush: () => void
  close: () => void
}

// Chromium decodes Opus to 48 kHz; playing at the same rate avoids resampling every packet on its own.
const playbackRate = 48_000
const startDelayFrames = playbackRate * realtimeVoiceStartDelayMs / 1_000

export function createVoicePlayer(
  context: AudioContext,
  onPlayed: (utteranceId: number) => void,
  onError: () => void
): VoicePlayer {
  const utterances = new Map<number, { decoding: number; sources: Set<AudioBufferSourceNode>; finished: boolean }>()
  /** Utterance of every packet in the decoder, which returns one block per packet in order. */
  let decoding: number[] = []
  let nextFrame = 0
  const get = (id: number) => {
    let utterance = utterances.get(id)
    if (!utterance) utterances.set(id, utterance = { decoding: 0, sources: new Set(), finished: false })
    return utterance
  }
  const settle = (id: number): void => {
    const utterance = utterances.get(id)
    if (!utterance?.finished || utterance.decoding > 0 || utterance.sources.size > 0) return
    utterances.delete(id)
    onPlayed(id)
  }
  const schedule = (id: number, audio: AudioData): void => {
    const buffer = context.createBuffer(1, audio.numberOfFrames, audio.sampleRate)
    audio.copyTo(buffer.getChannelData(0), { planeIndex: 0, format: 'f32-planar' })
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(context.destination)
    const utterance = get(id)
    utterance.decoding -= 1
    utterance.sources.add(source)
    source.onended = () => {
      utterance.sources.delete(source)
      settle(id)
    }
    const now = Math.ceil(context.currentTime * playbackRate)
    if (nextFrame < now) nextFrame = now + startDelayFrames
    source.start(nextFrame / playbackRate)
    nextFrame += Math.round(buffer.duration * playbackRate)
  }
  const decoder = new AudioDecoder({
    output: (audio) => {
      const id = decoding.shift()
      if (id !== undefined) schedule(id, audio)
      audio.close()
    },
    error: onError
  })
  const configure = (): void =>
    decoder.configure({ codec: 'opus', sampleRate: realtimeVoiceOutputRate, numberOfChannels: 1 })
  configure()
  return {
    play(id, opus) {
      const view = new DataView(opus.buffer, opus.byteOffset, opus.byteLength)
      for (let offset = 0; offset < opus.byteLength;) {
        const start = offset + 2
        offset = start + view.getUint16(offset, true)
        decoding.push(id)
        get(id).decoding += 1
        // Every Opus packet can be decoded on its own; playback order does not use the timestamp.
        decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: 0, data: opus.slice(start, offset) }))
      }
    },
    playFloat32(id, pcm) {
      const bytes = pcm.byteLength - (pcm.byteLength % Float32Array.BYTES_PER_ELEMENT)
      if (bytes === 0) return
      const values = new Float32Array(pcm.slice(0, bytes).buffer)
      const buffer = context.createBuffer(1, values.length, realtimeVoiceOutputRate)
      buffer.getChannelData(0).set(values)
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(context.destination)
      const utterance = get(id)
      const now = Math.ceil(context.currentTime * playbackRate)
      if (nextFrame < now) nextFrame = now + startDelayFrames
      utterance.sources.add(source)
      source.onended = () => {
        utterance.sources.delete(source)
        settle(id)
      }
      source.start(nextFrame / playbackRate)
      nextFrame += Math.round(buffer.duration * playbackRate)
    },
    finish(id) {
      get(id).finished = true
      settle(id)
    },
    flush() {
      decoder.reset()
      configure()
      decoding = []
      for (const { sources } of utterances.values()) {
        for (const source of sources) {
          source.onended = null
          source.stop()
        }
      }
      utterances.clear()
      nextFrame = 0
    },
    close() {
      if (decoder.state !== 'closed') decoder.close()
    }
  }
}

/** Plays a complete 24 kHz PCM16 recording; the returned function stops it without calling onEnded. */
export function playPcm(pcm: Uint8Array, onEnded: () => void): () => void {
  const context = new AudioContext({ sampleRate: realtimeVoiceOutputRate })
  const samples = new Int16Array(pcm.slice().buffer)
  const buffer = context.createBuffer(1, samples.length, realtimeVoiceOutputRate)
  buffer.getChannelData(0).set(Float32Array.from(samples, (sample) => sample / 32_768))
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  source.onended = onEnded
  source.start()
  return () => {
    source.onended = null
    void context.close()
  }
}

export type VoiceAudio = {
  player: VoicePlayer
  /** Audio captured before this call is dropped. */
  startCapture: () => void
  setMuted: (muted: boolean) => void
  close: () => void
}

/** Opens the microphone and the speaker for one voice conversation. */
export async function openVoiceAudio(handlers: {
  onAudio: (pcm: Uint8Array) => void
  onPlayed: (utteranceId: number) => void
  onMicrophoneLost: () => void
  onPlaybackFailed: () => void
}): Promise<VoiceAudio> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: false
  })
  const contexts: AudioContext[] = []
  let player: VoicePlayer | undefined
  const close = (): void => {
    for (const track of stream.getTracks()) {
      track.onended = null
      track.stop()
    }
    player?.close()
    for (const context of contexts) void context.close().catch(() => undefined)
  }
  try {
    const input = new AudioContext({ sampleRate: realtimeVoiceInputRate })
    contexts.push(input)
    const output = new AudioContext({ sampleRate: playbackRate })
    contexts.push(output)
    await input.audioWorklet.addModule(captureWorkletUrl)
    const capture = new AudioWorkletNode(input, 'voice-capture', { numberOfOutputs: 0 })
    input.createMediaStreamSource(stream).connect(capture)
    for (const track of stream.getAudioTracks()) track.onended = handlers.onMicrophoneLost
    player = createVoicePlayer(output, handlers.onPlayed, handlers.onPlaybackFailed)
    return {
      player,
      startCapture: () => {
        capture.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => handlers.onAudio(new Uint8Array(data))
      },
      // A disabled track yields silence, so speech cut off by muting still ends.
      setMuted: (muted) => {
        for (const track of stream.getAudioTracks()) track.enabled = !muted
      },
      close
    }
  } catch (error) {
    close()
    throw error
  }
}
