import type { AgentEvent } from '../../shared/contracts'
import {
  realtimeVoiceStartDelayMs,
  type RealtimeVoiceEndReason,
  type RealtimeVoiceEvent,
  type RealtimeVoiceNotice,
  type RealtimeVoicePhase,
  type RealtimeVoiceSettings
} from '../../shared/realtime-voice-contracts'
import { SpeakableTextSplitter, type SpeakablePiece } from './speakable-text'
import type { VoiceAgentProvider, VoiceGatewayEvent } from './voice-gateway-client'

type Utterance = {
  id: number
  text: string
  /** The sentences in it, each with its end offset in `text`. */
  pieces: Array<SpeakablePiece & { spokenEnd: number }>
  /** When playback of the first audio starts; unset before any audio arrived. */
  startsAt?: number
  audioMs: number
  generated: boolean
}

/** News about handed-out work, told to the user when nobody is speaking. */
export type VoiceTaskNotice = {
  /** Shown in the conversation. */
  summary: string
  /** Only for the model that tells the user. */
  detail: string
}

/** One user utterance, or a batch of task notices, and the Agent run that answers it. */
export class VoiceTurn {
  queueItemId?: string
  /** Set once agentRun took over the queue item. */
  run?: { messageId?: string; abort(): void }
  /** The user moved on; a run that still starts must stop at once. */
  discarded = false
  ended = false
  spoke = false
  /** Offset in the answer up to which the user heard complete sentences. */
  heardEnd = 0
  readonly answer = new SpeakableTextSplitter()
  readonly questions = new Set<string>()
  readonly inFlight = new Map<number, Utterance>()
  pending: Array<SpeakablePiece & { id?: number }> = []

  constructor(
    readonly prompt: string,
    /** What the user heard of the answer they interrupted with this turn. */
    readonly interrupted?: string,
    readonly notices?: readonly VoiceTaskNotice[]
  ) {}

  get unheard(): boolean {
    return !this.ended || this.pending.length > 0 || this.inFlight.size > 0
  }
}

export type VoiceSessionHost = {
  emit(event: RealtimeVoiceEvent): void
  enqueue(turn: VoiceTurn): Promise<void>
  /** False when the item was already handed to a run. */
  remove(turn: VoiceTurn): Promise<boolean>
  /** Later requests see only this part of the answer. */
  setHeard(messageId: string, heard: string): void
  /** Receives a complete provider-native tool request. */
  onToolCall?(call: { callId: string; name: string; input: unknown }): void
}

// The gateway reads one utterance while the next one waits, so speech has no gaps.
const MAX_GENERATING = 2
const MERGED_LENGTH = 60
const OPUS_PACKET_MS = 20

/** Owns turn-taking and playback for one continuous voice conversation. */
export class VoiceAgentSession {
  private turn?: VoiceTurn
  // The next native reply can start before playback of the previous one ends.
  private readonly nativeReplies: VoiceTurn[] = []
  private phase?: RealtimeVoicePhase
  private closed = false
  private nextUtteranceId = 1
  /** When the audio sent so far finishes playing. */
  private playbackEnd = 0
  /** Measured on every complete utterance; the start value fits Chinese speech. */
  private charactersPerMs = 0.005
  /** Gateway turns whose transcript is still to come. */
  private readonly openTurns = new Set<number>()
  private speakingTurn?: number
  private transcript = ''
  private submissions: Promise<void> = Promise.resolve()
  private submitting = 0
  private notices: VoiceTaskNotice[] = []

  constructor(
    readonly id: string,
    readonly conversationId: string,
    /** Fixed for the whole session; later changes apply to the next one. */
    readonly settings: Pick<RealtimeVoiceSettings, 'speakReplies' | 'bargeIn'> & { voice: string },
    private readonly gateway: VoiceAgentProvider,
    private readonly host: VoiceSessionHost
  ) {
    this.update()
  }

  sendAudio(pcm: Uint8Array): void {
    if (this.closed) return
    // Silence instead of nothing: the gateway needs it to notice the end of a turn.
    const ignored = !this.settings.bargeIn && this.phase === 'speaking'
    this.gateway.sendAudio(ignored ? new Uint8Array(pcm.byteLength) : pcm)
  }

