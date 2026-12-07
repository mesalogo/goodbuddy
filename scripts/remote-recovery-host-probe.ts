// Run the bundled current source on the shared Linux Host. The pipe adapter
// replaces only SSH exec; attach authentication, framing, daemon, controller
// resume and connection pooling are the production implementations.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm, readFile, readdir, readlink, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { Duplex } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { AgentDaemon } from '../src/agent-daemon/daemon'
import { readAgentDiagnostics } from '../src/agent-daemon/diagnostic-log'
import { createProductionRuntimeProtocol } from '../src/agent-daemon/runtime-composition'
import { RuntimeBundleRegistry } from '../src/agent-daemon/runtime-bundle-registry'
import { SemanticPromptStore } from '../src/agent-daemon/semantic-prompt-store'
import { RuntimeOwnerRegistry } from '../src/agent-daemon/runtime-owner-registry'
import { attachRelay } from '../src/agent-daemon/private-endpoint'
import { createLinuxPeerIdentityProvider } from '../src/agent-daemon/peer-identity-provider'
import { readPrivateSecret } from '../src/agent-daemon/managed-paths'
import { AGENT_PROTOCOL_VERSION } from '../src/shared/agent-protocol'
import { ControllerStateStore, JsonControllerStateFile } from '../src/main/remote-agent/controller-state-store'
import { RemoteAgentConnectionManager } from '../src/main/remote-agent/remote-agent-connection-manager'
import { recoverRemoteTaskWithRetry } from '../src/main/remote-agent/remote-task-recovery'
import { AcpRemoteRuntime, RemoteChannelClosedError } from '../src/main/agent/acp-remote-runtime'
import { MemoryRuntimeSessionBindingStore } from '../src/main/agent/runtime-session-binding-store'
import { createProtocolRemoteRuntimeChannel } from '../src/main/remote-agent/protocol-remote-runtime-channel'
import { verifyAgentInstallationId } from '../src/main/ssh/ssh-agent-command'
import type { SshConnectionLease, SshConnectionPoolTarget } from '../src/main/ssh/ssh-connection-pool'

