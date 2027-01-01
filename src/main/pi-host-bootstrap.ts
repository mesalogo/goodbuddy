// Pi Host: Electron UtilityProcess that loads the installed Pi SDK bundle.
// Main owns credentials, MCP authorization and lifetimes; see src/main/agent/pi-runtime.ts.
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PI_HOST_PROTOCOL, PI_HOST_PROTOCOL_VERSION } from './agent/pi-host-constants'
import type {
  PiHostCommand,
  PiHostEvent,
  PiHostMcpServer,
  PiHostMessage,
  PiHostModel
} from './agent/pi-host-protocol'

/* Minimal structural types for the parts of the Pi SDK this Host uses. */
type PiUi = Record<string, unknown>
type PiExtensionApi = {
  registerMcpServer(name: string, config: Record<string, unknown>): void
  unregisterMcpServer(name: string): void
}
type PiSessionEvent = { type: string; [key: string]: unknown }
type PiSession = {
  prompt(text: string, options?: { images?: Array<{ type: 'image'; data: string; mimeType: string }> }): Promise<void>
  abort(): Promise<void>
  waitForIdle(): Promise<void>
  dispose(): void
  subscribe(listener: (event: PiSessionEvent) => void): () => void
  bindExtensions(bindings: { uiContext: PiUi }): Promise<void>
  getActiveToolNames(): string[]
  readonly messages: Array<{ role: string; stopReason?: string; errorMessage?: string }>
}
type PiModule = {
  VERSION: string
  ModelRuntime: {
    create(options: Record<string, unknown>): Promise<{
      registerProvider(id: string, config: Record<string, unknown>): void
      getModel(provider: string, id: string): unknown
    }>
  }
  SettingsManager: { inMemory(settings: Record<string, unknown>): unknown }
  SessionManager: { inMemory(cwd: string): unknown }
  DefaultResourceLoader: new (options: Record<string, unknown>) => {
    reload(): Promise<void>
  }
  createAgentSession(options: Record<string, unknown>): Promise<{ session: PiSession }>
  createMcpExtension(options: Record<string, unknown>): (api: unknown) => unknown
}

type SessionState = {
  session: PiSession
  workspace: string
  skillKey: string
  mcp: { api?: PiExtensionApi; registered: Map<string, string> }
  requestId?: string
  usageCount: number
  lastError?: string
  /** Stop reason of the latest assistant message in the current request. */
  lastStopReason?: string
  /** Running tool calls: arguments (repeated on every event, the UI replaces the whole card) and throttled output. */
  tools: Map<string, ToolProgress>
}

type ToolProgress = {
  name: string
  input?: string
  lastUpdateAt: number
  pendingOutput?: string
  timer?: ReturnType<typeof setTimeout>
}

/** Pi publishes shell output every 100 ms; GoodBuddy persists tool cards, so forward at most twice per second. */
const TOOL_UPDATE_INTERVAL_MS = 500
const TOOL_OUTPUT_LIMIT = 20_000

// Keep the import native so the bundler does not try to resolve the userData module.
const nativeImport = new Function('specifier', 'return import(specifier)') as (specifier: string) => Promise<unknown>
const parentPort = process.parentPort
const pendingAborts = new Set<string>()
let pi: PiModule | undefined
let modelRuntime: Awaited<ReturnType<PiModule['ModelRuntime']['create']>> | undefined
let model: unknown
let startConfig: Extract<PiHostCommand, { type: 'start' }> | undefined
const sessions = new Map<string, SessionState>()
const openings = new Map<string, Promise<SessionState>>()
const questions = new Map<string, (value: string | undefined) => void>()
let questionSequence = 0

type WithoutEnvelope<T> = T extends unknown ? Omit<T, 'protocol' | 'version'> : never

function post(message: WithoutEnvelope<PiHostMessage>): void {
  parentPort.postMessage({ protocol: PI_HOST_PROTOCOL, version: PI_HOST_PROTOCOL_VERSION, ...message })
}

function emit(requestId: string | undefined, event: PiHostEvent): void {
  if (requestId) post({ type: 'event', requestId, event })
}

function bounded(value: unknown, max = 20_000): string | undefined {
  if (value === undefined) return undefined
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  if (text === undefined) return undefined
  return text.length > max ? `${text.slice(0, max - 20)}…[已截断]` : text
}

