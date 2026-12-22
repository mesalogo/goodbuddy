import { mkdir, realpath } from 'node:fs/promises'
import type { UtilityProcess } from 'electron'
import {
  defaultContextCompressionSettings,
  type AgentQuestionAnswer,
  type AgentRuntimeStatus
} from '../../shared/contracts'
import type { ResolvedMcpServer, RuntimeSkillPackage } from '../capabilities/capability-service'
import type { RuntimeInstallationLease } from '../marketplace/runtime-install-manager'
import type { ResolvedModelProfile } from '../runtime-settings-store'
import {
  contextOutputAndSafetyTokens,
  getEffectiveContextTriggerTokens
} from '../../shared/context-window'
import type { KnowledgeMcpGateway } from './knowledge-mcp-gateway'
import {
  piHostCommand,
  piHostMessageSchema,
  type PiHostCommand,
  type PiHostEvent,
  type PiHostMcpServer,
  type PiHostMessage,
  type PiHostModel
} from './pi-host-protocol'
import { PI_NATIVE_TOOLS } from './pi-host-constants'
import { PiModelForwarder } from './pi-model-forwarder'
import { promptWithUntrustedConversationHistory } from './runtime-conversation-history'
import type { AgentExecutionRequest, AgentRuntime, RuntimeEvent } from './runtime'

const STARTUP_TIMEOUT_MS = 60_000
const CANCEL_TIMEOUT_MS = 10_000
const DEFAULT_CONTEXT_WINDOW = 128_000
const DEFAULT_MAX_TOKENS = 16_384
const KNOWLEDGE_MCP_NAME = 'goodbuddy'
const CUSTOM_MCP_NAME = 'goodbuddy_mcp'
const HOST_EXITED = 'Pi Host 意外退出'
/** Same wording as OpenCode: Pi keeps the cancelled turn in its live transcript. */
const INTERRUPTION_NOTICE =
  '[The user interrupted the previous turn before it finished. Its request may be incomplete; answer the new message below and do not resume or re-answer the interrupted request unless asked.]'

/** What the live Pi session of a conversation has already seen. */
type LiveSession = {
  workspace: string
  /** GoodBuddy history ids sent with the last request; the next request must still contain them. */
  historyIds: readonly string[]
  /** Every GoodBuddy message id the session has seen, including the last turn's user and reply ids. */
  knownIds: Set<string>
  interrupted: boolean
}

/**
 * The live session can continue only when GoodBuddy's history still contains what it
 * saw and adds nothing it did not see (for example turns answered by another Runtime
 * after a switch). Requests without message ids keep the session.
 */
function sessionMatchesHistory(session: LiveSession, historyIds: readonly string[] | undefined): boolean {
  if (!historyIds) return true
  const incoming = new Set(historyIds)
  return historyIds.every((id) => session.knownIds.has(id)) && session.historyIds.every((id) => incoming.has(id))
}

export type PiHostFork = (
  modulePath: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; serviceName: string; stdio: ['ignore', 'ignore', 'pipe'] }
) => UtilityProcess

export type PiRuntimeOptions = {
  profile: ResolvedModelProfile
  defaultWorkspace: string
  /** Built Host bootstrap (out/main/pi-host-bootstrap.js). */
  hostPath: string
  agentDir: string
  environment: () => NodeJS.ProcessEnv
  fork: PiHostFork
  terminate?: (utility: UtilityProcess) => void
  acquireInstallation: () => Promise<RuntimeInstallationLease>
  /** Reports install state without starting the Host. */
  inspectInstallation: () => Promise<{ available: boolean; detail: string }>
  fetch: typeof fetch
  skillPackages?: RuntimeSkillPackage[]
  mcpServers?: ResolvedMcpServer[]
  knowledgeGateway?: KnowledgeMcpGateway
  /** GoodBuddy's compression trigger; Pi compacts natively at the same point. */
  compactionTriggerTokens?: number
}

/**
 * Pi compacts once context > contextWindow - reserveTokens, and reserveTokens is
 * used for nothing else. Turn GoodBuddy's threshold into that reserve.
 */
