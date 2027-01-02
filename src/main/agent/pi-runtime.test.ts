import { EventEmitter } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { UtilityProcess } from 'electron'
import { afterEach, describe, expect, it } from 'vitest'
import { PI_HOST_PROTOCOL, PI_HOST_PROTOCOL_VERSION, type PiHostCommand, type PiHostEvent } from './pi-host-protocol'
import { PiRuntime, piCompactionReserveTokens, piContextWindow, type PiRuntimeOptions } from './pi-runtime'
import type { RuntimeEvent } from './runtime'

const envelope = { protocol: PI_HOST_PROTOCOL, version: PI_HOST_PROTOCOL_VERSION }

/** A Host that answers start with ready and replays `events` for every prompt. */
function fakeHost(events: PiHostEvent[]) {
  const commands: PiHostCommand[] = []
  const child = new EventEmitter() as EventEmitter & Partial<UtilityProcess>
  child.kill = () => {
    child.emit('exit', 0)
    return true
  }
  child.postMessage = (command: PiHostCommand) => {
    commands.push(command)
    queueMicrotask(() => {
      if (command.type === 'start') {
        child.emit('message', { ...envelope, type: 'ready', piVersion: '1.7.0', tools: [] })
      } else if (command.type === 'prompt') {
        for (const event of events) {
          child.emit('message', { ...envelope, type: 'event', requestId: command.requestId, event })
        }
        child.emit('message', { ...envelope, type: 'settled', requestId: command.requestId, stopReason: 'stop' })
      } else if (command.type === 'shutdown') {
        child.emit('exit', 0)
      }
    })
  }
  return { commands, fork: () => child as unknown as UtilityProcess }
}

const directories: string[] = []
const runtimes: PiRuntime[] = []