function resultText(result: unknown): string | undefined {
  const content = (result as { content?: Array<{ type?: string; text?: string }> } | undefined)?.content
  if (!Array.isArray(content)) return bounded(result)
  return bounded(content.filter((part) => part.type === 'text').map((part) => part.text ?? '').join('\n'))
}

/** Running output keeps the newest part; Pi sends the whole snapshot each time. */
function partialText(result: unknown): string | undefined {
  const content = (result as { content?: Array<{ type?: string; text?: string }> } | undefined)?.content
  if (!Array.isArray(content)) return undefined
  const text = content.filter((part) => part.type === 'text').map((part) => part.text ?? '').join('\n')
  if (!text) return undefined
  return text.length > TOOL_OUTPUT_LIMIT ? `[已截断]…${text.slice(-(TOOL_OUTPUT_LIMIT - 20))}` : text
}

function toolEvent(
  callId: string,
  progress: ToolProgress,
  state: 'running' | 'completed' | 'failed',
  output?: string
): PiHostEvent {
  return {
    kind: 'tool',
    callId,
    name: progress.name,
    state,
    ...(progress.input !== undefined ? { input: progress.input } : {}),
    ...(output !== undefined ? { output } : {})
  }
}

function flushToolOutput(state: SessionState, callId: string): void {
  const progress = state.tools.get(callId)
  if (!progress || progress.pendingOutput === undefined) return
  if (progress.timer) clearTimeout(progress.timer)
  progress.timer = undefined
  progress.lastUpdateAt = Date.now()
  const output = progress.pendingOutput
  progress.pendingOutput = undefined
  emit(state.requestId, toolEvent(callId, progress, 'running', output))
}

function updateToolOutput(state: SessionState, callId: string, output: string): void {
  const progress = state.tools.get(callId)
  if (!progress) return
  progress.pendingOutput = output
  const wait = TOOL_UPDATE_INTERVAL_MS - (Date.now() - progress.lastUpdateAt)
  if (wait <= 0) flushToolOutput(state, callId)
  else progress.timer ??= setTimeout(() => flushToolOutput(state, callId), wait)
}

function forgetTool(state: SessionState, callId: string): ToolProgress | undefined {
  const progress = state.tools.get(callId)
  if (progress?.timer) clearTimeout(progress.timer)
  state.tools.delete(callId)
  return progress
}

function clearTools(state: SessionState): void {
  for (const callId of [...state.tools.keys()]) forgetTool(state, callId)
}

function ask(
  state: SessionState,
  title: string,
  options: string[],
  allowText: boolean,
  signal?: AbortSignal,
  kind?: 'confirm'
): Promise<string | undefined> {
  const requestId = state.requestId
  if (!requestId) return Promise.resolve(undefined)
  const questionId = `pi-q-${++questionSequence}`
  post({
    type: 'question',
    requestId,
    questionId,
    ...(kind ? { kind } : {}),
    title: title.slice(0, 4_000),
    options: options.slice(0, 50).map((option) => option.slice(0, 500)),
    allowText
  })
  return new Promise((resolve) => {
    const finish = (value: string | undefined): void => {
      questions.delete(questionId)
      signal?.removeEventListener('abort', cancel)
      resolve(value)
    }
    const cancel = (): void => {
      post({ type: 'question-cancelled', requestId, questionId })
      finish(undefined)
    }
    if (signal?.aborted) return cancel()
    signal?.addEventListener('abort', cancel, { once: true })
    questions.set(questionId, finish)
  })
}

/** Only native dialog requests reach GoodBuddy; TUI rendering methods are inert. */
function uiContext(state: SessionState): PiUi {
  const methods: PiUi = {
    select: (title: string, options: string[], opts?: { signal?: AbortSignal }) => ask(state, title, options, false, opts?.signal),
    confirm: async (title: string, message: string, opts?: { signal?: AbortSignal }) =>
      (await ask(state, `${title}\n${message}`, [], false, opts?.signal, 'confirm')) === 'yes',
    input: (title: string, _placeholder?: string, opts?: { signal?: AbortSignal }) => ask(state, title, [], true, opts?.signal),
    editor: (title: string, _prefill?: string, opts?: { signal?: AbortSignal }) => ask(state, title, [], true, opts?.signal),
    notify: (message: unknown) => emit(state.requestId, { kind: 'status', message: String(message).slice(0, 400) })
  }
  return new Proxy(methods, { get: (target, key: string) => (key in target ? target[key] : () => undefined) })
}

