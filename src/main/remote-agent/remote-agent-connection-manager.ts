import { createHash, createHmac, randomBytes } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import {
  AGENT_PROTOCOL_VERSION,
  agentCapabilitySchema,
  daemonCapabilitiesSchema,
  daemonStatusSchema,
  protocolVersionSchema,
  sha256DigestSchema,
  type DaemonCapabilities,
  type DaemonStatus
} from '../../shared/agent-protocol'
import type {
  SshConnectionLease,
  SshConnectionPoolTarget
} from '../ssh/ssh-connection-pool'
import {
  verifyAgentInstallationId,
  type VerifiedAgentInstallationId
} from '../ssh/ssh-agent-command'
import { defaultSystemAgent } from '../ssh/ssh-transport'
import {
  AgentAttachTransport,
  AgentAttachTransportError
} from './agent-attach-transport'
import {
  AgentProtocolClient,
  type AgentProtocolClientError
} from './agent-protocol-client'
import type {
  DesktopDiagnosticFailureObserver
} from '../desktop-diagnostics'
import {
  ControllerStateStore,
  type ControllerAcpRecoveryBinding,
  type ControllerConnectionState
} from './controller-state-store'
import type {
  SshHostAgentConnectionState,
  SshHostAgentConnectionStatus
} from '../../shared/ssh-host-contracts'

const DEFAULT_IDLE_TIMEOUT_MS = 60_000
const DEFAULT_ATTACH_TIMEOUT_MS = 10_000
const DEFAULT_HEARTBEAT_INTERVAL_MS = 30_000
const MAXIMUM_CONNECTIONS = 32

export interface RemoteAgentTargetResolver {
  resolve(hostId: string): Promise<SshConnectionPoolTarget>
}

export interface RemoteAgentSshPool {
  acquire(
    target: SshConnectionPoolTarget,
    signal?: AbortSignal
  ): Promise<SshConnectionLease>
  disposeHost(hostId: string): void
}

export type RemoteAgentInstallationIdentity = {
  installationId: VerifiedAgentInstallationId
  binaryDigest: string
  agentVersion?: string
  protocol?: {
    major: number
    minor: number
  }
  platform: 'linux' | 'darwin'
  architecture: 'x64' | 'arm64'
  supervisor: 'detached-on-demand'
  requiredCapabilities?: ReadonlyArray<{
    name: string
    minimumVersion?: number
    exactVersion?: number
    critical?: boolean
  }>
}

export type RemoteAgentConnectionIdentity = {
  cacheKey: string
  hostId: string
  hostRevision: number
  hostKeyGeneration: number
  remoteUsername: string
  installationId: string
  binaryDigest: string
  protocolMajor: number
  protocolMinor: number
}

export type RemoteAgentConnectionState =
  | 'connecting'
  | 'ready'
  | 'offline'
  | 'terminal'
  | 'disposed'

export interface RemoteAgentConnection {
  readonly identity: RemoteAgentConnectionIdentity
  readonly status: DaemonStatus
  readonly capabilities: DaemonCapabilities
  readonly client: AgentProtocolClient
  readonly state: RemoteAgentConnectionState
  refreshCapabilities(signal?: AbortSignal): Promise<DaemonCapabilities>
  reconnect(signal?: AbortSignal): Promise<void>
  onClientChange?(listener: () => void): () => void
  updateAcpBinding(
    bindingId: string,
    binding: ControllerAcpRecoveryBinding | undefined
  ): Promise<void>
  flushAcpBindings(): Promise<void>
  release(): void
}

export class RemoteAgentConnectionError extends Error {
  constructor(
    message: string,
    readonly disposition: 'transient' | 'terminal',
    readonly reason:
      | 'network'
      | 'host-invalidated'
      | 'host-identity'
      | 'authentication'
      | 'installation'
      | 'protocol'
      | 'daemon-status'
      | 'platform'
      | 'capability'
      | 'shutdown',
    readonly cause?: unknown
  ) {
    super(message)
    this.name = 'RemoteAgentConnectionError'
  }
}

type ActiveConnection = {
  sshLease: SshConnectionLease
  transport: AgentAttachTransport
  client: AgentProtocolClient
  status: DaemonStatus
  capabilities: DaemonCapabilities
  /** Stops close tracking and the heartbeat. */
  unsubscribeClose: () => void
  probing?: boolean
}

type ConnectionEntry = {
  key: string
  stateKey: string
  hostId: string
  identity: RemoteAgentConnectionIdentity
  installation: RemoteAgentInstallationIdentity
  target: SshConnectionPoolTarget
  controller: AbortController
  connectPromise: Promise<ActiveConnection>
  reconnectPromise?: Promise<void>
  capabilityRefreshPromise?: Promise<DaemonCapabilities>
  connection?: ActiveConnection
  connectionState: RemoteAgentConnectionState
  failure?: RemoteAgentConnectionError
  refs: number
  waiters: number
  idleTimer?: ReturnType<typeof setTimeout>
  clientChangeListeners: Set<() => void>
}

