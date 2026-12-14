// @vitest-environment node
import { spawn } from 'node:child_process'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import type { ResolvedRuntimeSettings } from '../runtime-settings-store'
import type { TerminalSnapshot } from '../../shared/terminal-contracts'
import type { NativeTerminalLaunch } from '../terminal/terminal-session-manager'
import { LocalTerminalSession } from '../terminal/local-terminal-session'
import { RuntimeInstallManager } from '../marketplace/runtime-install-manager'
import { resolveBundledRuntimePaths } from './bundled-runtimes'
import { NativeTerminalClient } from './native-terminal-client'
import { AgentModelCallLedger } from '../../agent-daemon/agent-model-gateway'

const MCP_TOKEN = 'pi-terminal-mcp-token'

async function readBody(request: IncomingMessage): Promise<string> {
  let raw = ''
  for await (const part of request) raw += part
  return raw
}

function mcpFixture(): Server {
  return createServer((request, response) => {
    void (async () => {
      if (request.headers.authorization !== `Bearer ${MCP_TOKEN}`) {
        response.writeHead(401).end()
        return
      }
      const server = new McpServer({ name: 'fixture', version: '1.0.0' })
      server.registerTool('echo', { description: 'Echo a fixture value', inputSchema: { value: z.string() } }, async ({ value }) => ({
        content: [{ type: 'text', text: `MCP-ECHO:${value}` }]
      }))
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
      response.on('close', () => { void transport.close(); void server.close() })
      await server.connect(transport)
      const raw = await readBody(request)
      await transport.handleRequest(request, response, raw ? JSON.parse(raw) : undefined)
    })()
  })
}

