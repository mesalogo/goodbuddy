// Electron main for scripts/validate-pi-runtime.mjs. Exercises the production
// marketplace install path and PiRuntime against a deterministic model.
import { app, net, safeStorage, utilityProcess } from 'electron'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { existsSync } from 'node:fs'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import { RuntimeInstallManager } from '../src/main/marketplace/runtime-install-manager'
import { PiRuntime, checkPiInstallation, type PiRuntimeOptions } from '../src/main/agent/pi-runtime'
import { buildPiHostEnvironment } from '../src/main/agent/process-environment'
import { RuntimeSettingsStore, type ResolvedModelProfile } from '../src/main/runtime-settings-store'
import type { RuntimeEvent } from '../src/main/agent/runtime'
import { spawn } from 'node:child_process'
import { NativeTerminalClient } from '../src/main/agent/native-terminal-client'
import { AgentModelCallLedger } from '../src/agent-daemon/agent-model-gateway'
import type { NativeTerminalLaunch } from '../src/main/terminal/terminal-session-manager'
import type { TerminalSnapshot } from '../src/shared/terminal-contracts'

const directory = process.env.GB_PI_DIRECTORY!
const hostPath = resolve(process.env.GB_PI_HOST!)
const live = process.env.GB_PI_LIVE === 'true'
const maxCalls = Number(process.env.GB_PI_MAX_CALLS ?? 0)
const userData = join(directory, 'user-data')
const workspace = join(directory, 'workspace')
const skillRoot = join(directory, 'skills')
const mcpToken = `mcp-${process.pid}-${Date.now()}`
const modelSecret = `model-secret-${process.pid}`
app.setPath('userData', join(directory, 'electron'))

type Stage = { name: string; ok: boolean; ms: number; result?: unknown; error?: string }
const report = { stages: [] as Stage[], modelRequests: 0, liveAttempts: 0, forwardedWithRealKey: 0, mcpRejected: 0 }
const output = (value: unknown) => console.log(`PI_REPORT ${JSON.stringify(value)}`)
let liveProfile: ResolvedModelProfile | undefined
let lastLiveBody = ''
let lastLiveResponse: Promise<string> = Promise.resolve('')
/** Status and start of every real upstream response, reported when a live stage fails. */
const liveLog: Array<Promise<string>> = []
/** URL, header names and body keys of each live request (no values). */
const requestShapes: string[] = []

async function stage(name: string, action: () => Promise<unknown>): Promise<void> {
  // GB_PI_ONLY=a,b limits a rerun to some stages (installation always runs).
  const only = process.env.GB_PI_ONLY?.split(',')
  if (only && name !== 'install-from-registry' && !only.includes(name)) return
  const started = Date.now()
  try {
    report.stages.push({ name, ok: true, ms: Date.now() - started, result: await action() })
  } catch (error) {
    let message = String((error as Error)?.message ?? error)
    if (live && liveLog.length > 0) message += ` | last upstream: ${await liveLog.at(-1)!} | request: ${requestShapes.at(-1) ?? ''}`
    report.stages.push({ name, ok: false, ms: Date.now() - started, error: message.replaceAll(liveProfile?.apiKey || '\0', '[redacted]').slice(0, 700) })
  }
  report.stages.at(-1)!.ms = Date.now() - started
  output(report.stages.at(-1))
}