  onGatewayEvent(event: VoiceGatewayEvent): void {
    if (this.closed) return
    switch (event.type) {
      case 'speech-start':
        this.openTurns.add(event.turn)
        this.speakingTurn = event.turn
        this.silence()
        break
      case 'speech-end':
        this.speakingTurn = undefined
        break
      case 'transcript':
        if (this.gateway.agentDriven) this.beginNativeTurn(event.text)
        else this.finishListening(event.turn, event.text)
        break
      case 'answer':
        // Native FC emits spoken text without an input transcript.
        if (this.gateway.agentDriven && (!this.turn || this.turn.ended)) this.beginNativeTurn('')
        this.appendNativeAnswer(event.delta)
        break
      case 'agent-done':
        this.finishNativeTurn(event.cancelled)
        break
      case 'tool-call':
        this.host.onToolCall?.(event)
        break
      case 'audio': {
        const utterance = this.turn?.inFlight.get(event.id)
        if (!utterance) return
        const now = performance.now()
        if (this.playbackEnd < now) this.playbackEnd = now + realtimeVoiceStartDelayMs
        utterance.startsAt ??= this.playbackEnd
        const duration = countPackets(event.data) * OPUS_PACKET_MS
        utterance.audioMs += duration
        this.playbackEnd += duration
        this.host.emit({ type: 'audio', sessionId: this.id, utteranceId: event.id, opus: event.data })
        break
      }
      case 'audio-pcm': {
        if (!this.settings.speakReplies) return
        if (!this.turn && this.gateway.agentDriven) this.beginNativeTurn('')
        const utterance = this.ensureNativeUtterance(event.id)
        if (!utterance) return
        const now = performance.now()
        if (this.playbackEnd < now) this.playbackEnd = now + realtimeVoiceStartDelayMs
        utterance.startsAt ??= this.playbackEnd
        utterance.audioMs += event.data.byteLength / (4 * 24)
        this.playbackEnd += event.data.byteLength / (4 * 24)
        this.host.emit({ type: 'audio-pcm', sessionId: this.id, utteranceId: event.id, pcm: event.data })
        break
      }
      case 'speak-done':
        this.finishUtterance(event.id)
        break
      case 'error':
        this.notice({ kind: 'error', message: event.message })
        if (event.turn !== undefined) this.finishListening(event.turn, '')
        if (event.id !== undefined) this.finishUtterance(event.id)
        break
    }
    this.update()
  }

  announce(notice: VoiceTaskNotice): void {
    if (this.closed) return
    this.notices.push(notice)
    this.update()
  }

  /** The renderer finished playing an utterance. */
  onPlayed(utteranceId: number): void {
    if (this.closed) return
    if (this.gateway.agentDriven) {
      const owner = this.nativeReplies.find(reply => reply.inFlight.has(utteranceId))
      if (!owner?.inFlight.delete(utteranceId)) return
      this.commitNativeReplies()
      this.update()
      return
    }
    const turn = this.turn
    if (!turn) return
    // The report can arrive just after an interruption put the sentences back.
    const pieces = turn.inFlight.get(utteranceId)?.pieces ??
      turn.pending.filter((piece) => piece.id === utteranceId)
    if (pieces.length === 0) return
    if (pieces.length) turn.heardEnd = Math.max(turn.heardEnd, pieces.at(-1)!.end)
    turn.inFlight.delete(utteranceId)
    turn.pending = turn.pending.filter((piece) => piece.id !== utteranceId)
    this.update()
  }

  /** The on-screen button: ends the answer as if the user had spoken over it. */
  stopAnswer(): void {
    const turn = this.turn
    if (this.closed || !turn) return
    if (this.gateway.agentDriven) {
      this.gateway.cancel()
      this.host.emit({ type: 'flush', sessionId: this.id })
      this.nativeReplies.length = 0
      this.turn = undefined
      this.playbackEnd = 0
      this.update()
      return
    }
    this.silence()
    if (turn.run) this.interrupt(turn)
    else if (!turn.discarded) {
      turn.discarded = true
      void this.host.remove(turn)
    }
    this.turn = undefined
    this.update()
  }

