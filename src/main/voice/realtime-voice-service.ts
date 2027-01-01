import type { AgentEvent } from '../../shared/contracts'
import {
  realtimeVoiceProviderModels,
  selectedVoiceProvider,
  type RealtimeVoiceEndReason,
  type RealtimeVoiceEvent,
  type RealtimeVoiceSettings,
  type RealtimeVoiceStart,
  type RealtimeVoiceTestStep
} from '../../shared/realtime-voice-contracts'
import type { AgentRuntimeSelection } from '../../shared/runtime-selection-contracts'
import type { RealtimeVoiceSettingsStore } from './realtime-voice-settings-store'
import { synthesizeSample, testVoiceGateway } from './voice-gateway-test'
import { connectVoiceGateway, listGatewayVoices } from './voice-gateway-client'
import { VoiceSession, type VoiceTaskNotice, type VoiceTurn } from './voice-session'

export type RealtimeVoiceHost = {
  send(event: RealtimeVoiceEvent): void
  isExecuting(conversationId: string): boolean
  enqueue(conversationId: string, prompt: string): Promise<string>
  /** Removes a waiting item; false when a run is already taking it. */
  removeQueueItem(queueItemId: string): Promise<boolean>
  testRuntime(): Promise<Omit<RealtimeVoiceTestStep, 'id'>>
}

export type VoiceRun = {
  onEvent(event: AgentEvent): void
  onEnded(outcome: { cancelled: boolean; error?: string }): void
}

/** The options together with the settings of the selected provider. */
type ActiveVoiceSettings = Pick<RealtimeVoiceSettings, 'provider' | 'speakReplies' | 'bargeIn' | 'earlyTranscription' | 'turnEndSilenceMs'> &
  ReturnType<typeof selectedVoiceProvider>

const transcriptInstruction = 'This is a live voice conversation. The user message is an automatic speech transcript and may contain recognition errors, especially in names and code identifiers; infer what was meant and ask briefly when it matters.'
const speechInstruction = 'Your reply is read aloud. Lead with the conclusion and normally stop after one to three sentences; say more only when the user asks for detail. Use short conversational sentences in the user\'s language, and avoid headings, tables and long lists. Put code in fenced blocks, which are shown on screen and not read.'

const interruptedMarker = '[The user interrupted here and did not hear the rest of this response.]'

/** Owns the only live voice conversation and connects it to Agent runs. */
export class RealtimeVoiceService {
  private host?: RealtimeVoiceHost
  private active?: { id: string; connecting: AbortController; session?: VoiceSession }
  private runtimeSelection?: { sessionId: string; value: AgentRuntimeSelection | undefined }
  // Entries outlive their session: a run may still take an item after it ended.
  private readonly turns = new Map<string, { session: VoiceSession; turn: VoiceTurn }>()
  private readonly heard = new Map<string, string>()
  /** The conversation of the running session, or undefined after it ended. */
  onSessionChanged?: (conversationId: string | undefined) => void

  constructor(readonly settings: RealtimeVoiceSettingsStore) {}

  bind(host: RealtimeVoiceHost): void {
    this.host = host
  }