function mapEvent(state: SessionState, event: PiSessionEvent): void {
  const requestId = state.requestId
  switch (event.type) {
    case 'message_update': {
      const update = event.assistantMessageEvent as { type?: string; delta?: string } | undefined
      if (update?.type === 'text_delta' && update.delta) emit(requestId, { kind: 'text', delta: update.delta })
      else if (update?.type === 'thinking_delta' && update.delta) emit(requestId, { kind: 'reasoning', delta: update.delta })
      return
    }
    case 'tool_execution_start': {
      const callId = String(event.toolCallId).slice(0, 256)
      forgetTool(state, callId)
      const progress: ToolProgress = { name: String(event.toolName).slice(0, 256), input: bounded(event.args), lastUpdateAt: 0 }
      state.tools.set(callId, progress)
      emit(requestId, toolEvent(callId, progress, 'running'))
      return
    }
    case 'tool_execution_update': {
      const output = partialText(event.partialResult)
      if (output !== undefined) updateToolOutput(state, String(event.toolCallId).slice(0, 256), output)
      return
    }
    case 'tool_execution_end': {
      const callId = String(event.toolCallId).slice(0, 256)
      // A pending throttled update must not overwrite the final result.
      const progress = forgetTool(state, callId) ?? { name: String(event.toolName).slice(0, 256), lastUpdateAt: 0 }
      emit(requestId, toolEvent(callId, progress, event.isError ? 'failed' : 'completed', resultText(event.result)))
      return
    }
    case 'message_end': {
      const message = event.message as {
        role?: string
        stopReason?: string
        errorMessage?: string
        usage?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; totalTokens?: number }
      }
      if (message?.role !== 'assistant') return
      state.lastStopReason = message.stopReason
      if (message.stopReason === 'error' && message.errorMessage) state.lastError = message.errorMessage.slice(0, 2_000)
      const usage = message.usage
      if (usage && requestId) {
        emit(requestId, {
          kind: 'usage',
          callId: `${requestId}:${++state.usageCount}`,
          input: Math.max(0, Math.round(usage.input ?? 0)),
          output: Math.max(0, Math.round(usage.output ?? 0)),
          cacheRead: Math.max(0, Math.round(usage.cacheRead ?? 0)),
          cacheWrite: Math.max(0, Math.round(usage.cacheWrite ?? 0)),
          ...(usage.totalTokens ? { total: Math.max(0, Math.round(usage.totalTokens)) } : {}),
          ...(message.stopReason === 'error' || message.stopReason === 'aborted' ? { excludeFromContext: true } : {})
        })
      }
      return
    }
    case 'compaction_start':
      emit(requestId, { kind: 'compaction', state: 'started' })
      return
    case 'compaction_end': {
      const result = event.result as { tokensBefore?: number; estimatedTokensAfter?: number } | undefined
      emit(requestId, {
        kind: 'compaction',
        state: result && !event.aborted ? 'completed' : 'failed',
        ...(result?.tokensBefore ? { tokensBefore: Math.round(result.tokensBefore) } : {}),
        ...(result?.estimatedTokensAfter ? { tokensAfter: Math.round(result.estimatedTokensAfter) } : {})
      })
      return
    }
    case 'auto_retry_start':
      emit(requestId, {
        kind: 'status',
        message: `模型请求失败，正在进行第 ${String(event.attempt)}/${String(event.maxAttempts)} 次重试`
      })
      return
    case 'auto_retry_end':
      emit(requestId, {
        kind: 'status',
        message: event.success
          ? `第 ${String(event.attempt)} 次重试成功，继续处理`
          : event.finalError === 'Retry cancelled'
            ? '已停止重试'
            : `重试 ${String(event.attempt)} 次后仍然失败`
      })
  }
}