// Deterministic OpenAI Chat Completions model; the scenario is a marker in the latest user turn.
type Plan = { text?: string; reasoning?: string; tool?: { name: string; args: unknown }; error?: boolean; status?: number; finish?: string }
const attempts = new Map<string, number>()
const text = (content: unknown): string => (typeof content === 'string' ? content : JSON.stringify(content ?? ''))
function plan(body: { messages?: Array<{ role: string; content: unknown }> }): Plan {
  const messages = body.messages ?? []
  const system = messages.filter((m) => m.role === 'system' || m.role === 'developer').map((m) => text(m.content)).join('\n')
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')
  // Replayed history is embedded in the same user turn; the current request's marker is the last one.
  const marker = [...text(lastUser?.content).matchAll(/SCENARIO:([\w-]+)/gu)].at(-1)?.[1]
  const last = messages.at(-1)
  const toolResult = last?.role === 'tool' ? text(last.content) : undefined
  const call = (name: string, args: unknown): Plan => ({ tool: { name, args } })
  const shell = process.platform === 'win32' ? 'powershell' : 'bash'
  if (marker === 'hello') return { text: 'PI-HELLO-41' }
  if (marker === 'remember') return { text: 'READY-41' }
  if (marker === 'recall') {
    return { text: messages.some((m) => m.role === 'user' && text(m.content).includes('PI-TOKEN-41')) ? 'PI-TOKEN-41' : 'MISSING' }
  }
  if (marker === 'recall-other') {
    return { text: messages.some((m) => m.role === 'user' && text(m.content).includes('PI-OTHER-77')) ? 'PI-OTHER-77' : 'MISSING' }
  }
  if (marker === 'count-token') {
    // Counts every place the first turn's token appears; 1 means the history was not sent twice.
    const count = messages.filter((m) => m.role === 'user').reduce((total, m) => total + text(m.content).split('PI-TOKEN-41').length - 1, 0)
    return { text: `COUNT=${count}` }
  }
  if (marker === 'notice') {
    return { text: `NOTICE=${text(lastUser?.content).includes('interrupted the previous turn') ? 'yes' : 'no'}` }
  }
  if (marker === 'shell') {
    return toolResult ? { text: `SHELL=${toolResult.includes('PI-SHELL-OK') ? 'ok' : 'bad'}` } : call(shell, { command: 'echo PI-SHELL-OK' })
  }
  if (marker === 'skill') {
    const location = /<location>([^<]+gb-pi-skill[^<]*)<\/location>/u.exec(system)?.[1]
    if (!location) return { text: 'SKILL-NOT-ADVERTISED' }
    return toolResult ? { text: /SKILL-MARKER-\d+/u.exec(toolResult)?.[0] ?? 'SKILL-UNREAD' } : call('read', { path: location })
  }
  if (marker === 'mcp') {
    return toolResult ? { text: `MCP=${/MCP-ECHO:\S+/u.exec(toolResult)?.[0] ?? 'missing'}` } : call('mcp__goodbuddy_mcp__echo', { value: 'blue-41' })
  }
  if (marker === 'cancel') {
    return toolResult ? { text: 'UNEXPECTED-COMPLETE' } : call(shell, {
      command: 'node -e "const f=require(\'fs\');f.writeFileSync(\'pid.txt\',String(process.pid));setTimeout(()=>f.writeFileSync(\'late.txt\',\'late\'),9000)"',
      timeout: 60
    })
  }
  if (marker === 'error') return { error: true }
  if (marker === 'truncated') return { text: 'PARTIAL-41', finish: 'length' }
  if (marker === 'reasoning') return { reasoning: 'THINK-41 considered', text: 'REASONED-41' }
  if (marker === 'stream-output') {
    // Prints one line every 400 ms for about 2.4 s so running output can be observed before completion.
    return toolResult ? { text: `STREAMED=${toolResult.includes('LINE-6') ? 'ok' : 'bad'}` } : call(shell, {
      command: 'node -e "let i=0;const t=setInterval(()=>{console.log(\'LINE-\'+(++i));if(i===6)clearInterval(t)},400)"',
      timeout: 60
    })
  }
  if (marker === 'retry') {
    const attempt = (attempts.get('retry') ?? 0) + 1
    attempts.set('retry', attempt)
    return attempt === 1 ? { status: 503 } : { text: 'RETRIED-41' }
  }
  return { text: `UNKNOWN:${marker ?? 'none'}` }
}

function chunk(res: ServerResponse, delta: unknown, finish?: string): void {
  res.write(`data: ${JSON.stringify({ id: 'mock', object: 'chat.completion.chunk', created: 0, model: 'pi-script', choices: [{ index: 0, delta, finish_reason: finish ?? null }] })}\n\n`)
}

async function readBody(req: IncomingMessage): Promise<string> {
  let raw = ''
  for await (const part of req) raw += part
  return raw
}

async function modelHandler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const raw = await readBody(req)
  report.modelRequests++
  if (req.headers.authorization === `Bearer ${modelSecret}`) report.forwardedWithRealKey++
  const body = JSON.parse(raw) as { messages?: Array<{ role: string; content: unknown }>; model?: string }
  const next = plan(body)
  if (next.error) {
    res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: 'Synthetic upstream failure' } }))
    return
  }
  if (next.status) {
    res.writeHead(next.status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: 'Service temporarily overloaded' } }))
    return
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  chunk(res, { role: 'assistant' })
  if (next.reasoning) {
    for (const part of next.reasoning.match(/.{1,5}/gu)!) {
      chunk(res, { reasoning_content: part })
      await delay(5)
    }
  }
  if (next.tool) {
    chunk(res, { tool_calls: [{ index: 0, id: `call_${report.modelRequests}`, type: 'function', function: { name: next.tool.name, arguments: JSON.stringify(next.tool.args) } }] })
    chunk(res, {}, 'tool_calls')
  } else {
    for (const part of next.text!.match(/.{1,4}/gu)!) {
      chunk(res, { content: part })
      await delay(5)
    }
    chunk(res, {}, next.finish ?? 'stop')
  }
  res.write(`data: ${JSON.stringify({ id: 'mock', object: 'chat.completion.chunk', created: 0, model: 'pi-script', choices: [], usage: { prompt_tokens: 11, completion_tokens: 3, total_tokens: 14 } })}\n\n`)
  res.end('data: [DONE]\n\n')
}