  async start({ sessionId, conversationId }: RealtimeVoiceStart): Promise<{ model: string }> {
    const host = this.requireHost()
    if (host.isExecuting(conversationId)) throw new Error('当前对话正在执行，请等它完成后再开始实时对话')
    const active = this.claimGateway(sessionId)
    try {
      const settings = await this.requireSettings()
      const gateway = await connectVoiceGateway(settings.gatewayUrl, {
        onEvent: (event) => active.session?.onGatewayEvent(event),
        onLost: (message) => this.end(active.id, 'failed', false, message)
      }, active.connecting.signal)
      if (this.active !== active) {
        gateway.close()
        throw new Error('实时对话已取消')
      }
      if (settings.speakReplies && settings.voice && !gateway.voices.includes(settings.voice)) {
        gateway.close()
        throw new Error(`语音服务上没有音色“${settings.voice}”，请在“商店 → 语音助手 → 设置 → 模型设置”中重新选择`)
      }
      if (settings.earlyTranscription) gateway.transcribeEarly()
      gateway.setTurnEndSilence(settings.turnEndSilenceMs)
      const session = new VoiceSession(sessionId, conversationId, settings, gateway, {
        emit: (event) => host.send(event),
        enqueue: async (turn) => {
          turn.queueItemId = await host.enqueue(conversationId, turn.prompt)
          this.turns.set(turn.queueItemId, { session, turn })
        },
        remove: async (turn) => {
          if (!turn.queueItemId || !(await host.removeQueueItem(turn.queueItemId))) return false
          this.turns.delete(turn.queueItemId)
          return true
        },
        setHeard: (messageId, heard) => {
          this.heard.set(messageId, heard ? `${heard}\n\n${interruptedMarker}` : interruptedMarker)
        }
      })
      active.session = session
      this.onSessionChanged?.(conversationId)
      return { model: gateway.model }
    } catch (error) {
      if (this.active === active) this.active = undefined
      throw error
    }
  }

  /** Ends the named session, or whichever is active when no id is given. */
  end(sessionId: string | undefined, reason: RealtimeVoiceEndReason, cancelRun: boolean, message?: string): void {
    const active = this.active
    if (!active || (sessionId !== undefined && active.id !== sessionId)) return
    this.active = undefined
    active.connecting.abort()
    active.session?.close(reason, cancelRun, message)
    if (active.session) this.onSessionChanged?.(undefined)
  }

  sendAudio(sessionId: string, pcm: Uint8Array): void {
    if (this.active?.id === sessionId) this.active.session?.sendAudio(pcm)
  }

  reportPlayed(sessionId: string, utteranceId: number): void {
    if (this.active?.id === sessionId) this.active.session?.onPlayed(utteranceId)
  }

  interrupt(sessionId: string): void {
    if (this.active?.id === sessionId) this.active.session?.stopAnswer()
  }

  /** Dropped unless a session with that conversation is running. */
  announce(conversationId: string, notice: VoiceTaskNotice): void {
    const session = this.active?.session
    if (session?.conversationId === conversationId) session.announce(notice)
  }

  test(): Promise<RealtimeVoiceTestStep[]> {
    const host = this.requireHost()
    return this.probe(({ gatewayUrl, provider, voice }, signal) =>
      testVoiceGateway(gatewayUrl, realtimeVoiceProviderModels[provider], voice, signal, () => host.testRuntime()))
  }

  previewVoice(voice: string): Promise<Uint8Array> {
    return this.probe(({ gatewayUrl }, signal) => synthesizeSample(gatewayUrl, voice, signal))
  }

  async listVoices(): Promise<string[]> {
    return listGatewayVoices((await this.requireSettings()).gatewayUrl)
  }

  /** Extra instructions for a run that answers speech; undefined for typed messages. */
  instructionFor(queueItemId: string | undefined): string | undefined {
    const entry = queueItemId ? this.turns.get(queueItemId) : undefined
    if (!entry) return undefined
    const { session, turn } = entry
    if (turn.notices) return session.settings.speakReplies ? speechInstruction : undefined
    return session.settings.speakReplies ? `${transcriptInstruction} ${speechInstruction}` : transcriptInstruction
  }

  /**
   * The prompt for a run, with the task notices to tell, or after a note on where the user
   * interrupted the previous answer.
   * Agent Runtimes with their own transcript still hold the full answer, and models
   * overlook the note in the system instructions.
   */
  promptFor(queueItemId: string | undefined, prompt: string): string {
    const turn = queueItemId ? this.turns.get(queueItemId)?.turn : undefined
    if (turn?.notices) {
      return `[Automatic task notice, not from the user. Tell them briefly what happened and do nothing else.]\n\n${turn.notices.map(({ detail }) => detail).join('\n\n')}`
    }
    const interrupted = turn?.interrupted
    if (interrupted === undefined) return prompt
    return `[Playback note, not from the user: they interrupted your previous reply while it was read aloud. ${interrupted
      ? `They heard it only up to about: ${JSON.stringify(interrupted.slice(-200))}. That is where you stopped`
      : 'They heard at most part of its first sentence'}; they do not know the rest, even though it is in the transcript.]\n\n${prompt}`
  }