async function openSession(command: Extract<PiHostCommand, { type: 'prompt' }>): Promise<SessionState> {
  const skillKey = JSON.stringify([command.skillDirectories, command.instructions, command.reasoningEffort])
  const existing = sessions.get(command.sessionKey)
  if (existing && existing.workspace === command.workspace && existing.skillKey === skillKey) return existing
  if (existing) releaseSession(command.sessionKey)
  const pending = openings.get(command.sessionKey)
  if (pending) return pending
  const opening = (async () => {
    const sdk = pi!
    const config = startConfig!
    const settingsManager = sdk.SettingsManager.inMemory({
      defaultTools: config.tools,
      retry: { enabled: true, maxRetries: 2 },
      ...(config.compactionReserveTokens !== undefined
        ? { compaction: { reserveTokens: config.compactionReserveTokens } }
        : {})
    })
    const mcp: SessionState['mcp'] = { registered: new Map() }
    const skillRoots = command.skillDirectories
    const resourceLoader = new sdk.DefaultResourceLoader({
      cwd: command.workspace,
      agentDir: config.agentDir,
      settingsManager,
      noExtensions: true,
      noPromptTemplates: true,
      noThemes: true,
      // Project AGENTS.md/CLAUDE.md are loaded like OpenCode's project instructions; the global
      // context directory is GoodBuddy's isolated agentDir, so nothing comes from ~/.pi.
      noContextFiles: false,
      additionalSkillPaths: skillRoots,
      // Only Skills GoodBuddy assigned to Pi; not ~/.pi or the project's .pi/skills.
      skillsOverride: (base: { skills: Array<{ filePath: string }>; diagnostics: unknown[] }) => ({
        skills: base.skills.filter((skill) => skillRoots.some((root) => skill.filePath.startsWith(root))),
        diagnostics: base.diagnostics
      }),
      appendSystemPrompt: command.instructions ? [command.instructions] : [],
      extensionFactories: [
        (api: PiExtensionApi) => {
          mcp.api = api
        },
        sdk.createMcpExtension({
          // Servers come only from GoodBuddy registrations, never mcp.json files.
          loadConfig: () => ({ servers: [], autoEnableCodemode: false, errors: [] }),
          logPath: join(config.agentDir, 'mcp.log')
        })
      ]
    })
    await resourceLoader.reload()
    const { session } = await sdk.createAgentSession({
      cwd: command.workspace,
      agentDir: config.agentDir,
      modelRuntime,
      model,
      thinkingLevel: command.reasoningEffort === undefined
        ? 'off'
        : command.reasoningEffort === 'none'
          ? 'off'
          : command.reasoningEffort === 'xhigh' || command.reasoningEffort === 'max'
            ? 'high'
            : command.reasoningEffort,
      settingsManager,
      resourceLoader,
      sessionManager: sdk.SessionManager.inMemory(command.workspace)
    })
    const state: SessionState = { session, workspace: command.workspace, skillKey, mcp, usageCount: 0, tools: new Map() }
    await session.bindExtensions({ uiContext: uiContext(state) })
    session.subscribe((event) => mapEvent(state, event))
    sessions.set(command.sessionKey, state)
    return state
  })()
  openings.set(command.sessionKey, opening)
  try {
    return await opening
  } finally {
    openings.delete(command.sessionKey)
  }
}