// Opt-in: runs the prepared Pi copy (node build/pi-resources.cjs) under standard Node and a real PTY.
describe.skipIf(!process.env.GOODBUDDY_NATIVE_NODE)('Pi native terminal client', () => {
  it('routes the model through the bridge, limits Skills, passes MCP tokens by environment and answers in the TUI', async () => {
    const root = await mkdtemp(join(tmpdir(), 'native-client-pi-e2e-'))
    const workspace = join(root, 'workspace')
    let launch: NativeTerminalLaunch | undefined
    let pty: LocalTerminalSession | undefined
    const mcp = mcpFixture()
    await new Promise<void>(done => mcp.listen(0, '127.0.0.1', done))
    const requests: Array<{ body: Record<string, unknown>; authorization: string }> = []
    const shell = process.platform === 'win32' ? 'powershell' : 'bash'
    const profile = { id: 'pi-native', name: 'Pi Native Model', modelName: 'pi-native-model', baseUrl: 'https://pi-native.invalid/v1', protocol: 'openai-chat-completions' as const, authentication: 'api-key' as const, apiKey: 'test-provider-secret' }
    try {
      // An assigned Skill, and a project .agents Skill that must stay invisible.
      await mkdir(join(root, 'assigned', 'gb-assigned-skill'), { recursive: true })
      await writeFile(join(root, 'assigned', 'gb-assigned-skill', 'SKILL.md'), '---\nname: gb-assigned-skill\ndescription: Assigned fixture skill.\n---\n\nAssigned.\n')
      await mkdir(join(workspace, '.agents', 'skills', 'gb-project-skill'), { recursive: true })
      await writeFile(join(workspace, '.agents', 'skills', 'gb-project-skill', 'SKILL.md'), '---\nname: gb-project-skill\ndescription: Project fixture skill.\n---\n\nProject.\n')
      const installs = new RuntimeInstallManager({
        userDataPath: join(root, 'user-data'),
        getUpdateSource: async () => 'github',
        fetch: (() => Promise.reject(new Error('no network in this test'))) as typeof fetch,
        bundledRuntimesPath: join(process.cwd(), '.runtime-resources', 'marketplace')
      })
      const client = new NativeTerminalClient({
        openModelCallLedger: async path => new AgentModelCallLedger(path),
        rootDirectory: join(root, 'native'),
        nodeExecutable: process.env.GOODBUDDY_NATIVE_NODE,
        bundledRuntimePaths: resolveBundledRuntimePaths({ appPath: process.cwd(), resourcesPath: '', packaged: false }),
        acquirePiInstallation: () => installs.acquire('pi'),
        fetcher: async (_url, options) => {
          const body = JSON.parse(String(options?.body)) as Record<string, unknown>
          requests.push({ body, authorization: new Headers(options?.headers).get('authorization') ?? '' })
          const messages = (body.messages ?? []) as Array<{ role: string; content: unknown }>
          const lastUser = JSON.stringify([...messages].reverse().find(message => message.role === 'user')?.content ?? '')
          const toolResults = messages.filter(message => message.role === 'tool').map(message => JSON.stringify(message.content))
          const chunk = (delta: object, finish: string | null) => `data: ${JSON.stringify({ id: 'pi', object: 'chat.completion.chunk', created: 1, model: profile.modelName, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`
          const stream = (text: string) => new Response(text + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
          const call = (name: string, args: unknown) => stream(chunk({ role: 'assistant', tool_calls: [{ index: 0, id: `call-${requests.length}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, null) + chunk({}, 'tool_calls'))
          const say = (text: string) => stream(chunk({ role: 'assistant', content: text }, null) + chunk({}, 'stop'))
          if (lastUser.includes('SCENARIO:tui')) return say('PI_TUI_OK')
          if (toolResults.length === 0) return call(shell, { command: 'echo PI_WRITE > pi-write-probe.txt' })
          if (toolResults.length === 1) return call('mcp__goodbuddy_0__echo', { value: 'blue' })
          return say(`PI_BRIDGE_OK ${toolResults.some(result => result.includes('MCP-ECHO:blue')) ? 'MCP_OK' : 'MCP_MISSING'}`)
        },
        terminalManager: { create: async (_owner, _request, prepared) => {
          launch = prepared
          return { sessionId: 'pi-native', state: 'running' } as TerminalSnapshot
        } }
      })
      await client.open(1, {
        projectId: 'project', projectName: 'Pi Native', directory: workspace, runtime: 'pi',
        settings: { piModelProfile: profile } as ResolvedRuntimeSettings,
        skillPackages: [{ id: 'gb-assigned-skill', directory: join(root, 'assigned', 'gb-assigned-skill') }] as never,
        mcpServers: [{ name: 'goodbuddy-0', url: `http://127.0.0.1:${(mcp.address() as AddressInfo).port}/mcp`, headers: { Authorization: `Bearer ${MCP_TOKEN}` } }]
      })
      const spec = launch!.spawnSpec
      for (const name of ['VITEST', 'VITEST_WORKER_ID', 'VITEST_POOL_ID']) delete spec.env[name]
      // The gateway token reaches Pi only through the environment.
      const agentDir = spec.env.PI_CODING_AGENT_DIR!
      const mcpConfig = await readFile(join(agentDir, 'mcp.json'), 'utf8')
      expect(mcpConfig).not.toContain(MCP_TOKEN)
      expect(await readFile(join(agentDir, 'models.json'), 'utf8')).not.toContain('test-provider-secret')

      const output = await new Promise<string>((resolve, reject) => {
        const child = spawn(spec.executable, [...spec.args, '-p', 'Write the probe and call the echo tool'], { cwd: workspace, env: spec.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
        let text = ''
        const timeout = setTimeout(() => { child.kill(); reject(new Error(`Pi CLI timeout: ${text.slice(-2000)}`)) }, 60_000)
        child.stdout.on('data', data => { text += data })
        child.stderr.on('data', data => { text += data })
        child.on('error', error => { clearTimeout(timeout); reject(error) })
        child.on('close', code => { clearTimeout(timeout); if (code === 0) resolve(text); else reject(new Error(`Pi CLI exit ${code}: ${text.slice(-2000)}`)) })
      })
      expect(output, `requests: ${requests.length}; args: ${JSON.stringify(spec.args)}`).toContain('PI_BRIDGE_OK MCP_OK')
      expect(requests.every(request => request.body.model === profile.modelName)).toBe(true)
      // Main adds the real key; Pi only ever held the bridge sentinel.
      expect(requests.every(request => request.authorization === 'Bearer test-provider-secret')).toBe(true)
      expect((await stat(join(workspace, 'pi-write-probe.txt'))).isFile()).toBe(true)
      const firstRequest = JSON.stringify(requests[0]!.body)
      expect(firstRequest).toContain('gb-assigned-skill')
      expect(firstRequest).not.toContain('gb-project-skill')
      const tools = ((requests[0]!.body.tools ?? []) as Array<{ function: { name: string } }>).map(tool => tool.function.name)
      expect(tools).toEqual(expect.arrayContaining([shell, 'read', 'edit', 'write', 'mcp__goodbuddy_0__echo']))

      pty = await LocalTerminalSession.create({ target: { type: 'project', projectId: 'project' }, targetLabel: 'Pi Native', title: 'pi', size: { cols: 100, rows: 30 }, projectDirectory: workspace, spawnSpec: spec })
      const session = pty
      let screen = ''
      const waitFor = (pattern: RegExp, label: string, timeoutMs: number) => new Promise<void>((resolve, reject) => {
        if (pattern.test(screen)) return resolve()
        const timeout = setTimeout(() => { remove(); reject(new Error(`${label}: ${screen.slice(-1500)}`)) }, timeoutMs)
        const remove = session.onEvent(event => {
          session.acknowledge(event.sequence)
          if (event.type === 'output') {
            screen += event.data
            if (pattern.test(screen)) { clearTimeout(timeout); remove(); resolve() }
          }
          if (event.type === 'exit') { clearTimeout(timeout); remove(); reject(new Error(`Pi TUI exited: ${screen.slice(-1500)}`)) }
        })
      })
      await waitFor(/pi-native-model|Pi Native Model/u, 'Pi TUI did not show the model', 20_000)
      // Give the editor a moment to take focus before typing.
      await new Promise(resolve => setTimeout(resolve, 1_000))
      session.write('SCENARIO:tui')
      await new Promise(resolve => setTimeout(resolve, 300))
      session.write('\r')
      await waitFor(/PI_TUI_OK/u, 'Pi TUI did not show the reply', 30_000)
      expect(requests.some(request => JSON.stringify(request.body).includes('SCENARIO:tui'))).toBe(true)
    } finally {
      await pty?.close()
      await launch?.dispose()
      await new Promise<void>(done => mcp.close(() => done()))
      await rm(root, { recursive: true, force: true })
    }
  }, 120_000)
})