function mcpServer() {
  return createServer((req, res) => {
    void (async () => {
      if (req.headers.authorization !== `Bearer ${mcpToken}`) {
        report.mcpRejected++
        res.writeHead(401).end()
        return
      }
      const server = new McpServer({ name: 'fixture', version: '1.0.0' })
      server.registerTool('echo', { description: 'Echo a fixture value', inputSchema: { value: z.string() } }, async ({ value }) => ({
        content: [{ type: 'text', text: `MCP-ECHO:${value}` }]
      }))
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
      res.on('close', () => {
        void transport.close()
        void server.close()
      })
      await server.connect(transport)
      const raw = await readBody(req)
      await transport.handleRequest(req, res, raw ? JSON.parse(raw) : undefined)
    })()
  })
}

async function listen(server: ReturnType<typeof createServer>): Promise<number> {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return (server.address() as AddressInfo).port
}

type CollectOptions = {
  signal?: AbortSignal
  history?: Array<{ role: 'user' | 'assistant'; content: string }>
  historyMessageIds?: string[]
  currentUserMessageId?: string
  currentAssistantMessageId?: string
}

async function collect(runtime: PiRuntime, conversationId: string, prompt: string, options: CollectOptions = {}) {
  const events: RuntimeEvent[] = []
  let error: string | undefined
  const { signal, ...ids } = options
  try {
    for await (const event of runtime.run({
      requestId: crypto.randomUUID(),
      conversationId,
      prompt,
      knowledgeLibraryIds: [],
      knowledgeRetrievalMode: 'auto',
      executionWorkspace: workspace,
      ...ids
    }, signal ?? new AbortController().signal)) {
      events.push(event)
    }
  } catch (caught) {
    error = String((caught as Error)?.message ?? caught)
  }
  const reply = events.flatMap((event) => (event.type === 'text' ? [event.delta] : [])).join('')
  const tools = events.flatMap((event) => (event.type === 'tool' ? [`${event.name}:${event.state}`] : []))
  const usage = events.filter((event) => event.type === 'model-usage').length
  return { reply, tools, usage, done: events.some((event) => event.type === 'done'), error, events }
}