/** Registers this request's MCP servers (tokens are request-scoped) and waits for their tools. */
async function syncMcp(state: SessionState, servers: PiHostMcpServer[]): Promise<void> {
  const api = state.mcp.api
  if (!api) return
  const wanted = new Map(servers.map((server) => [server.name, JSON.stringify(server)]))
  for (const name of state.mcp.registered.keys()) {
    if (!wanted.has(name)) {
      api.unregisterMcpServer(name)
      state.mcp.registered.delete(name)
    }
  }
  const pending: string[] = []
  for (const server of servers) {
    const key = wanted.get(server.name)!
    if (state.mcp.registered.get(server.name) === key) continue
    api.registerMcpServer(server.name, { url: server.url, headers: server.headers, exposure: 'direct', timeout: 600 })
    state.mcp.registered.set(server.name, key)
    pending.push(`mcp__${server.name}__`)
  }
  const deadline = Date.now() + 15_000
  while (pending.length > 0 && Date.now() < deadline) {
    const active = state.session.getActiveToolNames()
    if (pending.every((prefix) => active.some((tool) => tool.startsWith(prefix)))) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

async function prompt(command: Extract<PiHostCommand, { type: 'prompt' }>): Promise<void> {
  let state: SessionState | undefined
  pendingAborts.delete(command.sessionKey)
  try {
    state = await openSession(command)
    state.requestId = command.requestId
    state.lastError = undefined
    state.lastStopReason = undefined
    await syncMcp(state, command.mcpServers)
    if (pendingAborts.delete(command.sessionKey)) {
      post({ type: 'settled', requestId: command.requestId, stopReason: 'aborted' })
      return
    }
    await state.session.prompt(command.text, {
      images: command.images.map((image) => ({ type: 'image' as const, data: image.data, mimeType: image.mimeType }))
    })
    await state.session.waitForIdle()
    const last = [...state.session.messages].reverse().find((message) => message.role === 'assistant')
    // A reply cut at the output limit ends Pi's loop like a normal stop and is not
    // kept in session.messages, so it is read from this request's message_end.
    // Report it instead of a silent, possibly empty "completed" turn (as direct model calls do).
    const truncated = state.lastStopReason === 'length'
    const stopReason = last?.stopReason === 'aborted' ? 'aborted' : last?.stopReason === 'error' || truncated ? 'error' : 'stop'
    post({
      type: 'settled',
      requestId: command.requestId,
      stopReason,
      ...(stopReason === 'error'
        ? {
            error: truncated
              ? '模型输出达到 max_tokens 上限，回复被截断'
              : (state.lastError ?? last?.errorMessage ?? 'Pi 模型请求失败').slice(0, 2_000)
          }
        : {})
    })
  } catch (error) {
    post({
      type: 'settled',
      requestId: command.requestId,
      stopReason: 'error',
      error: (error instanceof Error ? error.message : String(error)).slice(0, 2_000)
    })
  } finally {
    if (state) clearTools(state)
    if (state?.requestId === command.requestId) state.requestId = undefined
  }
}

function releaseSession(sessionKey: string): void {
  const state = sessions.get(sessionKey)
  sessions.delete(sessionKey)
  if (!state) return
  clearTools(state)
  void state.session.abort().catch(() => undefined).finally(() => state.session.dispose())
}

async function start(command: Extract<PiHostCommand, { type: 'start' }>): Promise<void> {
  startConfig = command
  pi = (await nativeImport(pathToFileURL(command.bundlePath).href)) as PiModule
  modelRuntime = await pi.ModelRuntime.create({
    authPath: join(command.agentDir, 'auth.json'),
    modelsPath: null,
    allowModelNetwork: false,
    refreshOnCreate: false
  })
  const config: PiHostModel = command.model
  modelRuntime.registerProvider('goodbuddy', {
    name: 'GoodBuddy',
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    api: config.api,
    authHeader: true,
    models: [
      {
        id: config.modelId,
        name: config.name,
        api: config.api,
        reasoning: false,
        input: config.supportsImageInput ? ['text', 'image'] : ['text'],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: config.contextWindow,
        maxTokens: config.maxTokens
      }
    ]
  })
  model = modelRuntime.getModel('goodbuddy', config.modelId)
  if (!model) throw new Error('Pi 未能注册 GoodBuddy 模型连接')
  post({ type: 'ready', piVersion: String(pi.VERSION).slice(0, 64), tools: command.tools })
}

parentPort.on('message', (messageEvent: { data: unknown }) => {
  const command = messageEvent.data as PiHostCommand & { protocol?: unknown; version?: unknown }
  if (command?.protocol !== PI_HOST_PROTOCOL || command.version !== PI_HOST_PROTOCOL_VERSION) return
  switch (command.type) {
    case 'start':
      start(command).catch((error: unknown) => {
        post({ type: 'fatal', message: (error instanceof Error ? error.stack ?? error.message : String(error)).slice(0, 2_000) })
      })
      return
    case 'prompt':
      void prompt(command)
      return
    case 'abort': {
      // Also covers an abort that arrives while the session or MCP servers are still starting.
      pendingAborts.add(command.sessionKey)
      void sessions.get(command.sessionKey)?.session.abort().catch(() => undefined)
      return
    }
    case 'answer':
      questions.get(command.questionId)?.(command.value)
      return
    case 'release':
      releaseSession(command.sessionKey)
      return
    case 'shutdown':
      for (const key of [...sessions.keys()]) releaseSession(key)
      setTimeout(() => process.exit(0), 100)
  }
})