export function piCompactionReserveTokens(
  contextWindow: number,
  triggerTokens: number | undefined
): number | undefined {
  if (triggerTokens === undefined) return undefined
  return contextWindow - getEffectiveContextTriggerTokens({ triggerTokens, contextWindowTokens: contextWindow })
}

/**
 * Context window Pi is told about. Pi caps each request's max_tokens at the room
 * left in this window, so a guessed window smaller than the real one cuts every
 * reply short once the conversation outgrows it. Without a configured window
 * GoodBuddy treats its compression threshold as the limit; Pi gets that plus
 * the output budget, so it compacts at the threshold with full output room.
 */
export function piContextWindow(
  profile: Pick<ResolvedModelProfile, 'contextWindowTokens'>,
  maxTokens: number,
  triggerTokens: number | undefined
): number {
  if (profile.contextWindowTokens !== undefined) return profile.contextWindowTokens
  const threshold = triggerTokens ?? defaultContextCompressionSettings.triggerTokens
  return threshold + maxTokens + contextOutputAndSafetyTokens
}

type HostState = {
  utility: UtilityProcess
  lease: RuntimeInstallationLease
  piVersion: string
  exited: Promise<void>
}

type ActiveRun = {
  queue: PiHostMessage[]
  wake?: () => void
  questions: Set<string>
  /** Completed Pi compactions in this run. */
  compactions?: number
}

const piTools = PI_NATIVE_TOOLS

function cancelledError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('Pi 请求已取消', 'AbortError')
}

type PiHostLaunchOptions = Pick<PiRuntimeOptions, 'hostPath' | 'agentDir' | 'environment' | 'fork' | 'terminate'> & {
  bundlePath: string
  model: PiHostModel
  compactionReserveTokens?: number
  signal: AbortSignal
}

/** Starts a Pi Host and waits until it has loaded the bundle and registered the model. */
export async function launchPiHost(
  options: PiHostLaunchOptions
): Promise<{ utility: UtilityProcess; piVersion: string; exited: Promise<void> }> {
  await mkdir(options.agentDir, { recursive: true })
  const child = options.fork(options.hostPath, [], {
    cwd: options.agentDir,
    env: options.environment(),
    serviceName: 'GoodBuddy Pi Host',
    stdio: ['ignore', 'ignore', 'pipe']
  })
  let stderr = ''
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = `${stderr}${chunk.toString('utf8')}`.slice(-2_000)
  })
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
  try {
    const ready = await new Promise<Extract<PiHostMessage, { type: 'ready' }>>((resolve, reject) => {
      const finish = (error?: Error, message?: Extract<PiHostMessage, { type: 'ready' }>): void => {
        clearTimeout(timer)
        options.signal.removeEventListener('abort', onAbort)
        child.removeListener('message', onMessage)
        child.removeListener('exit', onExit)
        if (error) reject(error)
        else resolve(message!)
      }
      const timer = setTimeout(() => finish(new Error('Pi Host 启动超时')), STARTUP_TIMEOUT_MS)
      const onAbort = (): void => finish(new Error('Pi Host 启动已取消'))
      const onExit = (code: number): void =>
        finish(new Error(`Pi Host 启动前退出（code ${code}）${stderr ? `：${stderr.trim().slice(-300)}` : ''}`))
      const onMessage = (raw: unknown): void => {
        const parsed = piHostMessageSchema.safeParse(raw)
        if (!parsed.success) return
        if (parsed.data.type === 'ready') finish(undefined, parsed.data)
        else if (parsed.data.type === 'fatal') finish(new Error(`Pi Host 启动失败：${parsed.data.message.split('\n')[0]}`))
      }
      if (options.signal.aborted) return onAbort()
      options.signal.addEventListener('abort', onAbort, { once: true })
      child.on('message', onMessage)
      child.once('exit', onExit)
      child.postMessage(piHostCommand({
        type: 'start',
        bundlePath: options.bundlePath,
        agentDir: options.agentDir,
        tools: piTools,
        model: options.model,
        ...(options.compactionReserveTokens !== undefined
          ? { compactionReserveTokens: options.compactionReserveTokens }
          : {})
      }))
    })
    return { utility: child, piVersion: ready.piVersion, exited }
  } catch (error) {
    if (options.terminate) options.terminate(child)
    else child.kill()
    throw error
  }
}