  /** A session keeps the runtime of its first turn, whatever is selected later. */
  pinRuntimeSelection(
    queueItemId: string | undefined,
    selection: AgentRuntimeSelection | undefined
  ): AgentRuntimeSelection | undefined {
    const entry = queueItemId ? this.turns.get(queueItemId) : undefined
    if (!entry) return selection
    if (this.runtimeSelection?.sessionId !== entry.session.id) {
      this.runtimeSelection = { sessionId: entry.session.id, value: selection }
    }
    return this.runtimeSelection.value
  }

  /** Called when a run took the queue item over. */
  claimRun(queueItemId: string | undefined, messageId: string | undefined, abort: () => void): VoiceRun | undefined {
    const entry = queueItemId ? this.turns.get(queueItemId) : undefined
    if (!entry) return undefined
    this.turns.delete(queueItemId!)
    const { session, turn } = entry
    turn.run = { messageId, abort }
    if (turn.discarded) abort()
    return {
      onEvent: (event) => session.onAgentEvent(turn, event),
      onEnded: (outcome) => session.onRunEnded(turn, outcome)
    }
  }

  /** A dispatched item returned to the queue without a run: do not send stale speech later. */
  async onQueueItemReleased(queueItemId: string, error?: string): Promise<void> {
    const entry = this.turns.get(queueItemId)
    if (!entry) return
    this.turns.delete(queueItemId)
    await this.host?.removeQueueItem(queueItemId)
    entry.session.onTurnDropped(entry.turn, { error })
  }

  onQueueItemRemoved(queueItemId: string): void {
    const entry = this.turns.get(queueItemId)
    if (!entry) return
    this.turns.delete(queueItemId)
    entry.session.onTurnDropped(entry.turn)
  }

  onQuestionAnswered(questionId: string): void {
    this.active?.session?.onQuestionAnswered(questionId)
  }

  /** Replaces interrupted answers with the part the user actually heard. */
  withHeardHistory<T extends { history?: Array<{ role: string; content: string }>; historyMessageIds?: string[] }>(
    request: T
  ): T {
    const ids = request.historyMessageIds
    if (!ids?.some((id) => this.heard.has(id))) return request
    return {
      ...request,
      history: request.history?.map((message, index) => {
        const heard = this.heard.get(ids[index]!)
        return heard === undefined ? message : { ...message, content: heard }
      })
    }
  }

  reset(): void {
    this.end(undefined, 'user', true)
    this.turns.clear()
    this.heard.clear()
  }

  /** Uses the gateway briefly without a conversation. */
  private async probe<T>(run: (settings: ActiveVoiceSettings, signal: AbortSignal) => Promise<T>): Promise<T> {
    const active = this.claimGateway('probe')
    try {
      return await run(await this.requireSettings(), active.connecting.signal)
    } finally {
      if (this.active === active) this.active = undefined
    }
  }

  private claimGateway(id: string): NonNullable<RealtimeVoiceService['active']> {
    if (this.active) throw new Error(this.active.id === 'probe' ? '正在测试或试听语音服务，请稍候' : '已有进行中的实时对话')
    this.active = { id, connecting: new AbortController() }
    return this.active
  }

  private async requireSettings(): Promise<ActiveVoiceSettings> {
    const { providers, ...options } = await this.settings.get()
    const settings = { ...options, ...selectedVoiceProvider({ provider: options.provider, providers }) }
    if (!settings.gatewayUrl) throw new Error('请先在“商店 → 语音助手 → 设置 → 模型设置”中填写语音服务地址')
    return settings
  }

  private requireHost(): RealtimeVoiceHost {
    if (!this.host) throw new Error('实时对话服务尚未就绪')
    return this.host
  }
}
