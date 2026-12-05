// Main's real connection manager against the real daemon controller registry
// and protocol server, joined by an in-memory link that can lose replies.
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AGENT_PROTOCOL_VERSION,
  type AgentFrame,
  type AttachWelcome
} from '../../shared/agent-protocol'
import {
  decodeAgentFrame,
  encodeAgentFrame
} from '../../shared/agent-protocol/frame'
import type {
  SshConnectionLease,
  SshConnectionPoolTarget
} from '../ssh/ssh-connection-pool'
import { verifyAgentInstallationId } from '../ssh/ssh-agent-command'
import type { AgentAttachTransport } from './agent-attach-transport'
import {
  ControllerStateStore,
  type ControllerStateFile,
  type PersistedControllerState
} from './controller-state-store'
import {
  RemoteAgentConnectionManager,
  type RemoteAgentConnection
} from './remote-agent-connection-manager'

type ControllerLease = {
  controllerId: string
  connectionId: string
  generation: number
}
type Recovery = {
  connectionId: string
  outcome: 'started' | 'failed' | 'succeeded'
  reason?: string
}

// Daemon modules live outside the Main tsconfig; load them like the other
// cross-boundary tests do.
const registryModule = '../../agent-daemon/controller-registry'
const journalModule = '../../agent-daemon/event-journal'
const serverModule = '../../agent-daemon/protocol-server'
const { ControllerRegistry } = (await import(registryModule)) as {
  ControllerRegistry: new (options: {
    now: () => number
    leaseMs: number
  }) => {
    attach(controllerId: string): ControllerLease
    disconnect(controllerId: string, generation: number): void
  }
}
const { EventJournal } = (await import(journalModule)) as {
  EventJournal: new (path: string) => { close(): void }
}
const { AgentProtocolServer } = (await import(serverModule)) as {
  AgentProtocolServer: new (options: {
    controllers: unknown
    events: unknown
    status: () => unknown
    methods: Record<string, unknown>
    onRecovery: (recovery: Recovery) => void
  }) => { accept(socket: unknown, controller: ControllerLease): void }
}

/** One-shot fault for the next attach: lose the welcome or one reply. */
type Fault =
  | 'welcome'
  | 'agent/status'
  | 'agent/capabilities'
  | 'controller/resume'

const digest = `sha256:${'a'.repeat(64)}`
const installation = {
  installationId: verifyAgentInstallationId('agent-v1'),
  binaryDigest: digest,
  agentVersion: '1.0.0',
  protocol: AGENT_PROTOCOL_VERSION,
  platform: 'linux' as const,
  architecture: 'x64' as const,
  supervisor: 'detached-on-demand' as const
}
const target: SshConnectionPoolTarget = {
  host: {
    id: 'host-1',
    name: 'Builder',
    hostname: 'builder.example',
    port: 22,
    username: 'goodbuddy',
    authentication: 'password',
    password: 'not-persisted',
    hostKey: {
      algorithm: 'ssh-ed25519',
      publicKeyBase64: 'a2V5',
      fingerprintSha256: `SHA256:${'a'.repeat(43)}`,
      generation: 1
    }
  },
  hostRevision: 1,
  hostKeyGeneration: 1
}

const cleanups: Array<() => Promise<void> | void> = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup()
  }
})

class MemoryStateFile implements ControllerStateFile {
  value?: unknown

  async read(): Promise<unknown | undefined> {
    return structuredClone(this.value)
  }

  async write(value: PersistedControllerState): Promise<void> {
    this.value = structuredClone(value)
  }
}