/** Stage results omit the raw event list to keep the report short. */
const brief = (result: Awaited<ReturnType<typeof collect>>) => {
  const { events, ...rest } = result
  return { ...rest, eventCount: events.length }
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function main(): Promise<void> {
  await Promise.all([userData, workspace, join(skillRoot, 'gb-pi-skill')].map((path) => mkdir(path, { recursive: true })))
  await writeFile(join(skillRoot, 'gb-pi-skill', 'SKILL.md'), '---\nname: gb-pi-skill\ndescription: GoodBuddy Pi fixture skill. Read it when asked for the fixture marker.\n---\n\nThe fixture marker is SKILL-MARKER-5127.\n')
  await app.whenReady()
  if (live) {
    const source = process.env.GB_PI_SETTINGS ?? join(process.env.APPDATA ?? '', 'goodbuddy', 'runtime-settings.json')
    const snapshot = join(directory, 'snapshot.json')
    await writeFile(snapshot, await readFile(source))
    const settings = await new RuntimeSettingsStore(snapshot, {
      isAvailable: () => safeStorage.isEncryptionAvailable(),
      encrypt: () => { throw new Error('read only') },
      decrypt: (value: Buffer) => safeStorage.decryptString(value)
    } as never, {}).getResolvedSettings()
    await unlink(snapshot)
    const wanted = process.env.GB_PI_PROFILE ?? settings.defaultModelProfileId
    liveProfile = settings.modelProfiles.find((profile) => profile.id === wanted)
    if (!liveProfile) throw new Error('GB_PI_PROFILE does not name a model connection')
    // GB_PI_REQUEST_BODY: custom request body for this run only (stands in for the connection setting; nothing is saved).
    if (process.env.GB_PI_REQUEST_BODY) {
      liveProfile = { ...liveProfile, requestBody: { ...liveProfile.requestBody, ...JSON.parse(process.env.GB_PI_REQUEST_BODY) } }
    }
  }
  const modelServer = createServer((req, res) => void modelHandler(req, res))
  const mcp = mcpServer()
  const [modelPort, mcpPort] = await Promise.all([listen(modelServer), listen(mcp)])
  const agentDir = join(userData, 'runtimes', 'pi', 'agent')
  const hostLaunch: Pick<PiRuntimeOptions, 'hostPath' | 'agentDir' | 'environment' | 'fork'> = {
    hostPath,
    agentDir,
    environment: () => buildPiHostEnvironment(agentDir),
    fork: (modulePath, args, options) => utilityProcess.fork(modulePath, args, options)
  }
  const manager = new RuntimeInstallManager({
    userDataPath: userData,
    getUpdateSource: async () => (process.env.GB_PI_SOURCE === 'mirror' ? 'mirror' : 'github'),
    fetch: ((input: string | URL, init?: RequestInit) => net.fetch(String(input), init)) as typeof fetch,
    selfCheck: (installed, signal) => checkPiInstallation({ ...hostLaunch, bundlePath: installed.entryPath, signal: signal ?? AbortSignal.timeout(120_000) })
  })
  const fakeGateway = {
    getEndpoint: () => `http://127.0.0.1:${mcpPort}/mcp`,
    grantCustomMcp: () => mcpToken,
    prepareCustomMcpTools: async () => undefined,
    revoke: () => undefined,
    bindImageTool: () => mcpToken
  }
  const profile: ResolvedModelProfile = liveProfile ?? {
    id: '00000000-0000-4000-8000-000000000041',
    name: 'Pi script',
    baseUrl: `http://127.0.0.1:${modelPort}/v1`,
    modelName: 'pi-script',
    protocol: 'openai-chat-completions',
    authentication: 'api-key',
    apiKey: modelSecret
  }
  const modelFetch = ((input: string | URL, init?: RequestInit) => {
    if (live) {
      if (report.liveAttempts >= maxCalls) return Promise.resolve(new Response(JSON.stringify({ error: { message: 'validation budget exhausted' } }), { status: 429 }))
      report.liveAttempts++
      // What actually went to the real model, for checks that cannot rely on the model's wording.
      lastLiveBody = typeof init?.body === 'string' ? init.body : ''
      // Names only: header values and the body can hold the real key or the prompt.
      let bodyKeys: string[] = []
      try { bodyKeys = Object.keys(JSON.parse(lastLiveBody) as object) } catch { /* not JSON */ }
      requestShapes.push(`${String(input)} headers=${[...new Headers(init?.headers).keys()].join(',')} body=${bodyKeys.join(',')}`)
      lastLiveResponse = Promise.resolve('')
      return net.fetch(String(input), init).then((response) => {
        // A copy of the raw upstream stream, to tell missing upstream fields from dropped ones.
        lastLiveResponse = response.clone().text().catch(() => '')
        const status = response.status
        liveLog.push(lastLiveResponse.then((text) => `${status} ${text.slice(0, 200)}`))
        return response
      }, (error: unknown) => {
        liveLog.push(Promise.resolve(`fetch failed: ${String((error as Error)?.message ?? error).slice(0, 200)}`))
        throw error
      })
    }
    return net.fetch(String(input), init)
  }) as typeof fetch
  const create = (overrides: Partial<PiRuntimeOptions> = {}) => new PiRuntime({
    ...hostLaunch,
    profile,
    defaultWorkspace: workspace,
    fetch: modelFetch,
    acquireInstallation: () => manager.acquire('pi'),
    inspectInstallation: async () => ({ available: true, detail: 'installed' }),
    skillPackages: [{ id: 'gb-pi-skill', directory: join(skillRoot, 'gb-pi-skill') }] as never,
    mcpServers: [{ id: 'fixture', name: 'fixture', enabled: true, assignments: ['pi'] }] as never,
    knowledgeGateway: fakeGateway as never,
    ...overrides
  })

  let runtime: PiRuntime | undefined
  try {
    await stage('bundled-copy', async () => {
      // The copy build/pi-resources.cjs prepares for the installer; a fresh user directory with nothing installed.
      // GB_PI_BUNDLED_PATH: resources/runtimes of a packaged build instead of the development copy.
      const bundledRuntimesPath = process.env.GB_PI_BUNDLED_PATH ?? resolve(hostPath, '..', '..', '..', '.runtime-resources', 'marketplace')
      const shipped = new RuntimeInstallManager({
        userDataPath: join(directory, 'bundled-user-data'),
        getUpdateSource: async () => 'github',
        fetch: (() => Promise.reject(new Error('no network for the bundled copy'))) as typeof fetch,
        bundledRuntimesPath
      })
      const item = (await shipped.getInventory()).runtimes[0]!
      assert.equal(item.state, 'installed', 'run `node build/pi-resources.cjs` first')
      assert.equal(item.source, 'bundled')
      const bundledRuntime = create({ acquireInstallation: () => shipped.acquire('pi') })
      try {
        const result = await collect(bundledRuntime, 'c-bundled', live ? 'Reply with exactly PI-LIVE-OK and nothing else.' : 'SCENARIO:hello')
        assert.match(result.reply, live ? /PI-LIVE-OK/u : /PI-HELLO-41/u)
        return { source: item.source, version: item.installedVersion, ...brief(result) }
      } finally {
        await bundledRuntime.dispose()
      }
    })
    await stage('install-from-registry', async () => {
      const started = Date.now()
      const installed = await manager.install('pi')
      const item = (await manager.getInventory()).runtimes[0]!
      assert.equal(item.state, 'installed')
      return { version: installed.version, installedMiB: +((item.installedBytes ?? 0) / 1048576).toFixed(2), seconds: (Date.now() - started) / 1000 }
    })
    runtime = create()
    if (!live) {
      await stage('text', async () => {
        const result = await collect(runtime!, 'c-text', 'SCENARIO:hello')
        assert.equal(result.reply, 'PI-HELLO-41')
        assert.ok(result.done && result.usage > 0)
        assert.ok(report.forwardedWithRealKey > 0, 'forwarder did not add the real key')
        return brief(result)
      })
      await stage('multi-turn', async () => {
        await collect(runtime!, 'c-memory', 'Remember PI-TOKEN-41. SCENARIO:remember')
        const result = await collect(runtime!, 'c-memory', 'SCENARIO:recall')
        assert.equal(result.reply, 'PI-TOKEN-41')
        return brief(result)
      })
      await stage('history-replay-after-release', async () => {
        await runtime!.releaseConversation('c-memory')
        const result = await collect(runtime!, 'c-memory', 'SCENARIO:recall', {
          history: [{ role: 'user', content: 'Remember PI-TOKEN-41. SCENARIO:remember' }, { role: 'assistant', content: 'READY-41' }]
        })
        assert.equal(result.reply, 'PI-TOKEN-41')
        return brief(result)
      })
      // GoodBuddy message ids, as the renderer sends them.
      const [u1, a1, u2, a2, u3, a3] = Array.from({ length: 6 }, () => crypto.randomUUID())
      const first = { role: 'user' as const, content: 'Remember PI-TOKEN-41. SCENARIO:remember' }
      await stage('same-history-continues-session', async () => {
        await collect(runtime!, 'c-ids', first.content, { history: [], historyMessageIds: [], currentUserMessageId: u1, currentAssistantMessageId: a1 })
        const result = await collect(runtime!, 'c-ids', 'SCENARIO:count-token', {
          history: [first, { role: 'assistant', content: 'READY-41' }],
          historyMessageIds: [u1, a1],
          currentUserMessageId: u2,
          currentAssistantMessageId: a2
        })
        // The live session continues: the token appears once, not again in a replayed history.
        assert.equal(result.reply, 'COUNT=1')
        return brief(result)
      })
      await stage('turns-from-another-runtime-rebuild-session', async () => {
        // u2/a2 were answered by Pi above; u3/a3 stand for a turn answered after switching to another Runtime.
        const result = await collect(runtime!, 'c-ids', 'SCENARIO:recall-other', {
          history: [
            first,
            { role: 'assistant', content: 'READY-41' },
            { role: 'user', content: 'SCENARIO:count-token' },
            { role: 'assistant', content: 'COUNT=1' },
            { role: 'user', content: 'Also remember PI-OTHER-77.' },
            { role: 'assistant', content: 'Noted.' }
          ],
          historyMessageIds: [u1, a1, u2, a2, u3, a3]
        })
        assert.equal(result.reply, 'PI-OTHER-77', 'Pi did not see the turn answered by another Runtime')
        const recount = await collect(runtime!, 'c-ids', 'SCENARIO:count-token', {
          history: [],
          historyMessageIds: undefined
        })
        // Rebuilt once from history: the token is present exactly once.
        assert.equal(recount.reply, 'COUNT=1')
        return brief(result)
      })
      await stage('shell', async () => {
        const result = await collect(runtime!, 'c-shell', 'SCENARIO:shell')
        assert.equal(result.reply, 'SHELL=ok')
        return brief(result)
      })
      await stage('skill', async () => {
        const result = await collect(runtime!, 'c-skill', 'SCENARIO:skill')
        assert.equal(result.reply, 'SKILL-MARKER-5127')
        return brief(result)
      })
      await stage('mcp', async () => {
        const result = await collect(runtime!, 'c-mcp', 'SCENARIO:mcp')
        assert.equal(result.reply, 'MCP=MCP-ECHO:blue-41')
        return { ...brief(result), mcpRejected: report.mcpRejected }
      })
      await stage('upstream-error-then-recover', async () => {
        const failed = await collect(runtime!, 'c-error', 'SCENARIO:error')
        assert.ok(failed.error, 'expected an error')
        const recovered = await collect(runtime!, 'c-error', 'SCENARIO:hello')
        assert.equal(recovered.reply, 'PI-HELLO-41')
        return { error: failed.error.slice(0, 160), recovered: recovered.reply }
      })
      await stage('output-limit-is-reported', async () => {
        const result = await collect(runtime!, 'c-truncated', 'SCENARIO:truncated')
        // The partial text stays visible, but the turn is not reported as completed.
        assert.equal(result.reply, 'PARTIAL-41')
        assert.match(result.error ?? '', /max_tokens/u)
        assert.equal(result.done, false)
        return { reply: result.reply, error: result.error }
      })
      await stage('reasoning-output', async () => {
        const result = await collect(runtime!, 'c-reasoning', 'SCENARIO:reasoning')
        const reasoning = result.events.flatMap((event) => (event.type === 'reasoning' ? [event.delta] : [])).join('')
        assert.equal(result.reply, 'REASONED-41')
        assert.match(reasoning, /THINK-41/u, 'reasoning_content was not forwarded')
        return { ...brief(result), reasoning }
      })
      await stage('tool-running-output', async () => {
        const result = await collect(runtime!, 'c-stream', 'SCENARIO:stream-output')
        const toolEvents = result.events.flatMap((event) => (event.type === 'tool' ? [event] : []))
        const running = toolEvents.filter((event) => event.state === 'running' && event.output)
        const final = toolEvents.at(-1)
        assert.equal(result.reply, 'STREAMED=ok')
        assert.ok(running.length >= 2, `expected running output before completion, got ${running.length}`)
        assert.ok(running.length <= 8, `running output not throttled: ${running.length}`)
        assert.ok(running.every((event) => event.input?.includes('LINE-')), 'running events lost the input')
        assert.equal(final?.state, 'completed')
        assert.ok(final?.input?.includes('setInterval'), 'completed event lost the input')
        assert.ok(final?.output?.includes('LINE-6'), 'completed event missing the final output')
        return { ...brief(result), runningUpdates: running.length, firstRunningOutput: running[0]!.output!.slice(0, 40) }
      })
      await stage('auto-retry-status', async () => {
        const result = await collect(runtime!, 'c-retry', 'SCENARIO:retry')
        const statuses = result.events.flatMap((event) => (event.type === 'status' ? [event.message] : []))
        assert.equal(result.reply, 'RETRIED-41')
        assert.ok(statuses.some((message) => message.includes('正在进行第 1/')), `no retry start: ${statuses.join(' | ')}`)
        assert.ok(statuses.some((message) => message.includes('重试成功')), `no retry end: ${statuses.join(' | ')}`)
        return { ...brief(result), statuses }
      })
      await stage('cancel-command', async () => {
        for (const name of ['pid.txt', 'late.txt']) await unlink(join(workspace, name)).catch(() => undefined)
        const controller = new AbortController()
        const pending = collect(runtime!, 'c-cancel', 'SCENARIO:cancel', { signal: controller.signal })
        const deadline = Date.now() + 30_000
        while (!existsSync(join(workspace, 'pid.txt')) && Date.now() < deadline) await delay(100)
        const pid = Number(await readFile(join(workspace, 'pid.txt'), 'utf8'))
        controller.abort()
        const result = await pending
        await delay(1_500)
        const stillAlive = alive(pid)
        await delay(9_000)
        assert.ok(result.error, 'expected cancellation')
        assert.equal(stillAlive, false, 'command child still running')
        assert.equal(existsSync(join(workspace, 'late.txt')), false, 'late file written')
        const next = await collect(runtime!, 'c-cancel', 'SCENARIO:notice')
        assert.equal(next.reply, 'NOTICE=yes', 'the next turn did not say the previous one was interrupted')
        const after = await collect(runtime!, 'c-cancel', 'SCENARIO:notice')
        assert.equal(after.reply, 'NOTICE=no', 'the interruption notice was repeated')
        return { cancelled: result.error, childStopped: !stillAlive, continued: next.reply, nextTurn: after.reply }
      })
      await stage('uninstall-blocked-while-host-runs', async () => {
        await assert.rejects(manager.uninstall('pi'), /正在使用/u)
        await runtime!.dispose()
        runtime = undefined
        await manager.uninstall('pi')
        assert.equal((await manager.getInventory()).runtimes[0]!.state, 'not-installed')
        await assert.rejects(manager.acquire('pi'), /未安装/u)
        return 'ok'
      })
      await stage('export-import-offline', async () => {
        const archive = join(directory, 'pi.gbruntime')
        await manager.exportArchive('pi', archive)
        await manager.importArchive('pi', archive)
        runtime = create()
        const result = await collect(runtime, 'c-offline', 'SCENARIO:hello')
        assert.equal(result.reply, 'PI-HELLO-41')
        return brief(result)
      })
    } else {
      await stage('live-text', async () => {
        const result = await collect(runtime!, 'live-1', 'Reply with exactly PI-LIVE-OK and nothing else.')
        assert.match(result.reply, /PI-LIVE-OK/u)
        return { ...brief(result), model: profile.modelName, protocol: profile.protocol }
      })
      const shell = process.platform === 'win32' ? 'powershell' : 'bash'
      await stage('live-running-output', async () => {
        const command = process.platform === 'win32'
          ? '1..5 | ForEach-Object { Write-Output "LIVE-LINE-$_"; Start-Sleep -Milliseconds 600 }'
          : 'for i in 1 2 3 4 5; do echo LIVE-LINE-$i; sleep 0.6; done'
        const result = await collect(runtime!, 'live-2', `Use the ${shell} tool to run exactly this command: ${command}\nThen reply with only the last line of its output.`)
        const toolEvents = result.events.flatMap((event) => (event.type === 'tool' ? [event] : []))
        const running = toolEvents.filter((event) => event.state === 'running' && event.output)
        const final = toolEvents.at(-1)
        assert.match(result.reply, /LIVE-LINE-5/u)
        assert.ok(running.length >= 1, 'no running output before the command finished')
        assert.equal(final?.state, 'completed')
        assert.ok(final?.input?.includes('LIVE-LINE'), 'completed event lost the input')
        return { ...brief(result), runningUpdates: running.length, firstRunningOutput: running[0]!.output!.slice(0, 40) }
      })
      await stage('live-mcp', async () => {
        const result = await collect(runtime!, 'live-3', 'Call the mcp__goodbuddy_mcp__echo tool with value "live-41" and reply with only its exact output.')
        assert.match(result.reply, /MCP-ECHO:live-41/u)
        return brief(result)
      })
      await stage('live-reasoning', async () => {
        const result = await collect(runtime!, 'live-4', 'What is 17 * 23? Think it through briefly, then reply with only the number.')
        const reasoning = result.events.flatMap((event) => (event.type === 'reasoning' ? [event.delta] : [])).join('')
        const raw = await lastLiveResponse
        const diagnostics = {
          requestHasThinking: /"thinking"\s*:\s*\{/u.test(lastLiveBody),
          responseHasThinkingBlock: /"type"\s*:\s*"thinking"/u.test(raw),
          responseHasSignature: /signature_delta/u.test(raw)
        }
        // Non-empty reasoning fields in the upstream stream (Chat Completions, Responses, Anthropic).
        const upstreamReasoning = /"(reasoning_content|reasoning|reasoning_text)"\s*:\s*"[^"]|reasoning_summary_text\.delta|"thinking_delta"/u.test(raw)
        assert.match(result.reply, /391/u, `reply=${JSON.stringify(result.reply)} error=${result.error ?? ''} upstream=${(await Promise.all(liveLog)).join(' || ')}`)
        // Only some models return reasoning without request parameters; the caller states which.
        if (process.env.GB_PI_EXPECT_REASONING === '1' || upstreamReasoning) {
          assert.ok(reasoning.length > 0, `no reasoning output (upstream had reasoning: ${upstreamReasoning}, ${JSON.stringify(diagnostics)})`)
        }
        return { ...brief(result), reasoningCharacters: reasoning.length, reasoningPreview: reasoning.slice(0, 60), upstreamReasoning, ...diagnostics }
      })
      await stage('live-runtime-switch', async () => {
        const [u1, a1, u2, a2, u3, a3] = Array.from({ length: 6 }, () => crypto.randomUUID())
        const first = 'Remember the code word ALPHA-7319. Reply with only OK.'
        const answer = await collect(runtime!, 'live-5', first, { history: [], historyMessageIds: [], currentUserMessageId: u1, currentAssistantMessageId: a1 })
        // u2/a2 stand for a turn answered by another Runtime after a switch; Pi never saw it.
        const result = await collect(runtime!, 'live-5', 'Reply with both code words separated by one space and nothing else.', {
          history: [
            { role: 'user', content: first },
            { role: 'assistant', content: answer.reply || 'OK' },
            { role: 'user', content: 'Also remember the second code word BRAVO-5521. Reply with only OK.' },
            { role: 'assistant', content: 'OK' }
          ],
          historyMessageIds: [u1, a1, u2, a2],
          currentUserMessageId: u3,
          currentAssistantMessageId: a3
        })
        assert.ok(lastLiveBody.includes('BRAVO-5521'), 'the other Runtime turn was not sent to the model')
        assert.match(result.reply, /ALPHA-7319/u)
        assert.match(result.reply, /BRAVO-5521/u)
        return brief(result)
      })
      await stage('live-cancel-notice', async () => {
        const controller = new AbortController()
        const command = process.platform === 'win32' ? 'Start-Sleep -Seconds 30; Write-Output LATE' : 'sleep 30; echo LATE'
        let cancelled = ''
        try {
          for await (const event of runtime!.run({
            requestId: crypto.randomUUID(), conversationId: 'live-6', knowledgeLibraryIds: [], knowledgeRetrievalMode: 'auto',
            executionWorkspace: workspace, prompt: `Use the ${shell} tool to run exactly: ${command}\nThen reply with its output.`
          }, controller.signal)) {
            if (event.type === 'tool' && event.state === 'running') controller.abort()
          }
        } catch (error) {
          cancelled = String((error as Error)?.message ?? error)
        }
        assert.ok(cancelled, 'the request was not cancelled')
        const next = await collect(runtime!, 'live-6', 'Reply with only NEXT-OK.')
        assert.ok(lastLiveBody.includes('interrupted the previous turn'), 'the interruption notice was not sent')
        assert.match(next.reply, /NEXT-OK/u)
        return { cancelled: cancelled.slice(0, 80), ...brief(next) }
      })
      // A conversation rebuilt from GoodBuddy history past the 128k window Pi used to assume:
      // Pi clamped max_tokens to its floor (128), cutting every reply and tool call short.
      await stage('live-long-history', async () => {
        // About 540k characters (~135k tokens): past the old 128k guess, below the 200k threshold.
        const filler = Array.from({ length: 1_080 }, (_, index) =>
          `Archive entry ${index}: routine maintenance log for the storage cluster, nothing notable to report today, all checks passed.`
        ).join('\n')
        const history: CollectOptions['history'] = []
        for (let part = 0; part < 4; part++) {
          history.push({ role: 'user', content: `Background notes, part ${part + 1}. Just acknowledge.\n${filler}` })
          history.push({ role: 'assistant', content: 'Acknowledged.' })
        }
        const result = await collect(runtime!, 'live-7', 'Write the integers from 1 to 150 separated by single spaces, then the word END-LONG. Nothing else.', { history })
        const sent = JSON.parse(lastLiveBody || '{}') as { max_tokens?: number; max_output_tokens?: number; max_completion_tokens?: number }
        const maxTokens = sent.max_tokens ?? sent.max_output_tokens ?? sent.max_completion_tokens
        assert.ok(maxTokens !== undefined && maxTokens >= 4_000, `max output tokens sent: ${maxTokens}`)
        assert.match(result.reply, /\b150\b/u, `reply=${JSON.stringify(result.reply.slice(-200))} error=${result.error ?? ''}`)
        assert.match(result.reply, /END-LONG/u)
        const usage = result.events.flatMap((event) => (event.type === 'model-usage' ? [event] : []))
        return { ...brief(result), reply: `${result.reply.slice(0, 30)}…${result.reply.slice(-30)}`, maxTokens, usage: usage.map((event) => ({ input: event.inputTokens, cacheRead: event.cacheReadTokens, cacheWrite: event.cacheWriteTokens, output: event.outputTokens })) }
      })
      // A reply cut at the output limit is reported, not shown as a completed (possibly empty) turn.
      await stage('live-output-limit', async () => {
        const limited = create({ profile: { ...profile, maximumOutputTokens: 16 } })
        try {
          const result = await collect(limited, 'live-8', 'Count from 1 to 200, separated by spaces.')
          assert.match(result.error ?? '', /max_tokens/u, `reply=${JSON.stringify(result.reply)} done=${result.done}`)
          assert.equal(result.done, false)
          return { reply: result.reply.slice(0, 60), error: result.error }
        } finally {
          await limited.dispose()
        }
      })
      // "Open in terminal": the launch the terminal would run, in print mode so no PTY is needed here.
      await stage('live-terminal', async () => {
        const node = process.env.GB_PI_NATIVE_NODE
        assert.ok(node, 'set GB_PI_NATIVE_NODE to a standard Node 22.19+ executable')
        let launch: NativeTerminalLaunch | undefined
        const client = new NativeTerminalClient({
          openModelCallLedger: async (path) => new AgentModelCallLedger(path),
          rootDirectory: join(directory, 'native-clients'),
          nodeExecutable: node,
          bundledRuntimePaths: {} as never,
          acquirePiInstallation: () => manager.acquire('pi'),
          fetcher: modelFetch,
          terminalManager: { create: async (_owner, _request, prepared) => {
            launch = prepared
            return { sessionId: 'live-terminal', state: 'running' } as TerminalSnapshot
          } }
        })
        try {
          await client.open(1, {
            projectId: 'project', projectName: 'Pi live', directory: workspace, runtime: 'pi',
            settings: { piModelProfile: profile } as never,
            mcpServers: [{ name: 'goodbuddy-0', url: `http://127.0.0.1:${mcpPort}/mcp`, headers: { Authorization: `Bearer ${mcpToken}` } }]
          })
          const spec = launch!.spawnSpec
          const agentDir = spec.env.PI_CODING_AGENT_DIR!
          for (const name of ['models.json', 'mcp.json', 'settings.json']) {
            const content = await readFile(join(agentDir, name), 'utf8')
            assert.ok(!content.includes(profile.apiKey ?? '\0') && !content.includes(mcpToken), `${name} holds a secret`)
          }
          const prompt = `First use the ${shell} tool to run exactly: echo PI-TERM-SHELL\n` +
            'Then call the mcp__goodbuddy_0__echo tool with value "green".\n' +
            'Finally reply with the shell output and the echo tool result, nothing else.'
          const text = await new Promise<string>((done, fail) => {
            const child = spawn(spec.executable, [...spec.args, '-p', prompt], { cwd: workspace, env: spec.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
            let out = ''
            const timer = setTimeout(() => { child.kill(); fail(new Error(`timeout: ${out.slice(-600)}`)) }, 180_000)
            child.stdout.on('data', (data) => { out += data })
            child.stderr.on('data', (data) => { out += data })
            child.on('close', (code) => { clearTimeout(timer); if (code === 0) done(out); else fail(new Error(`exit ${code}: ${out.slice(-600)}`)) })
          })
          assert.match(text, /PI-TERM-SHELL/u)
          assert.match(text, /MCP-ECHO:green/u)
          return { reply: text.trim().slice(0, 200) }
        } finally {
          await launch?.dispose()
        }
      })
    }
  } finally {
    await runtime?.dispose()
    modelServer.closeAllConnections()
    mcp.closeAllConnections()
    await Promise.all([modelServer, mcp].map((server) => new Promise((done) => server.close(() => done(undefined)))))
    output({ summary: true, passed: report.stages.filter((s) => s.ok).length, failed: report.stages.filter((s) => !s.ok).length, modelRequests: report.modelRequests, liveAttempts: report.liveAttempts, ...(live ? { requestShapes } : {}) })
    app.exit(report.stages.every((s) => s.ok) ? 0 : 1)
  }
}

main().catch((error) => {
  output({ fatal: String((error as Error)?.stack ?? error).slice(0, 800) })
  app.exit(1)
})