export class RemoteAgentConnectionManager {
  readonly #resolver: RemoteAgentTargetResolver
  readonly #sshPool: RemoteAgentSshPool
  readonly #controllerState: ControllerStateStore
  readonly #connectTransport: typeof AgentAttachTransport.connect
  readonly #createProtocolClient: (
    transport: AgentAttachTransport
  ) => AgentProtocolClient
  readonly #goodBuddyVersion: string
  readonly #idleTimeoutMs: number
  readonly #attachTimeoutMs: number
  readonly #heartbeatIntervalMs: number
  readonly #observeFailure:
    | DesktopDiagnosticFailureObserver
    | undefined
  readonly #identityKey = randomBytes(32)
  readonly #entries = new Map<string, ConnectionEntry>()
  readonly #hostConnectionStates = new Map<
    string,
    SshHostAgentConnectionState
  >()
  readonly #hostConnectionListeners = new Set<
    (status: SshHostAgentConnectionStatus) => void
  >()
  #disposed = false

  constructor(options: {
    resolver: RemoteAgentTargetResolver
    sshPool: RemoteAgentSshPool
    controllerState: ControllerStateStore
    goodBuddyVersion: string
    idleTimeoutMs?: number
    attachTimeoutMs?: number
    heartbeatIntervalMs?: number
    connectTransport?: typeof AgentAttachTransport.connect
    createProtocolClient?: (
      transport: AgentAttachTransport
    ) => AgentProtocolClient
    observeFailure?: DesktopDiagnosticFailureObserver
  }) {
    this.#resolver = options.resolver
    this.#sshPool = options.sshPool
    this.#controllerState = options.controllerState
    this.#connectTransport =
      options.connectTransport ?? AgentAttachTransport.connect
    this.#createProtocolClient =
      options.createProtocolClient ??
      ((transport) => new AgentProtocolClient(transport))
    this.#goodBuddyVersion = options.goodBuddyVersion
    this.#idleTimeoutMs =
      options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS
    this.#attachTimeoutMs =
      options.attachTimeoutMs ?? DEFAULT_ATTACH_TIMEOUT_MS
    this.#heartbeatIntervalMs =
      options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS
    this.#observeFailure = options.observeFailure
    if (
      this.#goodBuddyVersion.length < 1 ||
      Buffer.byteLength(this.#goodBuddyVersion, 'utf8') > 64
    ) {
      throw new Error('Invalid GoodBuddy version for Agent attach')
    }
    if (
      !Number.isSafeInteger(this.#idleTimeoutMs) ||
      this.#idleTimeoutMs < 0 ||
      !Number.isSafeInteger(this.#attachTimeoutMs) ||
      this.#attachTimeoutMs < 1 ||
      this.#attachTimeoutMs > 60_000 ||
      !Number.isSafeInteger(this.#heartbeatIntervalMs) ||
      this.#heartbeatIntervalMs < 1
    ) {
      throw new RangeError('Invalid remote Agent connection timeout')
    }
  }

  async acquire(
    hostId: string,
    installationInput: RemoteAgentInstallationIdentity,
    signal?: AbortSignal
  ): Promise<RemoteAgentConnection> {
    if (this.#disposed) {
      throw terminalError(
        'Remote Agent connection manager is closed',
        'shutdown'
      )
    }
    signal?.throwIfAborted()
    const installation = validateInstallation(installationInput)
    let target: SshConnectionPoolTarget
    let identity: RemoteAgentConnectionIdentity
    try {
      // One atomic resolver call supplies the complete current host target.
      target = await this.#resolver.resolve(hostId)
      signal?.throwIfAborted()
      if (target.host.id !== hostId) {
        throw terminalError(
          'Resolved SSH Host identity does not match the request',
          'host-identity'
        )
      }
      identity = this.#identity(target, installation)
    } catch (error) {
      const classified = classifyConnectionError(error)
      if (!signal?.aborted) {
        this.#reportFailure(
          'connect',
          `remote.connection.${classified.reason}`,
          classified
        )
      }
      throw error
    }
    let entry = this.#entries.get(identity.cacheKey)
    if (entry === undefined) {
      if (this.#entries.size >= MAXIMUM_CONNECTIONS) {
        throw new RemoteAgentConnectionError(
          'Remote Agent connection cache is full',
          'transient',
          'network'
        )
      }
      const controller = new AbortController()
      entry = {
        key: identity.cacheKey,
        stateKey: recoveryStateKey(target, installation),
        hostId,
        identity,
        installation,
        target,
        controller,
        connectPromise: Promise.resolve(undefined as never),
        connectionState: 'connecting',
        refs: 0,
        waiters: 0,
        clientChangeListeners: new Set()
      }
      entry.connectPromise = this.#connect(entry, target, false)
      this.#entries.set(identity.cacheKey, entry)
      this.#syncHostConnectionState(hostId)
    } else if (
      entry.connectionState === 'terminal' ||
      entry.connectionState === 'disposed'
    ) {
      throw (
        entry.failure ??
        terminalError('Remote Agent connection is not reusable', 'protocol')
      )
    }
    if (entry.idleTimer !== undefined) {
      clearTimeout(entry.idleTimer)
      entry.idleTimer = undefined
    }
    entry.waiters += 1
    try {
      // Offline entries may still have leases held by other sessions. Waiting
      // for their previous connectPromise cannot reopen the transport.
      if (entry.connectionState === 'offline' || entry.reconnectPromise) {
        await this.#reconnect(entry, signal)
      } else {
        await waitForShared(entry.connectPromise, signal)
      }
      if (
        this.#disposed ||
        this.#entries.get(entry.key) !== entry ||
        entry.connectionState !== 'ready'
      ) {
        throw new RemoteAgentConnectionError(
          'Remote Agent connection request became stale',
          'transient',
          'network'
        )
      }
      this.#validateCallerCapabilities(
        installation,
        entry.connection!.capabilities
      )
      entry.refs += 1
      return this.#lease(entry, installation)
    } finally {
      entry.waiters -= 1
      if (entry.waiters === 0 && entry.refs === 0) {
        if (entry.connectionState === 'connecting') {
          this.#disposeEntry(entry)
        } else {
          this.#scheduleIdle(entry)
        }
      }
    }
  }

  getHostConnectionState(
    hostId: string
  ): SshHostAgentConnectionState {
    return this.#hostConnectionStates.get(hostId) ?? 'disconnected'
  }

  #deriveHostConnectionState(
    hostId: string,
    emptyState: SshHostAgentConnectionState = 'disconnected'
  ): SshHostAgentConnectionState {
    const states = [...this.#entries.values()]
      .filter((entry) => entry.hostId === hostId)
      .map((entry) => entry.connectionState)
    if (states.includes('ready')) {
      return 'ready'
    }
    if (states.includes('connecting')) {
      return 'connecting'
    }
    if (
      states.includes('offline') ||
      states.includes('terminal')
    ) {
      return 'error'
    }
    return emptyState
  }

  onHostConnectionStateChange(
    listener: (status: SshHostAgentConnectionStatus) => void
  ): () => void {
    this.#hostConnectionListeners.add(listener)
    return () => this.#hostConnectionListeners.delete(listener)
  }

  async invalidateHost(hostId: string): Promise<void> {
    for (const entry of [...this.#entries.values()]) {
      if (entry.hostId === hostId) {
        entry.failure = terminalError(
          'SSH Host was invalidated',
          'host-invalidated'
        )
        entry.connectionState = 'terminal'
        this.#disposeEntry(entry)
      }
    }
    this.#syncHostConnectionState(hostId)
    this.#sshPool.disposeHost(hostId)
    await this.#controllerState.invalidateHost(hostId)
  }

  async dispose(): Promise<void> {
    if (this.#disposed) {
      return
    }
    this.#disposed = true
    for (const entry of [...this.#entries.values()]) {
      entry.failure = terminalError(
        'Remote Agent connection manager was shut down',
        'shutdown'
      )
      this.#disposeEntry(entry)
    }
    this.#hostConnectionListeners.clear()
    await this.#controllerState.flush()
    this.#controllerState.dispose()
  }

  async #connect(
    entry: ConnectionEntry,
    target: SshConnectionPoolTarget,
    requireExactResume: boolean
  ): Promise<ActiveConnection> {
    let sshLease: SshConnectionLease | undefined
    let transport: AgentAttachTransport | undefined
    let client: AgentProtocolClient | undefined
    const connectionTimer = setTimeout(() => {
      entry.controller.abort(
        new RemoteAgentConnectionError(
          'Remote Agent readiness handshake timed out',
          'transient',
          'network'
        )
      )
    }, this.#attachTimeoutMs)
    try {
      const controllerId =
        await this.#controllerState.getControllerId()
      sshLease = await this.#sshPool.acquire(
        target,
        entry.controller.signal
      )
      transport = await this.#connectTransport({
        sshLease,
        installationId: entry.installation.installationId,
        preface: {
          type: 'goodbuddy-agent-attach',
          protocol: protocolVersion(entry.installation),
          goodBuddyVersion: this.#goodBuddyVersion,
          controllerId,
          clientNonce: randomBytes(24).toString('hex'),
          hostRevision: target.hostRevision,
          hostKeyGeneration: target.hostKeyGeneration
        },
        signal: entry.controller.signal,
        timeoutMs: this.#attachTimeoutMs
      })
      this.#validateWelcome(entry, transport)
      client = this.#createProtocolClient(transport)
      let previous = await this.#controllerState.getConnection(
        entry.stateKey
      )
      if (
        previous !== undefined &&
        previous.daemonBootId === transport.welcome.daemonBootId &&
        !this.#isStale(entry)
      ) {
        // The daemon has already counted this attach as the latest generation.
        // Record it now, so a failure later in connect cannot leave Main one
        // generation behind. Recovery bindings are preserved; `previous` keeps
        // the predecessor needed for the resume below.
        await this.#controllerState.updateConnectionPreservingRecovery({
          ...previous,
          previousConnectionId: client.connectionId,
          previousGeneration: client.generation
        })
      }
      const requestOptions = { signal: entry.controller.signal }
      const status = daemonStatusSchema.parse(
        await client.request('agent/status', {}, requestOptions)
      )
      const capabilities = daemonCapabilitiesSchema.parse(
        await client.request('agent/capabilities', {}, requestOptions)
      )
      this.#validateDaemon(entry, transport, status, capabilities)
      if (previous !== undefined) {
        const bootChanged =
          previous.daemonBootId !== transport.welcome.daemonBootId
        const capabilityChanged =
          previous.capabilityGeneration !== capabilities.generation
        const resumable =
          !bootChanged &&
          !capabilityChanged &&
          (await this.#resume(
            client,
            previous,
            transport.welcome.daemonBootId,
            capabilities.generation,
            entry.controller.signal
          ))
        if (!resumable && requireExactResume) {
          const error = bootChanged
            ? terminalError('Agent daemon boot changed before controller resume', 'daemon-status')
            : capabilityChanged
              ? terminalError('Agent capability generation changed before controller resume', 'capability')
              : terminalError('Agent refused the stable controller generation resume', 'protocol')
          // The predecessor can no longer resume, but a new request may connect
          // to this validated daemon. Do not poison the shared acquisition cache.
          entry.failure = error
          this.#reportFailure('connect', `remote.connection.${error.reason}`, error)
          this.#disposeEntry(entry)
          throw error
        } else if (!resumable) {
          // Stale predecessor (e.g. an attach the daemon counted but Main never
          // persisted). Start fresh so the refusal cannot become sticky.
          previous = undefined
        }
      }
      if (this.#isStale(entry)) {
        throw new RemoteAgentConnectionError(
          'Remote Agent connection request became stale',
          'transient',
          'network'
        )
      }
      const active: ActiveConnection = {
        sshLease,
        transport,
        client,
        status,
        capabilities,
        unsubscribeClose: () => undefined
      }
      const unsubscribeClose = client.onClose((error) => {
        this.#connectionClosed(entry, error)
      })
      const heartbeat = setInterval(() => {
        void this.#probe(entry, active)
      }, this.#heartbeatIntervalMs)
      heartbeat.unref?.()
      active.unsubscribeClose = () => {
        clearInterval(heartbeat)
        unsubscribeClose()
      }
      entry.connection = active
      entry.connectionState = 'ready'
      entry.failure = undefined
      await this.#persistConnection(
        entry,
        active,
        previous,
        previous !== undefined
      )
      this.#syncHostConnectionState(entry.hostId)
      for (const listener of entry.clientChangeListeners) {
        try {
          listener()
        } catch {
          // One retained lease cannot invalidate the shared client swap.
        }
      }
      return active
    } catch (error) {
      const published = entry.connection
      if (published !== undefined && published.client === client) {
        published.unsubscribeClose()
        entry.connection = undefined
      }
      client?.dispose()
      transport?.dispose()
      sshLease?.release()
      const classified = classifyConnectionError(error)
      if (!isAbortCancellation(entry.controller.signal)) {
        this.#reportFailure(
          'connect',
          `remote.connection.${classified.reason}`,
          classified
        )
      }
      if (
        this.#entries.get(entry.key) === entry &&
        entry.connectionState !== 'disposed'
      ) {
        entry.failure = classified
        entry.connectionState =
          classified.disposition === 'terminal'
            ? 'terminal'
            : 'offline'
        if (entry.refs === 0) {
          this.#entries.delete(entry.key)
        }
        this.#syncHostConnectionState(entry.hostId, 'error')
      }
      throw classified
    } finally {
      clearTimeout(connectionTimer)
    }
  }

  /** Probe every ready connection now, e.g. after the computer wakes. */
  probeConnections(): void {
    for (const entry of this.#entries.values()) {
      if (entry.connection !== undefined) {
        void this.#probe(entry, entry.connection)
      }
    }
  }

  /**
   * SSH keepalive cannot see a hung daemon, and an idle connection never
   * learns that its daemon lease expired. A status round trip covers both:
   * on silence, close the transport and let the normal resume path recover.
   */
  async #probe(entry: ConnectionEntry, active: ActiveConnection): Promise<void> {
    if (entry.connection !== active || active.probing) {
      return
    }
    active.probing = true
    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(), this.#attachTimeoutMs)
    try {
      await active.client.request('agent/status', {}, { signal: timeout.signal })
    } catch {
      if (entry.connection === active) {
        active.transport.dispose()
      }
    } finally {
      clearTimeout(timer)
      active.probing = false
    }
  }

  #isStale(entry: ConnectionEntry): boolean {
    return (
      this.#disposed ||
      this.#entries.get(entry.key) !== entry ||
      entry.connectionState === 'disposed' ||
      entry.controller.signal.aborted
    )
  }

  /** Returns false when the daemon explicitly refuses the predecessor. */
  async #resume(
    client: AgentProtocolClient,
    previous: ControllerConnectionState,
    daemonBootId: string,
    capabilityGeneration: number,
    signal: AbortSignal
  ): Promise<boolean> {
    if (previous.daemonBootId !== daemonBootId) {
      throw terminalError(
        'Agent daemon boot changed before controller resume',
        'daemon-status'
      )
    }
    if (previous.capabilityGeneration !== capabilityGeneration) {
      throw terminalError(
        'Agent capability generation changed before controller resume',
        'capability'
      )
    }
    let result
    try {
      result = await client.request('controller/resume', {
        previousGeneration: previous.previousGeneration,
        previousConnectionId: previous.previousConnectionId,
        daemonBootId,
        capabilityGeneration: previous.capabilityGeneration
      }, { signal })
    } catch (error) {
      // A lost reply or timeout is a transport failure, not a refusal.
      throw new RemoteAgentConnectionError(
        'Remote Agent controller resume request failed',
        'transient',
        'network',
        error
      )
    }
    return (
      result.resumed &&
      result.generation === client.generation &&
      result.daemonBootId === daemonBootId &&
      result.capabilityGeneration === capabilityGeneration
    )
  }

  #validateWelcome(
    entry: ConnectionEntry,
    transport: AgentAttachTransport
  ): void {
    const welcome = transport.welcome
    const expectedProtocol = protocolVersion(entry.installation)
    if (
      welcome.protocol.major !== expectedProtocol.major ||
      welcome.protocol.minor > expectedProtocol.minor
    ) {
      throw terminalError(
        'GoodBuddy Agent protocol is incompatible',
        'protocol'
      )
    }
    if (
      welcome.installationId !== entry.installation.installationId ||
      welcome.binaryDigest !== entry.installation.binaryDigest
    ) {
      throw terminalError(
        'GoodBuddy Agent installation handshake identity is invalid',
        'installation'
      )
    }
  }

  #validateDaemon(
    entry: ConnectionEntry,
    transport: AgentAttachTransport,
    status: DaemonStatus,
    capabilities: DaemonCapabilities
  ): void {
    const expected = entry.installation
    if (
      status.state !== 'ready' ||
      status.installationId !== expected.installationId ||
      status.binaryDigest !== expected.binaryDigest ||
      status.daemonBootId !== transport.welcome.daemonBootId
    ) {
      throw terminalError(
        'GoodBuddy Agent daemon is not ready with the expected installation',
        'daemon-status'
      )
    }
    if (
      status.platform !== expected.platform ||
      status.architecture !== expected.architecture ||
      status.supervisor !== expected.supervisor
    ) {
      throw terminalError(
        'GoodBuddy Agent platform or supervisor is incompatible',
        'platform'
      )
    }
    const protocol = protocolVersion(expected)
    if (
      status.protocol.major !== protocol.major ||
      status.protocol.minor > protocol.minor
    ) {
      throw terminalError(
        'GoodBuddy Agent status reports an incompatible protocol',
        'protocol'
      )
    }
    if (
      expected.agentVersion !== undefined &&
      status.agentVersion !== expected.agentVersion
    ) {
      throw terminalError(
        'GoodBuddy Agent version does not match its installation',
        'installation'
      )
    }
    if (capabilities.generation < 1) {
      throw terminalError(
        'GoodBuddy Agent capability state is invalid',
        'capability'
      )
    }
  }

  #validateCallerCapabilities(
    installation: RemoteAgentInstallationIdentity,
    capabilities: DaemonCapabilities
  ): void {
    if (
      !requiredCapabilitiesPresent(
        capabilities,
        installation.requiredCapabilities ?? []
      )
    ) {
      throw terminalError(
        'GoodBuddy Agent is missing a required capability',
        'capability'
      )
    }
  }

  #lease(
    entry: ConnectionEntry,
    installation: RemoteAgentInstallationIdentity
  ): RemoteAgentConnection {
    let released = false
    const assertRetained = (): void => {
      if (
        released ||
        this.#entries.get(entry.key) !== entry ||
        entry.connectionState === 'disposed'
      ) {
        throw new Error('Remote Agent connection lease is released')
      }
    }
    const assertActive = (): ActiveConnection => {
      assertRetained()
      const connection = entry.connection
      if (connection === undefined || entry.connectionState !== 'ready') {
        throw (
          entry.failure ??
          new RemoteAgentConnectionError(
            'Remote Agent connection is offline',
            'transient',
            'network'
          )
        )
      }
      return connection
    }
    return {
      identity: entry.identity,
      get status() {
        return assertActive().status
      },
      get capabilities() {
        return assertActive().capabilities
      },
      get client() {
        return assertActive().client
      },
      get state() {
        return released ? 'disposed' : entry.connectionState
      },
      refreshCapabilities: async (signal) => {
        assertActive()
        const capabilities = await waitForShared(
          this.#refreshCapabilities(entry),
          signal
        )
        assertRetained()
        this.#validateCallerCapabilities(
          installation,
          capabilities
        )
        return capabilities
      },
      reconnect: async (signal) => {
        if (released) {
          throw new Error('Remote Agent connection lease is released')
        }
        await this.#reconnect(entry, signal)
      },
      onClientChange: (listener) => {
        if (released) {
          throw new Error('Remote Agent connection lease is released')
        }
        entry.clientChangeListeners.add(listener)
        return () => entry.clientChangeListeners.delete(listener)
      },
      updateAcpBinding: async (bindingId, binding) => {
        assertRetained()
        await this.#controllerState.updateAcpBinding(
          entry.stateKey,
          bindingId,
          binding
        )
      },
      flushAcpBindings: async () => {
        assertRetained()
        await this.#controllerState.flush()
      },
      release: () => {
        if (released) {
          return
        }
        released = true
        entry.refs -= 1
        if (entry.refs === 0 && entry.waiters === 0) {
          this.#scheduleIdle(entry)
        }
      }
    }
  }

  #refreshCapabilities(
    entry: ConnectionEntry
  ): Promise<DaemonCapabilities> {
    if (entry.capabilityRefreshPromise !== undefined) {
      return entry.capabilityRefreshPromise
    }
    const refresh = (async () => {
      const active = entry.connection
      if (
        active === undefined ||
        entry.connectionState !== 'ready'
      ) {
        throw (
          entry.failure ??
          new RemoteAgentConnectionError(
            'Remote Agent connection is offline',
            'transient',
            'network'
          )
        )
      }
      const client = active.client
      const generation = client.generation
      const previousCapabilities = active.capabilities
      const capabilities = daemonCapabilitiesSchema.parse(
        await client.request(
          'agent/capabilities',
          {},
          { signal: entry.controller.signal }
        )
      )
      const current = entry.connection
      if (
        this.#entries.get(entry.key) !== entry ||
        current !== active ||
        entry.connectionState !== 'ready' ||
        current.client !== client ||
        client.generation !== generation ||
        current.capabilities !== previousCapabilities
      ) {
        throw new RemoteAgentConnectionError(
          'Remote Agent capability refresh became stale',
          'transient',
          'network'
        )
      }
      this.#validateDaemon(
        entry,
        active.transport,
        active.status,
        capabilities
      )
      if (isDeepStrictEqual(capabilities, previousCapabilities)) {
        return previousCapabilities
      }
      active.capabilities = capabilities
      try {
        await this.#persistConnection(
          entry,
          active,
          await this.#controllerState.getConnection(entry.stateKey),
          true
        )
      } catch (error) {
        active.capabilities = previousCapabilities
        throw error
      }
      return capabilities
    })()
    const shared = refresh.finally(() => {
      if (entry.capabilityRefreshPromise === shared) {
        entry.capabilityRefreshPromise = undefined
      }
    })
    entry.capabilityRefreshPromise = shared
    return shared
  }

  async #reconnect(
    entry: ConnectionEntry,
    signal?: AbortSignal
  ): Promise<void> {
    if (entry.connectionState === 'ready') {
      return
    }
    if (
      entry.connectionState === 'terminal' ||
      entry.connectionState === 'disposed'
    ) {
      throw (
        entry.failure ??
        terminalError('Remote Agent connection cannot reconnect', 'protocol')
      )
    }
    if (entry.reconnectPromise !== undefined) {
      await waitForShared(entry.reconnectPromise, signal)
      return
    }
    const reconnect = (async () => {
      const target = await this.#resolver.resolve(entry.hostId)
      const identity = this.#identity(target, entry.installation)
      if (identity.cacheKey !== entry.key) {
        entry.failure = terminalError(
          'SSH Host identity changed while reconnecting',
          'host-identity'
        )
        entry.connectionState = 'terminal'
        throw entry.failure
      }
      entry.controller = new AbortController()
      entry.connectionState = 'connecting'
      this.#syncHostConnectionState(entry.hostId)
      entry.connectPromise = this.#connect(entry, target, true)
      await entry.connectPromise
    })()
    entry.reconnectPromise = reconnect.finally(() => {
      entry.reconnectPromise = undefined
    })
    await waitForShared(entry.reconnectPromise, signal)
  }

  #connectionClosed(
    entry: ConnectionEntry,
    error: AgentProtocolClientError
  ): void {
    if (
      this.#entries.get(entry.key) !== entry ||
      entry.connectionState === 'disposed'
    ) {
      return
    }
    const active = entry.connection
    entry.connection = undefined
    entry.failure = new RemoteAgentConnectionError(
      'Remote Agent transport disconnected',
      'transient',
      'network',
      error
    )
    entry.connectionState = 'offline'
    this.#reportFailure(
      'disconnect',
      'remote.connection.lost',
      entry.failure
    )
    this.#syncHostConnectionState(entry.hostId)
    active?.unsubscribeClose()
    active?.sshLease.release()
    if (entry.refs === 0 && entry.waiters === 0) {
      this.#scheduleIdle(entry)
    }
  }

  #reportFailure(
    stage: string,
    code: string,
    error: unknown
  ): void {
    try {
      this.#observeFailure?.({
        component: 'remote-agent',
        stage,
        code,
        error
      })
    } catch {
      // Diagnostics must not alter remote connection behavior.
    }
  }

  async #persistConnection(
    entry: ConnectionEntry,
    active: ActiveConnection,
    previous?: Partial<ControllerConnectionState>,
    preserveRecovery = false
  ): Promise<void> {
    const connection = {
      cacheKey: entry.stateKey,
      hostId: entry.hostId,
      installationId: entry.installation.installationId,
      protocolMajor: protocolVersion(entry.installation).major,
      previousConnectionId: active.client.connectionId,
      previousGeneration: active.client.generation,
      daemonBootId: active.status.daemonBootId,
      capabilityGeneration: active.capabilities.generation,
      acpBindings: previous?.acpBindings ?? []
    }
    if (preserveRecovery) {
      await this.#controllerState.updateConnectionPreservingRecovery(
        connection
      )
    } else {
      await this.#controllerState.updateConnection(connection)
    }
  }

  #identity(
    target: SshConnectionPoolTarget,
    installation: RemoteAgentInstallationIdentity
  ): RemoteAgentConnectionIdentity {
    const protocol = protocolVersion(installation)
    const hostKey = target.host.hostKey
    if (
      hostKey === undefined ||
      hostKey.generation !== target.hostKeyGeneration
    ) {
      throw terminalError(
        'SSH Host Key generation is not current',
        'host-identity'
      )
    }
    const authenticationValue =
      target.host.authentication === 'password'
        ? target.host.password
        : defaultSystemAgent()
    if (!authenticationValue) {
      throw terminalError(
        'SSH authentication identity is unavailable',
        'authentication'
      )
    }
    const authIdentity = createHmac('sha256', this.#identityKey)
      .update(authenticationValue)
      .digest('hex')
    const material = JSON.stringify([
      target.host.id,
      target.hostRevision,
      target.hostKeyGeneration,
      target.host.hostname,
      target.host.port,
      target.host.username,
      target.host.authentication,
      hostKey.algorithm,
      hostKey.publicKeyBase64,
      authIdentity,
      installation.installationId,
      installation.binaryDigest,
      protocol.major,
      protocol.minor
    ])
    return {
      cacheKey: createHash('sha256').update(material).digest('hex'),
      hostId: target.host.id,
      hostRevision: target.hostRevision,
      hostKeyGeneration: target.hostKeyGeneration,
      remoteUsername: target.host.username,
      installationId: installation.installationId,
      binaryDigest: installation.binaryDigest,
      protocolMajor: protocol.major,
      protocolMinor: protocol.minor
    }
  }

  #scheduleIdle(entry: ConnectionEntry): void {
    if (
      this.#entries.get(entry.key) !== entry ||
      entry.idleTimer !== undefined
    ) {
      return
    }
    if (this.#idleTimeoutMs === 0) {
      this.#disposeEntry(entry)
      return
    }
    entry.idleTimer = setTimeout(() => {
      if (entry.refs === 0 && entry.waiters === 0) {
        this.#disposeEntry(entry)
      }
    }, this.#idleTimeoutMs)
  }

  #disposeEntry(entry: ConnectionEntry): void {
    if (this.#entries.get(entry.key) === entry) {
      this.#entries.delete(entry.key)
    }
    if (entry.idleTimer !== undefined) {
      clearTimeout(entry.idleTimer)
      entry.idleTimer = undefined
    }
    entry.connectionState = 'disposed'
    entry.controller.abort()
    entry.connection?.unsubscribeClose()
    entry.connection?.client.dispose()
    entry.connection?.transport.dispose()
    entry.connection?.sshLease.release()
    entry.connection = undefined
    entry.clientChangeListeners.clear()
    this.#syncHostConnectionState(entry.hostId)
  }

  #syncHostConnectionState(
    hostId: string,
    emptyState: SshHostAgentConnectionState = 'disconnected'
  ): void {
    const previousState = this.getHostConnectionState(hostId)
    const state = this.#deriveHostConnectionState(
      hostId,
      emptyState
    )
    if (state === previousState) {
      return
    }
    if (state === 'disconnected') {
      this.#hostConnectionStates.delete(hostId)
    } else {
      this.#hostConnectionStates.set(hostId, state)
    }
    const status = { hostId, state }
    for (const listener of this.#hostConnectionListeners) {
      try {
        listener(status)
      } catch {
        // One observer cannot interrupt connection ownership.
      }
    }
  }
}