/** Daemon socket on one side, Main attach transport on the other. */
class Link extends EventEmitter {
  destroyed = false
  /** A hung daemon: the link stays up, but nothing comes back. */
  frozen = false
  readonly #frames: AgentFrame[] = []
  readonly #readers: Array<{
    resolve: (frame: AgentFrame) => void
    reject: (error: unknown) => void
  }> = []
  readonly #closeListeners = new Set<(error: Error) => void>()
  #cutChannel?: string

  constructor(
    readonly welcome: AttachWelcome,
    private readonly loseReplyTo?: string
  ) {
    super()
  }

  // Daemon socket side.
  pause(): this {
    return this
  }

  resume(): this {
    return this
  }

  write(data: Uint8Array, callback?: (error?: Error | null) => void): boolean {
    if (!this.destroyed && !this.frozen) {
      const frame = decodeAgentFrame(data, {
        protocolMajor: AGENT_PROTOCOL_VERSION.major,
        maximumProtocolMinor: AGENT_PROTOCOL_VERSION.minor,
        connectionId: this.welcome.connectionId,
        generation: this.welcome.generation
      })
      if (frame.header.channelId === this.#cutChannel) {
        // The daemon acted on the request; its reply dies with the link.
        this.cut()
      } else {
        const reader = this.#readers.shift()
        if (reader === undefined) {
          this.#frames.push(frame)
        } else {
          reader.resolve(frame)
        }
      }
    }
    queueMicrotask(() => callback?.())
    return true
  }

  destroy(): this {
    this.cut()
    return this
  }

  // Main transport side.
  async send(frame: AgentFrame): Promise<void> {
    if (this.destroyed) {
      throw new Error('link closed')
    }
    if (
      this.loseReplyTo !== undefined &&
      methodOf(frame) === this.loseReplyTo
    ) {
      this.#cutChannel = frame.header.channelId
    }
    this.emit('data', Buffer.from(encodeAgentFrame(frame)))
  }

  receive(): Promise<AgentFrame> {
    const frame = this.#frames.shift()
    if (frame !== undefined) {
      return Promise.resolve(frame)
    }
    if (this.destroyed) {
      return Promise.reject(new Error('link closed'))
    }
    return new Promise((resolve, reject) => {
      this.#readers.push({ resolve, reject })
    })
  }

  onClose(listener: (error: Error) => void): () => void {
    this.#closeListeners.add(listener)
    return () => this.#closeListeners.delete(listener)
  }

  dispose(): void {
    this.cut()
  }

  cut(): void {
    if (this.destroyed) {
      return
    }
    this.destroyed = true
    const error = new Error('link closed')
    for (const reader of this.#readers.splice(0)) {
      reader.reject(error)
    }
    for (const listener of [...this.#closeListeners]) {
      listener(error)
    }
    this.#closeListeners.clear()
    queueMicrotask(() => this.emit('close'))
  }
}

function methodOf(frame: AgentFrame): string | undefined {
  try {
    const value: unknown = JSON.parse(Buffer.from(frame.payload).toString('utf8'))
    return typeof value === 'object' && value !== null && 'method' in value
      ? String(value.method)
      : undefined
  } catch {
    return undefined
  }
}

class Daemon {
  static readonly leaseMs = 60_000
  readonly recoveries: Recovery[] = []
  attaches = 0
  now = 1_000_000
  #boot = 1
  #links: Link[] = []
  #registry = this.#createRegistry()
  #server = this.#createServer()

  constructor(private readonly events: unknown) {}

  get bootId(): string {
    return `boot-${this.#boot}`
  }

  attach(controllerId: string, fault?: Fault): Link {
    this.attaches += 1
    const lease = this.#registry.attach(controllerId)
    if (fault === 'welcome') {
      // The daemon counted the attach, but Main never hears about it.
      this.#registry.disconnect(controllerId, lease.generation)
      throw new Error('Agent attach welcome was lost')
    }
    const link = new Link(
      {
        type: 'goodbuddy-agent-welcome',
        protocol: AGENT_PROTOCOL_VERSION,
        connectionId: lease.connectionId,
        generation: lease.generation,
        installationId: installation.installationId,
        binaryDigest: digest,
        daemonBootId: this.bootId,
        serverNonce: 'server-nonce'
      },
      fault
    )
    this.#links.push(link)
    this.#server.accept(link, lease)
    return link
  }

  cutAll(): void {
    for (const link of this.#links.splice(0)) {
      link.cut()
    }
  }

  freezeAll(): void {
    for (const link of this.#links) {
      link.frozen = true
    }
  }

  restart(): void {
    this.cutAll()
    this.#boot += 1
    this.#registry = this.#createRegistry()
    this.#server = this.#createServer()
  }

  resumed(connectionId: string): boolean {
    return this.recoveries.some(
      (recovery) =>
        recovery.connectionId === connectionId &&
        recovery.outcome === 'succeeded'
    )
  }