/** Install self-check: loads the package in a Host without contacting any model. */
export async function checkPiInstallation(
  options: Omit<PiHostLaunchOptions, 'model'>
): Promise<void> {
  const host = await launchPiHost({
    ...options,
    model: {
      api: 'openai-completions',
      baseUrl: 'http://127.0.0.1:9/v1',
      apiKey: 'self-check',
      modelId: 'self-check',
      name: 'self-check',
      supportsImageInput: false,
      contextWindow: DEFAULT_CONTEXT_WINDOW,
      maxTokens: DEFAULT_MAX_TOKENS
    }
  })
  host.utility.postMessage(piHostCommand({ type: 'shutdown' }))
  const exited = await Promise.race([
    host.exited.then(() => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3_000))
  ])
  if (!exited) {
    if (options.terminate) options.terminate(host.utility)
    else host.utility.kill()
  }
}

/**
 * Pi coding agent installed from the Runtime marketplace. One Host process per
 * model connection; each GoodBuddy conversation owns one in-memory Pi session.
 * Pi only provides its native capabilities: no Todo, subagent or ask-user tools are added.
 */
export class PiRuntime implements AgentRuntime {
  readonly runtimeId = 'pi' as const
  readonly requiresToolApproval = false
  readonly supportsToolExecution = true
  readonly supportsScopedDataTools = true
  readonly consumesTrustedInstructions = false
  readonly #options: PiRuntimeOptions
  readonly #forwarder: PiModelForwarder
  /** Conversation id -> its live Pi session. */
  readonly #sessions = new Map<string, LiveSession>()
  readonly #tails = new Map<string, Promise<void>>()
  readonly #runs = new Map<string, ActiveRun>()
  readonly #questionOwners = new Map<string, string>()
  #host?: Promise<HostState>
  #disposed = false

  constructor(options: PiRuntimeOptions) {
    this.#options = options
    this.#forwarder = new PiModelForwarder(options.profile, options.fetch)
  }

  get hasRetainedSessions(): boolean {
    return this.#sessions.size > 0 || this.#runs.size > 0
  }

  async getStatus(): Promise<AgentRuntimeStatus> {
    const installation = await this.#options.inspectInstallation()
    const host = this.#host ? await this.#host.catch(() => undefined) : undefined
    return {
      id: 'pi',
      label: 'Pi',
      available: installation.available && !this.#disposed,
      supportsToolExecution: true,
      detail: host ? `Pi ${host.piVersion} · 当前用户权限` : installation.detail
    }
  }

  async testConnection(): Promise<AgentRuntimeStatus> {
    try {
      const host = await this.#ensureHost(AbortSignal.timeout(STARTUP_TIMEOUT_MS))
      return { id: 'pi', label: 'Pi', available: true, supportsToolExecution: true, detail: `Pi ${host.piVersion} · 当前用户权限` }
    } catch (error) {
      return { id: 'pi', label: 'Pi', available: false, supportsToolExecution: true, detail: error instanceof Error ? error.message : 'Pi 不可用' }
    }
  }

