// @vitest-environment node
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AgentOwnedAcpPrompt, ownedPromptStartDigest } from './agent-owned-acp-prompt'
import { createOpenCodeModelBridgeProviderConfig } from './model-bridge-helper'
import { openCodeSubagentPluginSource } from './opencode-subagent-plugin'
import type { RuntimeAcpProcessOwner } from './runtime-acp-backend'
import { SemanticPromptStore } from './semantic-prompt-store'
import { OpenCodeRuntime } from '../main/agent/opencode-runtime'
import type { RuntimeEvent } from '../main/agent/runtime'
import { canonicalJson } from '../shared/agent-protocol/canonical'
import { opencodeOutputLimitError } from '../shared/opencode-output-limit'

const binary = process.env.GOODBUDDY_TEST_OPENCODE_BINARY ?? join(process.cwd(),
  '.runtime-resources', process.arch, process.platform === 'win32' ? 'opencode.exe' : 'opencode')
const configSource = join(process.cwd(), '.runtime-resources', 'opencode-config')

let root: string
let modelOrigin: string
let requests: string[]
let truncatedReplies: number
const model = createServer((request, response) => {
  void (async () => {
    let body = ''
    for await (const chunk of request) body += chunk.toString()
    requests.push(body)
    const call = requests.length
    const written = existsSync(join(root, 'out.txt'))
    const args = JSON.stringify({ filePath: join(root, 'out.txt'), content: 'COMPLETE' })
    const truncated = call <= truncatedReplies
    const events: Array<Record<string, unknown>> = [
      { type: 'message_start', message: { id: `fixture-${call}`, type: 'message', role: 'assistant', model: 'fixture',
        content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: written ? { type: 'text', text: '' }
        : { type: 'tool_use', id: `write-${call}`, name: 'write', input: {} } },
      { type: 'content_block_delta', index: 0, delta: written ? { type: 'text_delta', text: 'ALL_DONE' }
        : { type: 'input_json_delta', partial_json: truncated ? args.slice(0, -6) : args } },
      // The provider ends a truncated tool call without closing its block.
      ...(truncated ? [] : [{ type: 'content_block_stop', index: 0 }]),
      { type: 'message_delta', delta: { stop_reason: truncated ? 'max_tokens' : written ? 'end_turn' : 'tool_use',
        stop_sequence: null }, usage: { output_tokens: 10 } },
      { type: 'message_stop' }
    ]
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    response.end(events.map(event => `event: ${event.type as string}\ndata: ${JSON.stringify(event)}\n\n`).join(''))
  })().catch(() => response.destroy())
})

beforeEach(async () => {
  const base = join(process.cwd(), 'temp', 'opencode-output-limit')
  await mkdir(base, { recursive: true })
  root = await mkdtemp(join(base, 'run-'))
  for (const name of ['TEMP', 'TMP', 'TMPDIR']) vi.stubEnv(name, root)
  requests = []
  await new Promise<void>(resolve => model.listen(0, '127.0.0.1', resolve))
  const address = model.address()
  if (!address || typeof address === 'string') throw new Error('No model port')
  modelOrigin = `http://127.0.0.1:${address.port}`
})

afterEach(async () => {
  vi.unstubAllEnvs()
  model.closeAllConnections()
  await new Promise<void>(resolve => model.close(() => resolve()))
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

// One truncated reply recovers; three exhaust the two automatic continuations.
const scenarios = [['recovers', 1], ['recovers on the last continuation', 2], ['stops', 3]] as const

it.skipIf(!existsSync(binary)).each(scenarios)(
  'desktop OpenCode %s after truncated tool calls', async (_name, truncated) => {
    truncatedReplies = truncated
    const runtime = new OpenCodeRuntime({ embedded: true, binaryPath: '', bundledBinaryPath: binary,
      bundledConfigPath: configSource, sharedCacheRoot: join(root, 'cache'), configPath: '', defaultWorkspace: root,
      modelProfile: { id: crypto.randomUUID(), name: 'Output limit', modelName: 'fixture',
        baseUrl: `${modelOrigin}/v1`, protocol: 'anthropic-messages', authentication: 'api-key', apiKey: 'fixture' } })
    const events: RuntimeEvent[] = []
    let failure: unknown
    try {
      for await (const event of runtime.run({ requestId: crypto.randomUUID(), conversationId: crypto.randomUUID(),
        prompt: 'Write the file.' }, AbortSignal.timeout(45_000))) events.push(event)
    } catch (error) { failure = error } finally { await runtime.dispose() }
    const continued = events.filter(event => event.type === 'tool' && event.state === 'recoverable')
    // Proves the fixture reproduces the reported failure, not OpenCode's own recovery.
    expect(events.filter(event => event.type === 'tool' && event.state === 'failed' &&
      event.error === 'Tool execution aborted')).toHaveLength(truncated)
    if (truncated === 3) {
      expect((failure as Error).message).toBe(opencodeOutputLimitError)
      expect(requests).toHaveLength(3)
      expect(continued).toHaveLength(2)
      expect(existsSync(join(root, 'out.txt'))).toBe(false)
      return
    }
    expect(failure).toBeUndefined()
    expect(requests).toHaveLength(truncated + 2)
    expect(requests[1]).toContain('hit the output token limit')
    expect(continued).toHaveLength(truncated)
    expect(await readFile(join(root, 'out.txt'), 'utf8')).toBe('COMPLETE')
    expect(events.some(event => event.type === 'text' && event.delta.includes('ALL_DONE'))).toBe(true)
    expect(events.at(-1)?.type).toBe('done')
  }, 60_000)

it.skipIf(!existsSync(binary)).each(scenarios)(
  'GoodBuddy Agent OpenCode %s after truncated tool calls', async (_name, truncated) => {
    truncatedReplies = truncated
    await mkdir(join(root, 'state'), { mode: 0o700 })
    const configDirectory = join(root, 'config', 'opencode')
    await cp(configSource, configDirectory, { recursive: true })
    const pluginPath = join(root, 'plugin.mjs')
    await writeFile(pluginPath, openCodeSubagentPluginSource())
    const config = createOpenCodeModelBridgeProviderConfig({ protocol: 'anthropic-messages',
      model: 'fixture', loopbackOrigin: `${modelOrigin}/${'a'.repeat(43)}` })
    const child = spawn(binary, ['acp'], { cwd: root, stdio: 'pipe', env: {
      ...process.env, OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...config, permission: 'allow',
        plugin: [pathToFileURL(pluginPath).href] }),
      OPENCODE_CONFIG_DIR: configDirectory, OPENCODE_DISABLE_PROJECT_CONFIG: 'true',
      OPENCODE_DISABLE_MODELS_FETCH: 'true', OPENCODE_DISABLE_AUTOUPDATE: 'true',
      XDG_DATA_HOME: join(root, 'data'), XDG_STATE_HOME: join(root, 'state'), XDG_CONFIG_HOME: join(root, 'config')
    } })
    let stderr = ''
    child.stderr.on('data', data => { stderr += data.toString() })
    const transcript = new SemanticPromptStore(join(root, 'state', 'prompts.sqlite'))
    const ids = { bindingId: 'binding', operationId: 'operation', requestId: 'operation' }
    transcript.prepare({ ...ids, controllerId: 'controller',
      preparationDigest: `sha256:${'a'.repeat(64)}`, promptSequence: 0 })
    const owner = new AgentOwnedAcpPrompt({ bindingId: 'binding', controllerId: 'controller',
      workspaceDirectory: root, transcript, completePrompt: () => undefined,
      process: {
        writeStdin: async (data: Uint8Array) => { child.stdin.write(data) },
        subscribeOutput: (listener: (event: { stream: string; data: Uint8Array }) => void) => {
          const onData = (data: Uint8Array) => listener({ stream: 'stdout', data })
          child.stdout.on('data', onData)
          return () => { child.stdout.off('data', onData) }
        },
        subscribeExit: (listener: () => void) => { child.on('exit', listener); return () => { child.off('exit', listener) } }
      } as unknown as RuntimeAcpProcessOwner })
    try {
      const request = { ...ids, prompt: [{ type: 'text' as const, text: 'Write the file.' }] }
      await owner.start(request, ownedPromptStartDigest(canonicalJson(request)))
      await expect.poll(() => transcript.attach('binding', 'operation', 'controller').state,
        { timeout: 40_000, interval: 50 }).not.toBe('running')
      const events = JSON.stringify(transcript.page({ bindingId: 'binding', operationId: 'operation',
        controllerId: 'controller', afterSequence: '0', limit: 100 }).events)
      const state = transcript.attach('binding', 'operation', 'controller').state
      expect(events).toContain('Tool execution aborted')
      expect(events).not.toContain('goodbuddyOutputLimit')
      expect({ state, requests: requests.length }, stderr).toEqual(truncated === 3
        ? { state: 'failed', requests: 3 } : { state: 'completed', requests: truncated + 2 })
      if (truncated === 3) {
        expect(events).toContain(opencodeOutputLimitError)
        expect(existsSync(join(root, 'out.txt'))).toBe(false)
      } else {
        expect(events).toContain('ALL_DONE')
        expect(await readFile(join(root, 'out.txt'), 'utf8')).toBe('COMPLETE')
      }
    } finally {
      owner.close()
      child.kill()
      if (child.exitCode === null && child.signalCode === null) {
        await new Promise<void>(resolve => child.once('exit', () => resolve()))
      }
      transcript.close()
    }
  }, 60_000)