  onAgentEvent(turn: VoiceTurn, event: AgentEvent): void {
    if (this.closed || turn !== this.turn || turn.discarded) return
    if (event.type === 'text') {
      this.host.emit({ type: 'answer', sessionId: this.id, delta: event.delta })
      this.read(turn, turn.answer.push(event.delta))
    } else if (event.type === 'tool') {
      // What follows a tool call is a new paragraph.
      this.host.emit({ type: 'answer', sessionId: this.id, delta: '\n\n' })
      this.read(turn, turn.answer.flush())
    }
    else if (event.type === 'question') {
      this.read(turn, turn.answer.flush())
      turn.questions.add(event.questionId)
      this.notice({ kind: 'answer-on-screen' })
    } else if (event.type === 'question-resolved') turn.questions.delete(event.questionId)
    else return
    this.update()
  }

  onQuestionAnswered(questionId: string): void {
    if (this.closed || !this.turn?.questions.delete(questionId)) return
    this.update()
  }

  onRunEnded(turn: VoiceTurn, outcome: { cancelled: boolean; error?: string }): void {
    turn.ended = true
    turn.questions.clear()
    if (this.closed || turn !== this.turn || turn.discarded) return
    if (outcome.cancelled) {
      // Stopped on screen: the user does not want to hear the rest either.
      this.silence()
      turn.pending = []
    } else {
      this.read(turn, turn.answer.flush())
      if (outcome.error) this.notice({ kind: 'error', message: outcome.error })
      else if (this.settings.speakReplies && !turn.spoke && turn.pending.length === 0) this.notice({ kind: 'nothing-to-speak' })
    }
    this.update()
  }

  /** The queue item left the queue without a run; `failure` is absent when the user removed it. */
  onTurnDropped(turn: VoiceTurn, failure?: { error?: string }): void {
    if (this.closed || turn !== this.turn || turn.discarded) return
    this.turn = undefined
    if (failure) {
      const message = turn.notices ? '任务结果没有播报成功，请在对应的对话中查看' : '这句话没有发送成功，请再说一次'
      this.notice({ kind: 'error', message: failure.error ? `${message}：${failure.error}` : message })
    }
    this.update()
  }

  close(reason: RealtimeVoiceEndReason, cancelRun: boolean, message?: string): void {
    if (this.closed) return
    this.closed = true
    this.gateway.close()
    const turn = this.turn
    if (turn && cancelRun && !turn.ended) {
      turn.discarded = true
      if (turn.run) turn.run.abort()
      else if (turn.queueItemId) void this.host.remove(turn)
    }
    this.host.emit({ type: 'ended', sessionId: this.id, reason, message })
  }

  private read(turn: VoiceTurn, pieces: SpeakablePiece[]): void {
    if (this.settings.speakReplies) turn.pending.push(...pieces)
  }

  private finishListening(gatewayTurn: number, text: string): void {
    this.openTurns.delete(gatewayTurn)
    if (this.speakingTurn === gatewayTurn) this.speakingTurn = undefined
    this.transcript = [this.transcript, text].filter(Boolean).join('\n')
    // The user is already talking again: submit everything as one turn.
    if (this.openTurns.size > 0 || !this.transcript) return
    const transcript = this.transcript
    this.transcript = ''
    if (this.turn?.questions.size) {
      this.notice({ kind: 'answer-on-screen' })
      return
    }
    const previous = this.turn
    const interrupted = previous && this.interrupt(previous)
    // Later speech waits for the queue item of this one before replacing it.
    this.enqueueSubmission(() => this.submit(transcript, previous, interrupted))
  }

  /** A 5.5 Realtime Agent owns the response, so the transcript starts a local turn. */
  private beginNativeTurn(text: string): void {
    if (this.closed) return
    this.turn = new VoiceTurn(text)
    this.nativeReplies.push(this.turn)
    this.host.emit({ type: 'turn', sessionId: this.id, prompt: text })
    this.update()
  }