function isAbortCancellation(signal: AbortSignal): boolean {
  if (!signal.aborted) {
    return false
  }
  const reason: unknown = signal.reason
  if (typeof reason !== 'object' || reason === null) {
    return true
  }
  try {
    return !('name' in reason) || reason.name === 'AbortError'
  } catch {
    return true
  }
}

function validateInstallation(
  input: RemoteAgentInstallationIdentity
): RemoteAgentInstallationIdentity {
  const installationId = verifyAgentInstallationId(input.installationId)
  const binaryDigest = sha256DigestSchema.parse(input.binaryDigest)
  const protocol = protocolVersionSchema.parse(
    input.protocol ?? AGENT_PROTOCOL_VERSION
  )
  if (
    (input.platform !== 'linux' && !(input.platform === 'darwin' && input.architecture === 'arm64')) ||
    !['x64', 'arm64'].includes(input.architecture) ||
    input.supervisor !== 'detached-on-demand'
  ) {
    throw terminalError(
      'Remote Agent installation platform is unsupported',
      'platform'
    )
  }
  const requiredCapabilities = (input.requiredCapabilities ?? []).map(
    (requirement) => ({
      name: agentCapabilitySchema.shape.name.parse(requirement.name),
      ...(requirement.minimumVersion === undefined
        ? {}
        : { minimumVersion: requirement.minimumVersion }),
      ...(requirement.exactVersion === undefined
        ? {}
        : { exactVersion: requirement.exactVersion }),
      critical: requirement.critical
    })
  )
  for (const requirement of requiredCapabilities) {
    const versions = [
      requirement.minimumVersion,
      requirement.exactVersion
    ].filter((value): value is number => value !== undefined)
    if (
      versions.length !== 1 ||
      !Number.isSafeInteger(versions[0]) ||
      versions[0]! < 1 ||
      versions[0]! > 65_535
    ) {
      throw new Error('Invalid required Agent capability version')
    }
  }
  return {
    ...input,
    installationId,
    binaryDigest,
    protocol,
    requiredCapabilities
  }
}