afterEach(async () => {
  await Promise.all(runtimes.splice(0).map((runtime) => runtime.dispose()))
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

async function runtime(
  host: ReturnType<typeof fakeHost>,
  overrides: Partial<PiRuntimeOptions> = {}
): Promise<PiRuntime> {
  const root = await mkdtemp(join(tmpdir(), 'goodbuddy-pi-runtime-'))
  directories.push(root)
  const created = new PiRuntime({
    profile: {
      id: '00000000-0000-4000-8000-000000000071',
      name: 'Pi model',
      baseUrl: 'https://model.example/v1',
      modelName: 'pi-model',
      protocol: 'openai-chat-completions',
      authentication: 'api-key',
      apiKey: 'secret',
      imageGenerationQuality: 'auto'
    },
    defaultWorkspace: root,
    hostPath: join(root, 'host.js'),
    agentDir: join(root, 'agent'),
    environment: () => ({}),
    fork: host.fork,
    acquireInstallation: async () => ({ entryPath: join(root, 'pi.js'), release: () => undefined }) as never,
    inspectInstallation: async () => ({ available: true, detail: 'installed' }),
    fetch,
    ...overrides
  })
  runtimes.push(created)
  return created
}

async function collect(pi: PiRuntime): Promise<RuntimeEvent[]> {
  const events: RuntimeEvent[] = []
  for await (const event of pi.run(
    { requestId: 'request-1', conversationId: 'conversation-1', prompt: 'hello' } as never,
    new AbortController().signal
  )) {
    events.push(event)
  }
  return events
}

describe('piCompactionReserveTokens', () => {
  it.each([
    [128_000, undefined, undefined],
    [1_000_000, 200_000, 800_000],
    // A threshold above the window is capped below it.
    [128_000, 200_000, 12_000]
  ])('window %s with threshold %s reserves %s', (window, trigger, reserve) => {
    expect(piCompactionReserveTokens(window, trigger)).toBe(reserve)
  })
})

describe('piContextWindow', () => {
  it('uses the configured window as is', () => {
    expect(piContextWindow({ contextWindowTokens: 1_000_000 }, 32_000, 200_000)).toBe(1_000_000)
  })

  it('without a configured window, leaves full output room up to the compression threshold', () => {
    // A guessed 128k window made Pi clamp max_tokens to its floor once history passed it.
    const window = piContextWindow({}, 32_000, 200_000)
    expect(window).toBe(200_000 + 32_000 + 12_000)
    expect(window - piCompactionReserveTokens(window, 200_000)!).toBe(200_000)
    expect(piContextWindow({}, 16_384, undefined)).toBe(200_000 + 16_384 + 12_000)
  })
})

describe('PiRuntime compaction', () => {
  it('passes the compaction reserve to the Host only when a threshold is set', async () => {
    const withThreshold = fakeHost([])
    await collect(await runtime(withThreshold, {
      compactionTriggerTokens: 200_000,
      profile: {
        id: '00000000-0000-4000-8000-000000000072',
        name: 'Large',
        baseUrl: 'https://model.example/v1',
        modelName: 'large',
        protocol: 'openai-chat-completions',
        authentication: 'api-key',
        apiKey: 'secret',
        imageGenerationQuality: 'auto',
        contextWindowTokens: 1_000_000
      }
    }))
    expect(withThreshold.commands.find((command) => command.type === 'start')).toMatchObject({
      compactionReserveTokens: 800_000,
      model: { contextWindow: 1_000_000 }
    })

    const withoutThreshold = fakeHost([])
    await collect(await runtime(withoutThreshold))
    const start = withoutThreshold.commands.find((command) => command.type === 'start')
    expect(start).toBeDefined()
    expect(start).not.toHaveProperty('compactionReserveTokens')
    expect(start).toMatchObject({ model: { contextWindow: 200_000 + 16_384 + 12_000, maxTokens: 16_384 } })
  })

  it('marks compaction as Pi native and counts compactions in the run', async () => {
    const host = fakeHost([
      { kind: 'compaction', state: 'started' },
      { kind: 'compaction', state: 'completed', tokensBefore: 112_000, tokensAfter: 67_700 },
      { kind: 'compaction', state: 'completed', tokensBefore: 110_000, tokensAfter: 60_000 }
    ])
    const events = (await collect(await runtime(host))).filter(
      (event) => event.type === 'context-compression'
    )
    expect(events).toEqual([
      expect.objectContaining({ state: 'started', scope: 'agent-run', nativeRuntime: 'pi' }),
      expect.objectContaining({
        state: 'completed',
        nativeRuntime: 'pi',
        estimatedBeforeTokens: 112_000,
        estimatedAfterTokens: 67_700,
        compressionCount: 1
      }),
      expect.objectContaining({ state: 'completed', compressionCount: 2 })
    ])
    expect(events[0]).not.toHaveProperty('compressionCount')
  })

  it('forwards cache tokens and marks errored calls as outside the context', async () => {
    const host = fakeHost([
      { kind: 'usage', callId: 'c1', input: 400, output: 20, cacheRead: 600, cacheWrite: 0 },
      { kind: 'usage', callId: 'c2', input: 0, output: 0, cacheRead: 0, cacheWrite: 0, excludeFromContext: true }
    ])
    const events = (await collect(await runtime(host))).filter((event) => event.type === 'model-usage')
    expect(events).toEqual([
      expect.objectContaining({ runtime: 'pi', inputTokens: 400, cacheReadTokens: 600 }),
      expect.objectContaining({ callId: 'c2', excludeFromContext: true })
    ])
    expect(events[0]).not.toHaveProperty('excludeFromContext')
  })

  it('uses the shared operation summary for file tools', async () => {
    const host = fakeHost([
      {
        kind: 'tool',
        callId: 'read-1',
        name: 'read',
        state: 'running',
        input: JSON.stringify({ path: 'src/main.ts', line_start: 10, line_end: 20 })
      },
      {
        kind: 'tool',
        callId: 'read-1',
        name: 'read',
        state: 'completed',
        input: JSON.stringify({ path: 'src/main.ts', line_start: 10, line_end: 20 }),
        output: 'contents'
      },
      {
        kind: 'tool',
        callId: 'write-1',
        name: 'write',
        state: 'completed',
        input: JSON.stringify({ path: 'docs/guide.md', content: '# Guide' }),
        output: 'written'
      }
    ])

    const tools = (await collect(await runtime(host))).filter((event) => event.type === 'tool')
    expect(tools.map((event) => event.summary)).toEqual([
      'src/main.ts',
      'src/main.ts',
      'docs/guide.md'
    ])
  })

  it('maps confirm questions to locale-independent yes/no options and forwards the chosen value', async () => {
    const commands: PiHostCommand[] = []
    const child = new EventEmitter() as EventEmitter & Partial<UtilityProcess>
    child.kill = () => {
      child.emit('exit', 0)
      return true
    }
    child.postMessage = (command: PiHostCommand) => {
      commands.push(command)
      queueMicrotask(() => {
        if (command.type === 'start') {
          child.emit('message', { ...envelope, type: 'ready', piVersion: '1.7.0', tools: [] })
        } else if (command.type === 'prompt') {
          child.emit('message', {
            ...envelope,
            type: 'question',
            requestId: command.requestId,
            questionId: 'pi-q-1',
            kind: 'confirm',
            title: 'Apply patch?',
            options: [],
            allowText: false
          })
        } else if (command.type === 'answer') {
          child.emit('message', { ...envelope, type: 'settled', requestId: 'request-1', stopReason: 'stop' })
        } else if (command.type === 'shutdown') {
          child.emit('exit', 0)
        }
      })
    }
    const pi = await runtime({ commands, fork: () => child as unknown as UtilityProcess })
    const events: RuntimeEvent[] = []
    for await (const event of pi.run(
      { requestId: 'request-1', conversationId: 'conversation-1', prompt: 'hello' } as never,
      new AbortController().signal
    )) {
      events.push(event)
      if (event.type === 'question') {
        expect(event.questions).toEqual([
          {
            header: 'Pi',
            question: 'Apply patch?',
            kind: 'confirm',
            options: [
              { label: 'yes', description: '' },
              { label: 'no', description: '' }
            ],
            multiple: false,
            custom: false
          }
        ])
        await pi.respondToQuestion(event.questionId, [['yes']])
      }
    }
    expect(commands).toContainEqual(expect.objectContaining({ type: 'answer', questionId: 'pi-q-1', value: 'yes' }))
  })
})