  #createRegistry() {
    return new ControllerRegistry({
      now: () => this.now,
      leaseMs: Daemon.leaseMs
    })
  }

  #createServer() {
    const bootId = this.bootId
    return new AgentProtocolServer({
      controllers: this.#registry,
      events: this.events,
      status: () => ({
        state: 'ready',
        installationId: installation.installationId,
        binaryDigest: digest,
        daemonBootId: bootId,
        agentVersion: installation.agentVersion,
        protocol: AGENT_PROTOCOL_VERSION,
        platform: 'linux',
        architecture: 'x64',
        supervisor: 'detached-on-demand',
        remoteUserIdentity: 'user-1',
        draining: false
      }),
      methods: {},
      onRecovery: (recovery) => this.recoveries.push(recovery)
    })
  }
}

type Timing = { heartbeatIntervalMs?: number; attachTimeoutMs?: number }

/** One desktop (Main process) with its own controller identity. */
function desktop(daemon: Daemon, faults: Fault[], timing: Timing) {
  const manager = new RemoteAgentConnectionManager({
    resolver: { resolve: async () => target },
    sshPool: {
      acquire: async () =>
        ({ release: () => undefined }) as unknown as SshConnectionLease,
      disposeHost: () => undefined
    },
    controllerState: new ControllerStateStore(new MemoryStateFile()),
    goodBuddyVersion: '0.11.0',
    idleTimeoutMs: 0,
    ...timing,
    connectTransport: async ({ preface }) =>
      daemon.attach(
        preface.controllerId,
        faults.shift()
      ) as unknown as AgentAttachTransport
  })
  cleanups.push(() => manager.dispose())
  return {
    manager,
    acquire: () => manager.acquire('host-1', installation)
  }
}

function harness(timing: Timing = {}) {
  const root = mkdtempSync(join(tmpdir(), 'goodbuddy-connection-recovery-'))
  const events = new EventJournal(join(root, 'events.sqlite'))
  const daemon = new Daemon(events)
  const faults: Fault[] = []
  cleanups.push(async () => {
    daemon.cutAll()
    await tick()
    events.close()
    rmSync(root, { recursive: true, force: true })
  })
  return {
    daemon,
    faults,
    ...desktop(daemon, faults, timing),
    otherDesktop: () => desktop(daemon, [], timing)
  }
}

type Harness = ReturnType<typeof harness>

async function tick(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

async function until(condition: () => boolean): Promise<void> {
  for (let waited = 0; !condition(); waited += 5) {
    if (waited > 2_000) {
      throw new Error('Condition was not reached')
    }
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

/** Lose the link and arm a fault for the next attach. */
async function dropLink(test: Harness, fault?: Fault): Promise<void> {
  test.daemon.cutAll()
  if (fault !== undefined) {
    test.faults.push(fault)
  }
  await tick()
}

/**
 * Worst case once faults stop: one failed reconnect, one refused resume that
 * retires the entry, then a fresh connect.
 */
async function acquireWithin(
  test: Harness,
  attempts: number
): Promise<RemoteAgentConnection> {
  const errors: string[] = []
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await test.acquire()
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error))
    }
  }
  throw new Error(`No connection after ${attempts} attempts: ${errors.join(' | ')}`)
}

function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