function protocolVersion(
  installation: RemoteAgentInstallationIdentity
): { major: number; minor: number } {
  return protocolVersionSchema.parse(
    installation.protocol ?? AGENT_PROTOCOL_VERSION
  )
}

function recoveryStateKey(
  target: SshConnectionPoolTarget,
  installation: RemoteAgentInstallationIdentity
): string {
  const protocol = protocolVersion(installation)
  return createHash('sha256')
    .update(
      JSON.stringify([
        'goodbuddy-controller-recovery-v1',
        target.host.id,
        target.hostRevision,
        target.hostKeyGeneration,
        installation.installationId,
        installation.binaryDigest,
        protocol.major
      ])
    )
    .digest('hex')
}

function requiredCapabilitiesPresent(
  capabilities: DaemonCapabilities,
  requirements: ReadonlyArray<{
    name: string
    minimumVersion?: number
    exactVersion?: number
    critical?: boolean
  }>
): boolean {
  const byName = new Map(
    capabilities.capabilities.map((capability) => [
      capability.name,
      capability
    ])
  )
  return requirements.every((requirement) => {
    const available = byName.get(requirement.name)
    return (
      available !== undefined &&
      (requirement.exactVersion === undefined
        ? available.version >= requirement.minimumVersion!
        : available.version === requirement.exactVersion) &&
      (!requirement.critical || available.critical)
    )
  })
}