  #ensureHost(signal: AbortSignal): Promise<HostState> {
    if (this.#disposed) return Promise.reject(new Error('Pi Runtime 已关闭'))
    this.#host ??= this.#startHost(signal).catch((error: unknown) => {
      this.#host = undefined
      throw error
    })
    return this.#host
  }

  async #startHost(signal: AbortSignal): Promise<HostState> {
    const lease = await this.#options.acquireInstallation()
    try {
      const endpoint = await this.#forwarder.endpoint()
      const profile = this.#options.profile
      const maxTokens = profile.maximumOutputTokens ?? DEFAULT_MAX_TOKENS
      const contextWindow = piContextWindow(profile, maxTokens, this.#options.compactionTriggerTokens)
      const compactionReserveTokens = piCompactionReserveTokens(
        contextWindow,
        this.#options.compactionTriggerTokens
      )
      const launched = await launchPiHost({
        ...this.#options,
        bundlePath: lease.entryPath,
        signal,
        ...(compactionReserveTokens !== undefined ? { compactionReserveTokens } : {}),
        model: {
          ...endpoint,
          modelId: profile.modelName,
          name: profile.name || profile.modelName,
          supportsImageInput: profile.supportsImageInput === true,
          contextWindow,
          maxTokens
        }
      })
      const state: HostState = { ...launched, lease }
      launched.utility.on('message', (raw: unknown) => this.#dispatch(raw))
      void launched.exited.then(() => this.#hostExited(state))
      return state
    } catch (error) {
      lease.release()
      throw error
    }
  }

  #post(utility: UtilityProcess, command: PiHostCommand): void {
    utility.postMessage(piHostCommand(command))
  }

  #terminate(utility: UtilityProcess): void {
    if (this.#options.terminate) this.#options.terminate(utility)
    else utility.kill()
  }

  #hostExited(state: HostState): void {
    state.lease.release()
    void this.#host?.then((current) => {
      if (current !== state) return
      this.#host = undefined
      this.#sessions.clear()
      for (const [requestId, run] of this.#runs) {
        run.queue.push({ protocol: 'goodbuddy-pi-host', version: 1, type: 'settled', requestId, stopReason: 'error', error: HOST_EXITED })
        run.wake?.()
      }
    }, () => undefined)
  }

  #dispatch(raw: unknown): void {
    const parsed = piHostMessageSchema.safeParse(raw)
    if (!parsed.success || !('requestId' in parsed.data)) return
    const run = this.#runs.get(parsed.data.requestId)
    if (!run) return
    run.queue.push(parsed.data)
    run.wake?.()
  }

  async #lockConversation(conversationId: string, signal: AbortSignal): Promise<() => void> {
    const previous = this.#tails.get(conversationId) ?? Promise.resolve()
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const tail = previous.then(() => gate)
    this.#tails.set(conversationId, tail)
    const done = (): void => {
      release()
      if (this.#tails.get(conversationId) === tail) this.#tails.delete(conversationId)
    }
    let onAbort: (() => void) | undefined
    try {
      await Promise.race([
        previous,
        new Promise<never>((_resolve, reject) => {
          onAbort = () => reject(cancelledError(signal))
          if (signal.aborted) onAbort()
          signal.addEventListener('abort', onAbort, { once: true })
        })
      ])
      return done
    } catch (error) {
      done()
      throw error
    } finally {
      if (onAbort) signal.removeEventListener('abort', onAbort)
    }
  }

  #mcpServers(request: AgentExecutionRequest, signal: AbortSignal): { servers: PiHostMcpServer[]; tokens: string[] } {
    const gateway = this.#options.knowledgeGateway
    const endpoint = gateway?.getEndpoint()
    if (!gateway || !endpoint) return { servers: [], tokens: [] }
    const servers: PiHostMcpServer[] = []
    const tokens: string[] = []
    const knowledgeToken = request.imageToolBinding
      ? gateway.bindImageTool(request.imageToolBinding, signal, request.knowledgeCapabilityToken)
      : request.knowledgeCapabilityToken
    if (knowledgeToken) {
      servers.push({ name: KNOWLEDGE_MCP_NAME, url: endpoint, headers: { Authorization: `Bearer ${knowledgeToken}` } })
    }
    if (this.#options.mcpServers?.length) {
      const token = gateway.grantCustomMcp(request.requestId, this.#options.mcpServers, signal)
      if (token) {
        tokens.push(token)
        servers.push({ name: CUSTOM_MCP_NAME, url: endpoint, headers: { Authorization: `Bearer ${token}` } })
      }
    }
    return { servers, tokens }
  }

  #toEvent(requestId: string, event: PiHostEvent, run?: ActiveRun): RuntimeEvent {
    switch (event.kind) {
      case 'text':
        return { requestId, type: 'text', delta: event.delta }
      case 'reasoning':
        return { requestId, type: 'reasoning', delta: event.delta }
      case 'status':
        return { requestId, type: 'status', message: event.message }
      case 'tool':
        return {
          requestId,
          type: 'tool',
          callId: event.callId,
          name: event.name,
          state: event.state,
          summary: `Pi 工具：${event.name}`,
          ...(event.input ? { input: event.input } : {}),
          ...(event.output ? { output: event.output } : {}),
          ...(event.state === 'failed' && event.output ? { error: event.output.slice(0, 2_000) } : {})
        }
      case 'usage':
        return {
          requestId,
          type: 'model-usage',
          callId: event.callId,
          runtime: 'pi',
          provider: 'goodbuddy',
          model: this.#options.profile.modelName,
          inputTokens: event.input,
          outputTokens: event.output,
          cacheReadTokens: event.cacheRead,
          cacheWriteTokens: event.cacheWrite,
          ...(event.total !== undefined ? { reportedTotalTokens: event.total } : {}),
          ...(event.excludeFromContext ? { excludeFromContext: true } : {})
        }
      case 'compaction': {
        if (event.state === 'completed' && run) run.compactions = (run.compactions ?? 0) + 1
        const compressionCount = run?.compactions
        return {
          requestId,
          type: 'context-compression',
          scope: 'agent-run',
          nativeRuntime: 'pi',
          state: event.state,
          estimatedBeforeTokens: event.tokensBefore ?? 0,
          ...(event.tokensAfter !== undefined ? { estimatedAfterTokens: event.tokensAfter } : {}),
          ...(compressionCount ? { compressionCount } : {}),
          ...(this.#options.profile.contextWindowTokens !== undefined
            ? { contextWindowTokens: this.#options.profile.contextWindowTokens }
            : {})
        }
      }
    }
  }

  async *run(request: AgentExecutionRequest, signal: AbortSignal): AsyncGenerator<RuntimeEvent, void, void> {
    signal.throwIfAborted()
    if (request.images?.length && this.#options.profile.supportsImageInput !== true) {
      throw new Error('当前模型连接未启用图像输入')
    }
    const unlock = await this.#lockConversation(request.conversationId, signal)
    const run: ActiveRun = { queue: [], questions: new Set() }
    let tokens: string[] = []
    try {
      const host = await this.#ensureHost(signal)
      const workspace = await realpath(request.executionWorkspace ?? this.#options.defaultWorkspace)
      const sessionKey = request.conversationId
      const live = this.#sessions.get(sessionKey)
      // A live Pi session already holds the earlier turns, unless the history changed underneath it.
      const continues = live !== undefined && live.workspace === workspace && sessionMatchesHistory(live, request.historyMessageIds)
      if (!continues) {
        this.#sessions.delete(sessionKey)
        // Ordered before the prompt on the same port, so the Host starts a fresh session even when
        // Main already dropped its record (a stream that ended without settling). No-op otherwise.
        this.#post(host.utility, { type: 'release', sessionKey })
      }
      const includeHistory = !continues
      const mcp = this.#mcpServers(request, signal)
      tokens = mcp.tokens
      for (const token of tokens) {
        await this.#options.knowledgeGateway!.prepareCustomMcpTools(token, signal)
      }
      this.#runs.set(request.requestId, run)
      yield { requestId: request.requestId, type: 'status', message: 'Pi 正在处理请求' }
      const historyIds = request.historyMessageIds ?? []
      this.#sessions.set(sessionKey, {
        workspace,
        historyIds,
        knownIds: new Set([
          ...(continues && live ? live.knownIds : []),
          ...historyIds,
          ...[request.currentUserMessageId, request.currentAssistantMessageId].filter((id): id is string => id !== undefined)
        ]),
        interrupted: false
      })
      const interruption = continues && live?.interrupted ? INTERRUPTION_NOTICE : undefined
      this.#post(host.utility, {
        type: 'prompt',
        sessionKey,
        requestId: request.requestId,
        workspace,
        skillDirectories: (this.#options.skillPackages ?? []).map((skill) => skill.directory),
        instructions: '',
        text: [request.trustedInstructions, interruption, promptWithUntrustedConversationHistory(request, includeHistory)]
          .filter(Boolean)
          .join('\n\n'),
        images: (request.images ?? []).map((image) => ({ data: image.data, mimeType: image.mediaType })),
        mcpServers: mcp.servers
      })
      yield* this.#stream(request, signal, host, sessionKey, run)
    } finally {
      this.#runs.delete(request.requestId)
      for (const questionId of run.questions) this.#questionOwners.delete(questionId)
      for (const token of tokens) this.#options.knowledgeGateway?.revoke(token)
      unlock()
    }
  }

  async *#stream(
    request: AgentExecutionRequest,
    signal: AbortSignal,
    host: HostState,
    sessionKey: string,
    run: ActiveRun
  ): AsyncGenerator<RuntimeEvent, void, void> {
    const requestId = request.requestId
    let settled = false
    const abort = (): void => {
      this.#post(host.utility, { type: 'abort', sessionKey })
      run.wake?.()
    }
    signal.addEventListener('abort', abort, { once: true })
    let cancelDeadline: number | undefined
    try {
      while (true) {
        const message = run.queue.shift()
        if (!message) {
          if (signal.aborted) {
            cancelDeadline ??= Date.now() + CANCEL_TIMEOUT_MS
            if (Date.now() > cancelDeadline) {
              // The Host did not settle the cancelled prompt; restart it on the next request.
              this.#terminate(host.utility)
              throw cancelledError(signal)
            }
          }
          await new Promise<void>((resolve) => {
            run.wake = resolve
            if (signal.aborted) setTimeout(resolve, 200)
          })
          run.wake = undefined
          continue
        }
        if (message.type === 'event') {
          yield this.#toEvent(requestId, message.event, run)
        } else if (message.type === 'question') {
          run.questions.add(message.questionId)
          this.#questionOwners.set(message.questionId, requestId)
          yield {
            requestId,
            type: 'question',
            questionId: message.questionId,
            questions: [
              {
                header: 'Pi',
                question: message.title,
                options: message.options.map((label) => ({ label, description: '' })),
                multiple: false,
                custom: message.allowText || message.options.length === 0
              }
            ]
          }
        } else if (message.type === 'question-cancelled') {
          run.questions.delete(message.questionId)
          this.#questionOwners.delete(message.questionId)
          yield { requestId, type: 'question-resolved', questionId: message.questionId }
        } else if (message.type === 'settled') {
          settled = true
          if (message.stopReason === 'aborted' || signal.aborted) {
            const live = this.#sessions.get(sessionKey)
            if (live) live.interrupted = true
            throw cancelledError(signal)
          }
          if (message.stopReason === 'error') {
            if (message.error === HOST_EXITED) this.#sessions.delete(sessionKey)
            throw new Error(message.error ?? 'Pi 请求失败')
          }
          yield { requestId, type: 'done' }
          return
        }
      }
    } finally {
      signal.removeEventListener('abort', abort)
      if (!settled) {
        // A consumer that stopped reading must not leave the prompt running.
        this.#post(host.utility, { type: 'abort', sessionKey })
        this.#sessions.delete(sessionKey)
      }
    }
  }

  async respondToQuestion(questionId: string, answers?: AgentQuestionAnswer[]): Promise<void> {
    const requestId = this.#questionOwners.get(questionId)
    const host = this.#host ? await this.#host.catch(() => undefined) : undefined
    if (!requestId || !host) throw new Error('Pi 问题已结束或不存在')
    this.#questionOwners.delete(questionId)
    this.#runs.get(requestId)?.questions.delete(questionId)
    const value = answers?.[0]?.join(', ')
    this.#post(host.utility, { type: 'answer', questionId, ...(value ? { value } : {}) })
  }

  async releaseConversation(conversationId: string): Promise<void> {
    if (!this.#sessions.delete(conversationId)) return
    const host = this.#host ? await this.#host.catch(() => undefined) : undefined
    if (host) this.#post(host.utility, { type: 'release', sessionKey: conversationId })
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return
    this.#disposed = true
    const host = this.#host ? await this.#host.catch(() => undefined) : undefined
    this.#host = undefined
    this.#sessions.clear()
    if (host) {
      this.#post(host.utility, { type: 'shutdown' })
      const exited = await Promise.race([
        host.exited.then(() => true),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2_000))
      ])
      if (!exited) this.#terminate(host.utility)
      host.lease.release()
    }
    await this.#forwarder.close()
  }
}