async function main(): Promise<void> {
  assert.equal(process.platform, 'linux')
  if (process.argv[2] === '--relay') {
    const root = process.argv[3]!
    await attachRelay({ socketPath: join(root, 'agent.sock'), secret: readPrivateSecret(join(root, 'state/installation-identity')), input: process.stdin, output: process.stdout })
    return
  }
  const peerIdentityProvider = await createLinuxPeerIdentityProvider({ loadKoffi: async () => createRequire(process.argv[1]!)('koffi') })
  const gatewayReset = process.argv[2] === '--gateway-reset'
  if (gatewayReset) assert(process.env.TMPDIR?.startsWith('/root/tmp/'), 'Use a private Host test directory')
  const root = await mkdtemp(gatewayReset ? join(process.env.TMPDIR!, 'run-') : '/root/tmp/goodbuddy-recovery-validation/run-')
  const runtimeCrash = process.argv[2] === '--runtime-crash'
  const liveChannelBudget = process.argv[2] === '--live-channel-budget'
  const prepareLoss = process.argv[2] === '--prepare-loss'
  const startResponseLoss = process.argv[2] === '--start-response-loss'
  const liveDisconnect = process.argv[2] === '--live-disconnect'
  const realModel = process.argv[2] === '--real-model'
  const reopenChannel = process.argv[2] === '--reopen-channel'
  const closedChannel = process.argv[2] === '--closed-channel' || realModel
  const toolFailure = process.argv[2] === '--tool-failure'
  const providerFailure = process.argv[2] === '--provider-failure'
  const catchUp = process.argv[2] === '--catch-up' || liveChannelBudget || prepareLoss || startResponseLoss || liveDisconnect || closedChannel || toolFailure || reopenChannel || providerFailure || gatewayReset
  const retirement = process.argv[2] === '--retirement' || runtimeCrash || catchUp
  const directRetirement = process.argv[2] === '--direct-retirement'
  const directDisconnect = process.argv[2] === '--direct-disconnect'
  const directShutdown = process.argv[2] === '--direct-shutdown'
  let superseded = false
  const runtimeRoot = process.env.GB_PROBE_RUNTIME_ROOT
  const agentExecutablePath = process.env.GB_PROBE_AGENT_EXECUTABLE
  if (retirement) assert(runtimeRoot && agentExecutablePath, 'Expected installed runtime root and Agent helper executable')
  const installation = { installationId: verifyAgentInstallationId('recovery-probe'), binaryDigest: `sha256:${'a'.repeat(64)}`, agentVersion: '1.0.0', protocol: AGENT_PROTOCOL_VERSION, platform: 'linux' as const, architecture: 'x64' as const, supervisor: 'detached-on-demand' as const, requiredCapabilities: [] }
  const daemon = new AgentDaemon({ ...installation, stateDirectory: join(root, 'state'), socketPath: join(root, 'agent.sock'), peerIdentityProvider,
    ...(directRetirement || directDisconnect || directShutdown ? { isSuperseded: () => superseded } : {}),
    ...(retirement ? {
      isSuperseded: () => superseded,
      runtimeFactory: async context => createProductionRuntimeProtocol({ ...context, runtimeRoot: runtimeRoot!, stateDirectory: join(root, 'state'), architecture: 'x64', agentExecutablePath, installationId: installation.installationId })
    } : {})
  })
  const target = { host: { id: 'probe-host', hostname: 'localhost', port: 22, username: 'root', authentication: 'password', password: 'pipe-adapter-no-ssh-credentials', hostKey: { generation: 1, algorithm: 'ssh-ed25519', publicKeyBase64: 'cHJvYmU=' } }, hostRevision: 1, hostKeyGeneration: 1 } as unknown as SshConnectionPoolTarget
  const children: ReturnType<typeof spawn>[] = []
  let unavailable = false
  let attaches = 0
  const controllerState = new ControllerStateStore(new JsonControllerStateFile(join(root, 'desktop-controller.json')))
  const manager = new RemoteAgentConnectionManager({
    resolver: { resolve: async () => target },
    controllerState,
    goodBuddyVersion: '0.16.10', idleTimeoutMs: 60_000,
    sshPool: {
      disposeHost: async () => {},
      acquire: async () => {
        if (unavailable) throw new Error('injected network outage')
        return {
          release: () => {}, isUsable: () => true,
          openAgentAttach: async () => {
            attaches++
            const child = spawn(process.execPath, [process.argv[1]!, '--relay', root], { stdio: ['pipe', 'pipe', 'pipe'] })
            children.push(child)
            const stream = Duplex.from({ readable: child.stdout!, writable: child.stdin! })
            Object.assign(stream, { stderr: child.stderr, close: () => child.kill() })
            child.once('close', () => stream.destroy())
            child.once('error', error => stream.destroy(error))
            return stream
          }
        } as unknown as SshConnectionLease
      }
    }
  })
  try {
    await daemon.start()
    const first = await manager.acquire('probe-host', installation)
    if (process.argv[2] === '--daemon-restart') {
      const oldBoot = first.status.daemonBootId
      await daemon.stop()
      const replacement = new AgentDaemon({ ...installation, stateDirectory: join(root, 'state'),
        socketPath: join(root, 'agent.sock'), peerIdentityProvider })
      try {
        await replacement.start()
        for (let i = 0; first.state === 'ready' && i < 100; i++) await delay(20)
        // A retained lease (cached Runtime) reconnects to the restarted daemon.
        await first.reconnect()
        assert.equal(first.state, 'ready')
        assert.notEqual(first.status.daemonBootId, oldBoot)
        const fresh = await manager.acquire('probe-host', installation)
        assert.equal(fresh.client, first.client)
        first.release()
        const { handle } = await fresh.client.request('workspace/validate', {
          remoteRootPath: root, requestedAccess: 'read-write', requiredCapabilities: []
        })
        const callId = randomUUID()
        const result = await fresh.client.request('workspace/modelTools', {
          workspaceId: handle.workspaceId, generation: handle.generation,
          action: { kind: 'call', callId, name: 'process_execute', arguments: { command: 'printf fresh-request-after-restart' } }
        })
        assert.equal(result.kind, 'result')
        assert(JSON.stringify(result).includes('fresh-request-after-restart'))
        await fresh.client.request('workspace/modelTools', { workspaceId: handle.workspaceId, generation: handle.generation,
          action: { kind: 'release', callId } })
        fresh.release()
        process.stdout.write(`${JSON.stringify({ passed: true, daemonRestart: true, retainedLeaseReconnected: true, freshRequest: true, attaches, externalModelCalls: 0 })}\n`)
      } finally { await replacement.stop() }
      return
    }
    if (directRetirement || directDisconnect || directShutdown) {
      const request = <T>(method: string, params: unknown) => first.client.request(method as never, params) as Promise<T>
      const { handle } = await request<{ handle: { workspaceId: string; generation: number } }>('workspace/validate', { remoteRootPath: root, requestedAccess: 'read-write', requiredCapabilities: [] })
      const callId = randomUUID()
      const invoke = (action: unknown) => request<import('../src/shared/remote-model-tools-contracts').RemoteModelToolsResult>('workspace/modelTools', { workspaceId: handle.workspaceId, generation: handle.generation, action })
      let retired = false
      void daemon.retired.then(() => { retired = true })
      if (directRetirement) {
        const result = await invoke({ kind: 'call', callId, name: 'process_execute', arguments: { command: "printf '%120000s' x; printf tail" } })
        assert.equal(result.kind, 'result')
        if (result.kind !== 'result') throw new Error('Expected tool output')
        const output = result.result.outputReferences![0]!
        superseded = true
        await delay(750)
        assert.equal(retired, false, 'Completed direct output must survive until release')
        await assert.rejects(invoke({ kind: 'call', callId: randomUUID(), name: 'process_execute', arguments: { command: 'echo unexpected > should-not-exist' } }), /draining/)
        let cursor = 0, copied = ''
        while (cursor < output.totalBytes) {
          const page = await invoke({ kind: 'read', callId, handle: output.handle, cursor })
          assert.equal(page.kind, 'page')
          if (page.kind !== 'page') throw new Error('Expected output page')
          copied += page.page.content
          cursor = page.page.nextCursor
        }
        assert.equal(Buffer.byteLength(copied), output.totalBytes)
        assert(copied.endsWith('tail'))
        await invoke({ kind: 'release', callId })
      } else {
        const pending = invoke({ kind: 'call', callId, name: 'process_execute', arguments: { command: 'echo $$ > parent.pid; sleep 60 & echo $! > child.pid; wait; echo unexpected > should-not-exist' } })
          .then(() => false, () => true)
        let pids: number[] = []
        for (let i = 0; i < 100; i++) {
          try { pids = [Number(await readFile(join(root, 'parent.pid'), 'utf8')), Number(await readFile(join(root, 'child.pid'), 'utf8'))]; if (pids.every(pid => pid > 0)) break } catch { /* waiting for the test process */ }
          await delay(50)
        }
        assert.equal(pids.length, 2)
        superseded = true
        await delay(500)
        assert.equal(retired, false, 'Active direct command must block retirement')
        if (directShutdown) await daemon.stop()
        else children.at(-1)!.kill()
        assert.equal(await pending, true)
        for (let i = 0; !directShutdown && !retired && i < 100; i++) await delay(50)
        for (const pid of pids) assert.throws(() => process.kill(pid, 0), /ESRCH/)
      }
      for (let i = 0; !directShutdown && !retired && i < 100; i++) await delay(50)
      if (!directShutdown) assert.equal(retired, true)
      assert(!(await readdir(root)).includes('should-not-exist'))
      assert(!(await readdir(join(root, 'state'))).some(name => name.startsWith('model-tools-')))
      first.release()
      await daemon.stop()
      process.stdout.write(`${JSON.stringify({ passed: true, directRetirement, directDisconnect, directShutdown, realProcessTree: true, outputCleanup: true, externalModelCalls: 0 })}\n`)
      return
    }
    if (retirement) {
      let scriptedModelCalls = 0
      let toolResultReturned = false
      let realModelCalls = 0
      let realResponseReady = false
      let releaseRealResponse!: () => void
      const realResponseGate = new Promise<void>(resolve => { releaseRealResponse = resolve })
      let resetPhase: 'exhaust' | 'body' | 'recover' = 'exhaust'
      let attempts = 0
      let firstBody = ''
      const server = createServer((modelRequest, response) => {
        if (gatewayReset) {
          void (async () => {
            let body = ''
            for await (const chunk of modelRequest) body += String(chunk)
            attempts++
            if (attempts === 1) firstBody = body
            if (resetPhase === 'body') {
              response.writeHead(200, { 'content-type': 'text/event-stream' }).write('data: {')
              await delay(150)
              modelRequest.socket.resetAndDestroy()
            } else if (resetPhase === 'exhaust' || attempts === 1) {
              assert.equal(body, firstBody, 'Retries must send the same request')
              modelRequest.socket.resetAndDestroy() // after the complete POST, before any response
            } else if (attempts === 2) {
              assert.equal(body, firstBody)
              const tool_calls = [{ index: 0, id: 'probe-read', type: 'function', function: {
                name: 'read', arguments: JSON.stringify({ filePath: join(root, 'fixture.txt') })
              } }]
              const frame = (delta: object, finish_reason: string | null) =>
                `data: ${JSON.stringify({ id: 'probe', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }] })}\n\n`
              response.writeHead(200, { 'content-type': 'text/event-stream' }).end(frame({ tool_calls }, null) + frame({}, 'tool_calls') + 'data: [DONE]\n\n')
            } else {
              assert.equal(attempts, 3, 'Only one post-tool model round is allowed')
              toolResultReturned = JSON.parse(body).messages.some((m: { role: string; content?: unknown }) =>
                m.role === 'tool' && JSON.stringify(m.content)?.includes('GB_GATEWAY_TOOL_OK'))
              assert(toolResultReturned, 'OpenCode must actually read the fixture')
              // Send only the synthetic marker, not Host paths or Runtime history.
              const lines = createInterface({ input: process.stdin })
              try {
                process.stdout.write('{"gatewayToolResult":"GB_GATEWAY_TOOL_OK"}\n')
                const reply = JSON.parse(await lines.question('', { signal: AbortSignal.timeout(90_000) }))
                assert.equal(reply.status, 200)
                realModelCalls++
                response.writeHead(200, { 'content-type': 'text/event-stream' }).end(reply.body)
              } finally { lines.close() }
            }
          })().catch(() => { response.writeHead(502).end('Gateway validation failed') })
          return
        }
        if (providerFailure) {
          scriptedModelCalls++
          if (scriptedModelCalls === 1) {
            // HTTP request reached the provider, but no response reached Agent.
            modelRequest.resume()
            modelRequest.on('end', () => modelRequest.socket.destroy())
            return
          }
        }
        if (realModel) {
          void (async () => {
            assert(realModelCalls < 2, 'Real-model recovery probe allows two provider requests')
            realModelCalls++
            const chunks: Buffer[] = []
            for await (const chunk of modelRequest) chunks.push(Buffer.from(chunk))
            const upstream = await fetch(new URL(modelRequest.url!, process.env.GB_PROBE_MODEL_URL!), {
              method: 'POST', headers: { 'content-type': 'application/json' },
              body: Buffer.concat(chunks), signal: AbortSignal.timeout(90_000)
            })
            assert.equal(upstream.status, 200, `Real provider returned HTTP ${upstream.status}`)
            const bytes = Buffer.from(await upstream.arrayBuffer())
            realResponseReady = true
            // Hold only delivery, not model generation, to deterministically cut
            // the ACP transport while the actual Runtime is awaiting its reply.
            await realResponseGate
            response.writeHead(200, { 'content-type': upstream.headers.get('content-type') ?? 'text/event-stream' })
            response.end(bytes)
          })().catch(() => { response.writeHead(502); response.end('Real model validation failed') })
          return
        }
        if (toolFailure) {
          let body = ''
          modelRequest.on('data', chunk => { body += String(chunk) })
          modelRequest.on('end', () => {
            const payload = JSON.parse(body)
            scriptedModelCalls++
            if (scriptedModelCalls === 2) toolResultReturned = payload.messages.some((message: { role?: string; tool_call_id?: string }) =>
              message.role === 'tool' && message.tool_call_id === 'missing-read')
            response.writeHead(200, { 'content-type': 'text/event-stream' })
            const delta = scriptedModelCalls === 1
              ? { tool_calls: [{ index: 0, id: 'missing-read', type: 'function', function: {
                name: 'read', arguments: JSON.stringify({ filePath: join(root, 'missing-file.txt') })
              } }] }
              : { content: scriptedModelCalls === 2 ? '' : 'OK' }
            response.end(`data: ${JSON.stringify({ id: 'tool-probe', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: 'tool-probe', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: scriptedModelCalls === 1 ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`)
          })
          return
        }
        response.writeHead(200, { 'content-type': 'text/event-stream' })
        response.flushHeaders()
        if (prepareLoss || reopenChannel || providerFailure) {
          response.end(`data: ${JSON.stringify({ id: 'probe', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: 'OK' }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: 'probe', object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
        }
        // Keep this local deterministic model call open until cancellation.
      })
      await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
      try {
        const address = server.address()
        assert(address && typeof address !== 'string')
        const runtime = first.capabilities.runtimes.find(runtime => runtime.runtimeId === 'opencode')
        assert(runtime, 'Installed OpenCode runtime must be advertised')
        const registered = new RuntimeBundleRegistry({ runtimeRoot: runtimeRoot! }).resolve(runtime.runtimeId, runtime.bundleDigest, 'x64')
        const request = <T>(method: string, params: unknown) => first.client.request(method as never, params) as Promise<T>
        const workspace = await request<{ handle: { workspaceIdentity: string } }>('workspace/validate', { remoteRootPath: root, requestedAccess: 'read-write', requiredCapabilities: [] })
        if (catchUp) {
          let starts = 0
          let ready = 0
          let terminal = false
          let losePreparation = false
          let prepareAccepted = 0
          let attachments = 0
          let channels = 0
          let progressConnections = 0
          let interrupt = !prepareLoss && !startResponseLoss && !toolFailure && !reopenChannel && !providerFailure && !gatewayReset
          let exhaust = liveChannelBudget
          const bindings = new MemoryRuntimeSessionBindingStore()
          const controllerId = await controllerState.getControllerId()
          const createInstance = () => new AcpRemoteRuntime({
            runtimeId: 'opencode', label: 'Recovery probe', workspacePath: root,
            bindingStore: bindings, assertHostCurrent: () => {},
            operationTimeoutMs: realModel || gatewayReset ? 110_000 : 30_000,
            identity: {
              controllerId, controllerGeneration: first.client.generation,
              hostId: 'probe-host', hostRevision: 1, hostKeyGeneration: 1,
              workspaceIdentity: workspace.handle.workspaceIdentity, agentInstallationId: installation.installationId,
              daemonBootIdAtOpen: first.status.daemonBootId, runtimeBundleDigest: runtime.bundleDigest,
              runtimeAdapterDigest: registered.entry.runtimeAdapterDigest
            },
            modelProfile: { profileId: 'local-probe', modelProfileDigest: `sha256:${'b'.repeat(64)}`,
              provider: 'openai', baseUrl: `http://127.0.0.1:${address.port}/v1`, model: realModel ? process.env.GB_PROBE_MODEL_NAME! : 'probe-model',
              protocol: realModel ? process.env.GB_PROBE_MODEL_PROTOCOL as 'openai-responses' | 'openai-chat-completions' : 'openai-chat-completions', authentication: 'none', capabilities: { imageInput: false },
              limits: { maximumOutputTokens: realModel ? 1024 : 16, requestTimeoutMilliseconds: realModel ? 120_000 : 60_000 } },
            channelFactory: async (bindingId, transcript) => {
              channels++
              if (transcript) progressConnections++
              const connection = await manager.acquire('probe-host', installation)
              // Production ManagedRemoteRuntimeResources revalidates the workspace
              // on a new transport generation before preparing another prompt.
              const validated = await connection.client.request('workspace/validate', {
                remoteRootPath: root, requestedAccess: 'read-write', requiredCapabilities: []
              })
              assert.equal(validated.handle.workspaceIdentity, workspace.handle.workspaceIdentity)
              const channel = await createProtocolRemoteRuntimeChannel({ connection, transcript, ownedPrompt: process.env.GB_PROBE_LEGACY_BINARY !== '1', releaseConnectionOnClose: true,
                openIdentity: { bindingId, runtimeId: runtime.runtimeId, runtimeBundleDigest: runtime.bundleDigest,
                  workspaceIdentity: workspace.handle.workspaceIdentity } })
              const start = channel.startOwnedPrompt.bind(channel)
              channel.startOwnedPrompt = async input => {
                starts++
                const result = await start(input)
                if (startResponseLoss) {
                  unavailable = true
                  children.at(-1)!.kill()
                  await channel.closed
                  unavailable = false
                  throw new RemoteChannelClosedError('probe lost start response')
                }
                return result
              }
              const prepare = channel.preparePrompt.bind(channel)
              channel.preparePrompt = async input => {
                const result = await prepare(input)
                if (losePreparation) {
                  losePreparation = false
                  prepareAccepted++
                  children.at(-1)!.kill()
                  throw new RemoteChannelClosedError('probe lost prepare response')
                }
                return result
              }
              const attach = channel.attachOwnedPrompt.bind(channel)
              channel.attachOwnedPrompt = async input => { attachments++; return attach(input) }
              const page = channel.pageOwnedPromptTranscript.bind(channel)
              channel.pageOwnedPromptTranscript = async input => {
                if (interrupt) {
                  interrupt = false
                  if (realModel) {
                    for (let i = 0; !realResponseReady && i < 1800; i++) await delay(50)
                    assert(realResponseReady, 'Real model response must arrive before the injected disconnect')
                  }
                  if (closedChannel) {
                    unavailable = true
                    children.at(-1)!.kill()
                    await channel.closed
                    unavailable = false
                  } else if (liveDisconnect) children.at(-1)!.kill()
                  throw new RemoteChannelClosedError('probe transcript interruption')
                }
                if (exhaust) {
                  exhaust = false
                  for (let i = 0; i < 12_300; i++) await first.client.request('agent/status', {})
                }
                return page(input)
              }
              return channel
            }
          })
          let instance = createInstance()
          const prompt = { requestId: randomUUID(), conversationId: randomUUID(), prompt: realModel ? 'Reply exactly RECOVERY_OK. Do not call any tools.' : 'Reply OK.' }
          let answer = ''
          const consume = async (recovering: boolean, signal: AbortSignal) => {
            for await (const event of instance.run({ ...prompt, remoteRecoveryOnly: recovering,
              onRemoteRecoveryReady: () => { ready++; assert.equal(terminal, false) }
            }, signal)) {
              if (event.type === 'text') answer += event.delta
              if (realModel) assert.notEqual(event.type, 'error', 'Real Runtime must complete successfully')
              if (event.type === 'done' || event.type === 'error') terminal = true
            }
          }
          const controller = new AbortController()
          let pending: Promise<unknown> | undefined
          try {
            if (gatewayReset) {
              await writeFile(join(root, 'fixture.txt'), 'GB_GATEWAY_TOOL_OK\n')
              const counts: number[] = []
              for (const phase of ['exhaust', 'body', 'recover'] as const) {
                resetPhase = phase
                attempts = 0
                const events = []
                let error: unknown
                try {
                  for await (const event of instance.run({ ...prompt, requestId: randomUUID(), conversationId: randomUUID(),
                    prompt: 'Read fixture.txt and then reply GB_GATEWAY_OK.' }, AbortSignal.timeout(110_000))) events.push(event)
                } catch (reason) { error = reason }
                const done = events.some(e => e.type === 'done')
                const failures = events.filter(e => e.type === 'error').map(e => e.message).join(' ') + String(error ?? '')
                if (phase === 'recover') {
                  assert.equal(failures, '')
                  assert(done)
                  assert.equal(events.filter(e => e.type === 'text').map(e => e.delta).join('').trim(), 'GB_GATEWAY_OK')
                } else {
                  if (!failures.includes(phase === 'exhaust' ? 'dispatch: ECONNRESET' : 'response-body')) {
                    console.error(JSON.stringify({ phase, attempts, diagnostics: readAgentDiagnostics(join(root, 'state')).slice(-12) }))
                  }
                  assert.equal(done, false)
                  assert.match(failures, phase === 'exhaust' ? /dispatch: ECONNRESET/u : /response-body/u)
                }
                assert.equal(attempts, phase === 'body' ? 1 : 3)
                counts.push(attempts)
              }
              const ledger = new DatabaseSync(join(root, 'state/model-calls.sqlite'), { readOnly: true })
              try {
                const count = (condition: string) => ledger.prepare(`SELECT COUNT(*) AS n FROM agent_model_calls WHERE ${condition}`).get()!.n
                assert.equal(count('1 = 1'), 4)
                assert.equal(count("status = 'outcome-unknown' AND response_delivered = 0"), 2)
                assert.equal(count("status = 'completed' AND response_delivered = 1"), 2)
              } finally { ledger.close() }
              assert.equal(starts, 3)
              assert(toolResultReturned && realModelCalls === 1)
              process.stdout.write(`${JSON.stringify({ passed: true, runtime: runtime.runtimeId, version: registered.entry.runtimeVersion,
                exhaustedAttempts: counts[0], bodyAttempts: counts[1], recoveredRoundAttempts: counts[2]! - 1,
                promptStarts: starts, unknownCalls: 2, acknowledgedCalls: 2, fixtureRead: true, relayedFinalResponses: realModelCalls })}\n`)
              return
            }
            if (providerFailure) {
              const events = []
              let failure: unknown
              try {
                for await (const event of instance.run(prompt, AbortSignal.timeout(30_000))) events.push(event)
              } catch (error) { failure = error }
              const outcome = JSON.stringify(events) + String(failure ?? '')
              assert.match(outcome, /Model provider request failed/)
              assert.doesNotMatch(outcome, /Runtime stopped before|identity-conflict/)
              assert(!events.some(event => event.type === 'done'))
              assert.equal(scriptedModelCalls, 1, 'Uncertain dispatch must not be replayed')
              const followup = []
              for await (const event of instance.run({ ...prompt, requestId: randomUUID() }, AbortSignal.timeout(30_000))) followup.push(event)
              assert(followup.some(event => event.type === 'done'))
              assert(!followup.some(event => event.type === 'error'))
              assert.equal(starts, 2)
              assert.equal(scriptedModelCalls, 2)
              process.stdout.write(`${JSON.stringify({ passed: true, providerFailure, realRuntime: runtime.runtimeId,
                originalErrorPreserved: true, uncertainDispatches: 1, followupCompleted: true, promptStarts: starts, externalModelCalls: 0 })}\n`)
              return
            }
            if (reopenChannel) {
              for (let turn = 0; turn < 3; turn++) {
                const events = []
                for await (const event of instance.run({ ...prompt, requestId: randomUUID() }, AbortSignal.timeout(30_000))) events.push(event)
                assert(events.some(event => event.type === 'done'), `Turn ${turn + 1} must finish`)
                assert(!events.some(event => event.type === 'error'))
                assert.equal((await bindings.getByConversation(prompt.conversationId))?.state, 'ready')
                // Desktop Runtime eviction preserves the ready session binding;
                // another project can keep the shared Host connection alive.
                await instance.dispose()
                instance = createInstance()
              }
              assert.equal(starts, 3)
              assert.equal(attaches, 1, 'All turns must share one healthy connection')
              process.stdout.write(`${JSON.stringify({ passed: true, reopenChannel, realRuntime: runtime.runtimeId, promptStarts: starts, connections: attaches, channels, externalModelCalls: 0 })}\n`)
              return
            }
            if (toolFailure) {
              const events = []
              for await (const event of instance.run(prompt, AbortSignal.timeout(30_000))) events.push(event)
              assert(events.some(event => event.type === 'tool' && event.state === 'failed'))
              assert(events.some(event => event.type === 'done'))
              assert(!events.some(event => event.type === 'error' || (event.type === 'text' && event.delta.trim())))
              assert.equal(toolResultReturned, true, 'Read failure must reach the next model turn')
              assert.equal(scriptedModelCalls, 2)
              const followup = []
              for await (const event of instance.run({ ...prompt, requestId: randomUUID() }, AbortSignal.timeout(30_000))) followup.push(event)
              assert(followup.some(event => event.type === 'done'))
              assert(!followup.some(event => event.type === 'error'))
              assert.equal(starts, 2)
              process.stdout.write(`${JSON.stringify({ passed: true, toolFailure: true, realRuntime: runtime.runtimeId, failedReadPreserved: true, toolResultReturned, completedWithoutLaterText: true, followupCompleted: true, scriptedModelCalls, externalModelCalls: 0 })}\n`)
              return
            }
            if (prepareLoss) {
              await consume(false, AbortSignal.timeout(30_000))
              assert.equal((await bindings.getByConversation(prompt.conversationId))?.state, 'ready')
              assert.equal(starts, 1)
              prompt.requestId = randomUUID()
              losePreparation = true
              await consume(false, AbortSignal.timeout(30_000))
              const binding = await bindings.getByConversation(prompt.conversationId)
              assert.equal(binding?.state, 'ready')
              assert.equal(binding.activePromptOperationId, undefined)
              assert.equal(starts, 2)
              assert.equal(attachments, 0)
              assert.equal(prepareAccepted, 1)
              process.stdout.write(`${JSON.stringify({ passed: true, prepareLoss: true, realRuntime: runtime.runtimeId, priorPromptCompleted: true, prepareAccepted, secondPromptStarts: starts - 1, recoveryAttachments: attachments, bindingState: binding.state, externalModelCalls: 0 })}\n`)
              return
            }
            await assert.rejects(consume(false, AbortSignal.timeout(realModel ? 110_000 : 30_000)), RemoteChannelClosedError)
            pending = consume(true, controller.signal).catch(error => error)
            for (let i = 0; !ready && i < 800; i++) await delay(50)
            assert.equal(ready, 1, 'Catch-up must finish while the real Runtime remains active')
            assert.equal(terminal, false)
            assert.equal(starts, 1, 'Recovery must not resubmit the prompt')
            await delay(500)
            assert.equal(ready, 1)
            assert.equal(terminal, false)
            if (liveChannelBudget) assert.equal(attaches, 1, 'Channel use must not force a reconnect')
            if (closedChannel || startResponseLoss) { assert.equal(channels, 2); assert.equal(attachments, 1); assert.equal(progressConnections, 1) }
            if (realModel) {
              releaseRealResponse()
              const result = await pending
              if (result instanceof Error) throw result
              assert.equal(terminal, true)
              assert.equal(answer.trim(), 'RECOVERY_OK')
              assert.equal(realModelCalls, 1)
              let followup = ''
              let followupDone = false
              for await (const event of instance.run({
                ...prompt, requestId: randomUUID(),
                prompt: 'Reply exactly FOLLOWUP_OK. Do not call any tools.'
              }, AbortSignal.timeout(110_000))) {
                assert.notEqual(event.type, 'error', 'The next message must complete after progress synchronization')
                if (event.type === 'text') followup += event.delta
                if (event.type === 'done') followupDone = true
              }
              assert(followupDone)
              assert.equal(followup.trim(), 'FOLLOWUP_OK')
              assert.equal(starts, 2, 'Only the explicitly sent follow-up may start another task')
              assert.equal(channels, 3, 'The follow-up must replace the progress reader with an execution channel')
              assert.equal(progressConnections, 1)
              assert.equal(attachments, 1)
              assert.equal(realModelCalls, 2)
            }
            process.stdout.write(`${JSON.stringify({ passed: true, catchUp: true, liveChannelBudget, liveDisconnect, closedChannel, startResponseLoss, attaches, channels, progressConnections, attachments, realRuntime: runtime.runtimeId, readyBeforeTerminal: true, promptStarts: starts, realModelCompleted: realModel && terminal, followupCompleted: realModel && realModelCalls === 2, externalModelCalls: realModelCalls })}\n`)
          } finally {
            controller.abort(new Error('probe complete'))
            await pending
            await instance.dispose()
          }
          first.release()
          return
        }
        const channel = await request<{ channelEpoch: string }>('runtime/openAcpChannel', { bindingId: 'retirement-binding', runtimeId: runtime.runtimeId, runtimeBundleDigest: runtime.bundleDigest, workspaceIdentity: workspace.handle.workspaceIdentity })
        const controllerId = await controllerState.getControllerId()
        await request('runtime/preparePrompt', {
          bindingId: 'retirement-binding', operationId: 'retirement-operation', requestId: 'retirement-operation',
          controllerId, controllerGeneration: first.client.generation, connectionGeneration: first.client.generation,
          channelEpoch: channel.channelEpoch, hostId: 'probe-host', hostRevision: 1, hostKeyGeneration: 1,
          workspaceIdentity: workspace.handle.workspaceIdentity, agentInstallationId: installation.installationId,
          runtimeId: runtime.runtimeId, runtimeBundleDigest: runtime.bundleDigest, runtimeAdapterDigest: registered.entry.runtimeAdapterDigest,
          modelProfile: { profileId: 'local-probe', modelProfileDigest: `sha256:${'b'.repeat(64)}`, provider: 'openai', baseUrl: `http://127.0.0.1:${address.port}/v1`, model: 'probe-model', protocol: 'openai-chat-completions', authentication: 'none', capabilities: { imageInput: false }, limits: { maximumOutputTokens: 16, requestTimeoutMilliseconds: 60_000 } },
          promptSequence: 0, deadlineAt: new Date(Date.now() + 60_000).toISOString(), budget: { maximumInputBytes: 4096, maximumOutputBytes: 4096 }
        })
        const started = await request<{ sessionId: string }>('runtime/startPrompt', { bindingId: 'retirement-binding', operationId: 'retirement-operation', requestId: 'retirement-operation', prompt: [{ type: 'text', text: 'Reply OK.' }] })
        if (runtimeCrash) {
          const owners = new RuntimeOwnerRegistry(join(root, 'state/runtime-owners.sqlite'))
          try {
            const entries = owners.listForInstallation(installation.installationId)
            assert.equal(entries.length, 1)
            const identity = entries[0]!.processIdentity!
            assert(identity?.pid > 0)
            assert.equal(await readlink(`/proc/${identity.pid}/cwd`), root)
            process.kill(identity.pid, 'SIGKILL')
          } finally { owners.close() }
          let terminal = false
          for (let i = 0; !terminal && i < 100; i++) {
            const page = await request<{ state: string }>('runtime/pagePromptTranscript', { bindingId: 'retirement-binding', operationId: 'retirement-operation', afterSequence: '0', limit: 100 })
            terminal = page.state === 'failed' || page.state === 'outcome-unknown'
            if (!terminal) await delay(50)
          }
          assert(terminal, 'Runtime crash must produce a non-success terminal')
        } else {
          await request('runtime/escalateCancellation', { bindingId: 'retirement-binding', operationId: 'retirement-operation', requestId: 'retirement-operation', sessionId: started.sessionId, reason: 'requested' })
        }
        let retired = false
        void daemon.retired.then(() => { retired = true })
        superseded = true
        await delay(750)
        assert.equal(retired, false, 'Live Desktop must retain time to ACK')
        children.at(-1)!.kill()
        for (let i = 0; !retired && i < 100; i++) await delay(50)
        assert.equal(retired, true, 'Disconnected cancelled binding must not block retirement')
        await daemon.stop()
        const retained = new SemanticPromptStore(join(root, 'state/semantic-prompts.sqlite'))
        try {
          const page = retained.page({ bindingId: 'retirement-binding', operationId: 'retirement-operation', controllerId, afterSequence: '0', limit: 100 })
          if (runtimeCrash) assert(['failed', 'outcome-unknown'].includes(page.state))
          else assert.equal(page.state, 'cancelled')
          assert(page.events.some(event => event.kind === 'prompt-terminal'))
          assert(BigInt(page.latestSequence) > BigInt(page.acknowledgedSequence))
        } finally { retained.close() }
        process.stdout.write(`${JSON.stringify({ passed: true, retirement: true, runtimeCrash, realRuntime: runtime.runtimeId, cancelledBeforeDisconnect: !runtimeCrash, waitsForConnectedDesktop: true, retiresAfterDisconnect: true, transcriptSurvivesDaemonStop: true, externalModelCalls: 0 })}\n`)
      } finally {
        releaseRealResponse()
        server.closeAllConnections()
        await new Promise<void>(resolve => server.close(() => resolve()))
      }
      first.release()
      return
    }
    const boot = first.status.daemonBootId
    const generation = first.client.generation
    const channelBudget = process.argv[2] === '--channel-budget'
    let completedRequests = 0
    if (channelBudget) {
      for (let i = 0; i < 12_300; i++) {
        await first.client.request('agent/status', {})
        completedRequests++
      }
      assert.equal(first.state, 'ready')
      assert.equal(attaches, 1)
    }
    children.at(-1)!.kill()
    for (let i = 0; first.state === 'ready' && i < 100; i++) await delay(10)
    assert.equal(first.state, 'offline')
    unavailable = true
    let retries = 0
    await recoverRemoteTaskWithRetry(async () => {
      const next = await manager.acquire('probe-host', installation)
      assert.equal(next.status.daemonBootId, boot)
      assert(next.client.generation > generation)
      assert.equal(first.client, next.client)
      const status = await next.client.request('agent/status', {})
      assert.equal((status as { state: string }).state, 'ready')
      next.release()
    }, AbortSignal.timeout(15_000), () => { retries++; unavailable = false })
    assert.equal(retries, 1)
    assert.equal(attaches, 2)
    first.release()
    process.stdout.write(`${JSON.stringify({ passed: true, platform: process.platform, architecture: process.arch, relayDisconnect: !channelBudget, channelBudget, completedRequests, retryAfterOutage: true, retainedLeaseRecovered: true, attaches, retries, modelCalls: 0 })}\n`)
  } finally {
    await manager.dispose()
    for (const child of children) child.kill()
    await daemon.stop()
    await rm(root, { recursive: true, force: true })
  }
}
void main().catch(error => { console.error(error); process.exitCode = 1 })