describe('remote Agent connection recovery against the real daemon', () => {
  it('resumes the same controller after a dropped link', async () => {
    const test = harness()
    const before = (await test.acquire()).client.connectionId
    await dropLink(test)

    const after = (await test.acquire()).client.connectionId

    expect(after).not.toBe(before)
    expect(test.daemon.resumed(after)).toBe(true)
  })

  it.each([
    'agent/status',
    'agent/capabilities',
    'controller/resume'
  ] as const)('resumes after the reply to %s is lost mid-reconnect', async (fault) => {
    const test = harness()
    await test.acquire()
    await dropLink(test, fault)

    await expect(test.acquire()).rejects.toMatchObject({
      disposition: 'transient'
    })
    const resumed = await test.acquire()

    expect(test.daemon.resumed(resumed.client.connectionId)).toBe(true)
  })

  it('starts clean when the daemon counted an attach Main never saw', async () => {
    const test = harness()
    await test.acquire()
    await dropLink(test, 'welcome')

    await expect(test.acquire()).rejects.toMatchObject({
      disposition: 'transient'
    })
    await expect(test.acquire()).rejects.toThrow(
      'Agent refused the stable controller generation resume'
    )
    await test.acquire()
    await dropLink(test)
    const resumed = await test.acquire()

    expect(test.daemon.resumed(resumed.client.connectionId)).toBe(true)
  })

  it('starts clean after the daemon restarts', async () => {
    const test = harness()
    await test.acquire()
    test.daemon.restart()
    await tick()

    await expect(test.acquire()).rejects.toThrow(
      'Agent daemon boot changed before controller resume'
    )
    expect((await test.acquire()).status.daemonBootId).toBe('boot-2')
    await dropLink(test)
    const resumed = await test.acquire()

    expect(test.daemon.resumed(resumed.client.connectionId)).toBe(true)
  })

  it('drops a hung daemon connection via heartbeat and resumes', async () => {
    const test = harness({ heartbeatIntervalMs: 20, attachTimeoutMs: 100 })
    const lease = await test.acquire()
    test.daemon.freezeAll()

    await until(() => lease.state === 'offline')
    const resumed = await test.acquire()

    expect(test.daemon.resumed(resumed.client.connectionId)).toBe(true)
  })

  it('reattaches with a fresh lease when an idle lease expires', async () => {
    const test = harness({ heartbeatIntervalMs: 20 })
    const lease = await test.acquire()
    test.daemon.now += Daemon.leaseMs + 1

    // The heartbeat is the only traffic; the daemon closes on the expired lease.
    await until(() => lease.state === 'offline')
    const resumed = await test.acquire()
    expect(test.daemon.resumed(resumed.client.connectionId)).toBe(true)

    // The renewed lease keeps passing heartbeats.
    const attaches = test.daemon.attaches
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(lease.state).toBe('ready')
    expect(test.daemon.attaches).toBe(attaches)
  })

  it('probes on wake instead of waiting for the next heartbeat', async () => {
    const test = harness({ attachTimeoutMs: 100 })
    const lease = await test.acquire()
    test.daemon.freezeAll()

    test.manager.probeConnections()

    await until(() => lease.state === 'offline')
    const resumed = await test.acquire()
    expect(test.daemon.resumed(resumed.client.connectionId)).toBe(true)
  })

  it('shares one reconnect between concurrent callers', async () => {
    const test = harness()
    await test.acquire()
    await dropLink(test)
    const attaches = test.daemon.attaches

    const leases = await Promise.all([
      test.acquire(),
      test.acquire(),
      test.acquire()
    ])

    expect(test.daemon.attaches).toBe(attaches + 1)
    expect(new Set(leases.map((lease) => lease.client.connectionId)).size).toBe(1)
    expect(test.daemon.resumed(leases[0]!.client.connectionId)).toBe(true)
  })

  it('keeps two desktops on one daemon independent', async () => {
    const test = harness()
    const other = test.otherDesktop()
    await Promise.all([test.acquire(), other.acquire()])
    await dropLink(test)

    const [mine, theirs] = await Promise.all([test.acquire(), other.acquire()])

    expect(mine.client.connectionId).not.toBe(theirs.client.connectionId)
    expect(test.daemon.resumed(mine.client.connectionId)).toBe(true)
    expect(test.daemon.resumed(theirs.client.connectionId)).toBe(true)
  })

  const steps = [
    'cut',
    'release',
    'restart',
    'welcome',
    'agent/status',
    'agent/capabilities',
    'controller/resume'
  ] as const

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'recovers from a random fault sequence (seed %i)',
    async (seed) => {
      const test = harness()
      const random = seeded(seed)
      let held = [await test.acquire()]
      for (let index = 0; index < 30; index += 1) {
        const step = steps[Math.floor(random() * steps.length)]!
        if (step === 'release') {
          for (const lease of held.splice(0)) {
            lease.release()
          }
        } else if (step === 'restart') {
          test.daemon.restart()
        }
        await dropLink(
          test,
          step === 'cut' || step === 'release' || step === 'restart'
            ? undefined
            : step
        )

        // Faults stop: Main must reconnect within a bounded number of tries.
        const recovered = await acquireWithin(test, 3)
        expect(test.faults).toEqual([])
        held = held.filter((lease) => lease.state !== 'disposed')
        held.push(recovered)

        // Main now records the daemon's latest attach, so the very next
        // dropped link must resume the same controller.
        await dropLink(test)
        const resumed = await test.acquire()
        expect(
          test.daemon.resumed(resumed.client.connectionId),
          `seed ${seed}, step ${index} (${step})`
        ).toBe(true)
        held.push(resumed)
      }
    }
  )
})