  private appendNativeAnswer(delta: string): void {
    const turn = this.turn
    if (this.closed || !turn || turn.discarded || !delta) return
    this.host.emit({ type: 'answer', sessionId: this.id, delta })
    turn.answer.push(delta)
    this.update()
  }

  private ensureNativeUtterance(id: number): Utterance | undefined {
    const turn = this.turn
    if (!turn || turn.discarded) return undefined
    let utterance = turn.inFlight.get(id)
    if (!utterance) {
      // Native PCM has no reliable word offsets; acknowledge the whole reply.
      utterance = { id, text: '', pieces: [], audioMs: 0, generated: false }
      turn.inFlight.set(id, utterance)
      turn.spoke = true
    }
    return utterance
  }

  private finishNativeTurn(cancelled: boolean): void {
    const turn = this.turn
    if (!turn || turn.ended) return
    turn.ended = true
    // The provider already ended this reply. Cancelling again could mute its successor.
    turn.discarded = cancelled
    this.commitNativeReplies()
    this.update()
  }

  private commitNativeReplies(): void {
    while (this.nativeReplies.length) {
      const reply = this.nativeReplies[0]!
      if (!reply.ended || reply.inFlight.size) return
      this.nativeReplies.shift()
      const text = reply.answer.text.trim()
      if (!reply.discarded && text && (!this.settings.speakReplies || reply.spoke)) {
        this.host.emit({ type: 'native-answer-complete', sessionId: this.id, text })
      }
    }
  }

  private enqueueSubmission(submit: () => Promise<void>): void {
    this.submitting += 1
    this.submissions = this.submissions.then(submit).finally(() => {
      this.submitting -= 1
      this.update()
    })
  }

  /** Tells all waiting notices at once, when the user is silent and heard the last answer. */
  private announceNext(): void {
    if (this.notices.length === 0 || this.submitting > 0 || this.currentPhase() !== 'listening') return
    this.enqueueSubmission(async () => {
      // The user started to speak meanwhile; the notices wait for the next pause.
      if (this.closed || this.currentPhase() !== 'listening') return
      const notices = this.notices.splice(0)
      await this.begin(new VoiceTurn(notices.map(({ summary }) => `任务通知：${summary}`).join('\n'), undefined, notices))
    })
  }

  /** Ends the previous answer and returns the part the user heard, if it was read aloud. */
  private interrupt(turn: VoiceTurn): string | undefined {
    if (turn.discarded || !turn.run || !turn.unheard) return undefined
    turn.discarded = true
    turn.pending = []
    if (!turn.ended) turn.run.abort()
    if (!this.settings.speakReplies) return undefined
    const heard = turn.answer.text.slice(0, turn.heardEnd).trimEnd()
    if (turn.run.messageId) this.host.setHeard(turn.run.messageId, heard)
    return heard
  }

  private async submit(text: string, previous: VoiceTurn | undefined, interrupted: string | undefined): Promise<void> {
    if (this.closed) return
    let prompt = text
    let heard = interrupted
    const waiting = this.turn
    if (waiting && !waiting.run && !waiting.discarded) {
      // The previous words did not reach the Agent yet, so send both together.
      // If a run is just taking the item, it stops when it sees the flag.
      waiting.discarded = true
      const removed = await this.host.remove(waiting)
      if (waiting.notices) this.notices.unshift(...waiting.notices)
      else if (removed) {
        prompt = `${waiting.prompt}\n${text}`
        heard = waiting.interrupted
      }
    } else if (waiting && waiting !== previous) {
      heard = this.interrupt(waiting)
    }
    if (this.closed) return
    await this.begin(new VoiceTurn(prompt, heard))
  }

  private async begin(turn: VoiceTurn): Promise<void> {
    this.turn = turn
    this.host.emit({ type: 'turn', sessionId: this.id, prompt: turn.prompt })
    this.update()
    try {
      await this.host.enqueue(turn)
      // The session ended while the item was being stored.
      if (turn.discarded) await this.host.remove(turn)
    } catch (error) {
      if (this.closed || this.turn !== turn) return
      this.turn = undefined
      this.notice({ kind: 'error', message: error instanceof Error ? error.message : '语音消息发送失败' })
      this.update()
    }
  }