function classifyConnectionError(error: unknown): RemoteAgentConnectionError {
  if (error instanceof RemoteAgentConnectionError) {
    return error
  }
  if (
    error instanceof AgentAttachTransportError &&
    error.diagnostic === 'installation-repair-required'
  ) {
    return terminalError(
      'GoodBuddy Agent installation needs repair',
      'protocol',
      error
    )
  }
  const message = error instanceof Error ? error.message : String(error)
  if (
    /host key|主机密钥|authentication|认证|credential|凭据/iu.test(
      message
    )
  ) {
    return terminalError(message, 'authentication', error)
  }
  return new RemoteAgentConnectionError(
    'Remote Agent connection failed',
    'transient',
    'network',
    error
  )
}

function terminalError(
  message: string,
  reason: RemoteAgentConnectionError['reason'],
  cause?: unknown
): RemoteAgentConnectionError {
  return new RemoteAgentConnectionError(
    message,
    'terminal',
    reason,
    cause
  )
}

function waitForShared<T>(
  promise: Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  if (signal === undefined) {
    return promise
  }
  if (signal.aborted) {
    return Promise.reject(signal.reason)
  }
  return new Promise<T>((resolve, reject) => {
    const abort = (): void => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', abort)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', abort)
        reject(error)
      }
    )
  })
}