  /** Stops playback but keeps the sentences not fully heard, in case nobody actually spoke. */
  private silence(): void {
    const turn = this.turn
    if (!turn?.inFlight.size) return
    this.gateway.cancel()
    this.host.emit({ type: 'flush', sessionId: this.id })
    const unheard: VoiceTurn['pending'] = []
    for (const utterance of turn.inFlight.values()) {
      const heard = this.charactersHeard(utterance)
      for (const { text, end, spokenEnd } of utterance.pieces) {
        if (spokenEnd <= heard) turn.heardEnd = Math.max(turn.heardEnd, end)
        else unheard.push({ id: utterance.id, text, end })
      }
    }
    turn.pending = [...unheard, ...turn.pending]
    turn.inFlight.clear()
    this.playbackEnd = 0
  }

  private charactersHeard({ startsAt, audioMs, generated, text }: Utterance): number {
    if (startsAt === undefined) return 0
    const played = Math.min(audioMs, Math.max(0, performance.now() - startsAt))
    return played * (generated && audioMs > 0 ? text.length / audioMs : this.charactersPerMs)
  }

  private finishUtterance(id: number): void {
    const utterance = this.turn?.inFlight.get(id)
    if (!utterance || utterance.generated) return
    utterance.generated = true
    if (utterance.audioMs > 0) this.charactersPerMs = utterance.text.length / utterance.audioMs
    this.host.emit({ type: 'utterance-end', sessionId: this.id, utteranceId: id })
  }

  private speakNext(): void {
    const turn = this.turn
    if (!turn || turn.discarded || this.openTurns.size > 0) return
    while (
      turn.pending.length > 0 &&
      [...turn.inFlight.values()].filter((utterance) => !utterance.generated).length < MAX_GENERATING
    ) {
      const first = turn.pending.shift()!
      let { text } = first
      const pieces: Utterance['pieces'] = [{ ...first, spokenEnd: text.length }]
      while (turn.pending[0] && text.length + turn.pending[0].text.length <= MERGED_LENGTH) {
        const next = turn.pending.shift()!
        text += (/\p{P}$/u.test(text) ? ' ' : '。') + next.text
        pieces.push({ ...next, spokenEnd: text.length })
      }
      const id = this.nextUtteranceId++
      turn.inFlight.set(id, { id, text, pieces, audioMs: 0, generated: false })
      turn.spoke = true
      this.gateway.speak(id, text, this.settings.voice)
    }
  }

  private update(): void {
    if (this.closed) return
    this.speakNext()
    this.announceNext()
    const phase = this.currentPhase()
    if (phase === this.phase) return
    this.phase = phase
    this.host.emit({ type: 'phase', sessionId: this.id, phase })
  }

  private currentPhase(): RealtimeVoicePhase {
    const { turn } = this
    if (this.speakingTurn !== undefined) return 'hearing'
    if (this.openTurns.size > 0) return 'transcribing'
    if (!turn) return 'listening'
    if (this.nativeReplies.some(reply => reply.inFlight.size > 0)) return 'speaking'
    if ([...turn.inFlight.values()].some((utterance) => utterance.startsAt !== undefined)) return 'speaking'
    if (turn.questions.size > 0) return 'waiting-answer'
    return turn.unheard ? 'thinking' : 'listening'
  }

  private notice(notice: RealtimeVoiceNotice): void {
    this.host.emit({ type: 'notice', sessionId: this.id, notice })
  }
}

/** @deprecated Use VoiceAgentSession. Kept for the existing 4.5 voice plumbing. */
export { VoiceAgentSession as VoiceSession }

/** Each Opus packet has a little-endian 16-bit length in front. */
function countPackets(opus: Uint8Array): number {
  const view = new DataView(opus.buffer, opus.byteOffset, opus.byteLength)
  let count = 0
  for (let offset = 0; offset < opus.byteLength; offset += 2 + view.getUint16(offset, true)) count += 1
  return count
}
