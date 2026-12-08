import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { agentIdentifierSchema } from '../../shared/agent-protocol'
import {
  isMissingFileError,
  isolateCorruptSettingsFile,
  writeJsonFileAtomically
} from '../settings-file-utils'

// Connection records are deliberately uncapped. Rejecting a new record would
// block connecting to a Host, and a read-side cap would make a file the writer
// legitimately produced unloadable. Records stay small (no payloads), are
// replaced per cache key, and are cleared on Host invalidation.
const connectionStateSchema = z
  .object({
    cacheKey: z.string().regex(/^[a-f0-9]{64}$/u),
    hostId: agentIdentifierSchema,
    previousConnectionId: agentIdentifierSchema,
    previousGeneration: z.number().int().min(1).max(0xffff_ffff),
    daemonBootId: agentIdentifierSchema,
    capabilityGeneration: z.number().int().min(1).max(0xffff_ffff)
  })
  .strict()

const persistedControllerStateSchema = z
  .object({
    version: z.literal(1),
    controllerId: agentIdentifierSchema,
    connections: z.array(connectionStateSchema)
  })
  .strict()
  .superRefine((state, context) => {
    const keys = new Set<string>()
    for (let index = 0; index < state.connections.length; index += 1) {
      const key = state.connections[index]!.cacheKey
      if (keys.has(key)) {
        context.addIssue({
          code: 'custom',
          path: ['connections', index, 'cacheKey'],
          message: 'Controller connection cache keys must be unique'
        })
      }
      keys.add(key)
    }
  })

// Older Desktops also stored ACP cursors, installation/protocol identity, and
// event cursors per connection. None of them is read any more, so they are
// stripped on load and omitted from the next write.
const persistedControllerStateReadSchema = z
  .object({
    version: z.literal(1),
    controllerId: agentIdentifierSchema,
    connections: z.array(connectionStateSchema.strip())
  })
  .strict()
  .transform((state) => persistedControllerStateSchema.parse(state))

export type ControllerConnectionState = z.infer<
  typeof connectionStateSchema
>
export type PersistedControllerState = z.infer<
  typeof persistedControllerStateSchema
>

export interface ControllerStateFile {
  read(): Promise<unknown | undefined>
  write(value: PersistedControllerState): Promise<void>
  /**
   * Moves unreadable persisted state aside as a backup so startup can
   * continue with fresh state. When absent, corrupt state stays fatal.
   */
  isolateCorrupt?(): Promise<void>
}

export class CorruptControllerStateError extends Error {}

export class JsonControllerStateFile implements ControllerStateFile {
  constructor(readonly filePath: string) {}

  async read(): Promise<unknown | undefined> {
    let contents: string
    try {
      contents = await readFile(this.filePath, 'utf8')
    } catch (error) {
      if (isMissingFileError(error)) {
        return undefined
      }
      throw error
    }
    try {
      return JSON.parse(contents) as unknown
    } catch (error) {
      throw new CorruptControllerStateError(
        'Controller state file is not valid JSON',
        { cause: error }
      )
    }
  }

  async write(value: PersistedControllerState): Promise<void> {
    await writeJsonFileAtomically(this.filePath, value)
  }

  async isolateCorrupt(): Promise<void> {
    await isolateCorruptSettingsFile(
      this.filePath,
      'Controller state is corrupt and could not be isolated'
    )
  }
}

/**
 * The persisted shape deliberately excludes SSH targets, credentials,
 * operation payloads/results, event payloads, capabilities, and tokens.
 */
export class ControllerStateStore {
  readonly #file: ControllerStateFile
  #state?: PersistedControllerState
  #load?: Promise<PersistedControllerState>
  #updates: Promise<void> = Promise.resolve()
  #disposed = false

  constructor(file: string | ControllerStateFile) {
    this.#file =
      typeof file === 'string' ? new JsonControllerStateFile(file) : file
  }

  async getControllerId(): Promise<string> {
    return (await this.#ensureLoaded()).controllerId
  }

  async getConnection(
    cacheKey: string
  ): Promise<ControllerConnectionState | undefined> {
    assertCacheKey(cacheKey)
    const state = await this.#ensureLoaded()
    const connection = state.connections.find(
      (candidate) => candidate.cacheKey === cacheKey
    )
    return connection === undefined
      ? undefined
      : structuredClone(connection)
  }

  updateConnection(connection: ControllerConnectionState): Promise<void> {
    const parsed = connectionStateSchema.parse(connection)
    return this.#queue(async () => {
      const state = structuredClone(await this.#ensureLoaded())
      const index = state.connections.findIndex(
        (candidate) => candidate.cacheKey === parsed.cacheKey
      )
      if (index >= 0) {
        state.connections[index] = parsed
      } else {
        state.connections.push(parsed)
      }
      await this.#writeState(state)
    })
  }

  removeConnection(cacheKey: string): Promise<void> {
    assertCacheKey(cacheKey)
    return this.#queue(async () => {
      const state = structuredClone(await this.#ensureLoaded())
      const next = state.connections.filter(
        (connection) => connection.cacheKey !== cacheKey
      )
      if (next.length === state.connections.length) {
        return
      }
      state.connections = next
      await this.#writeState(state)
    })
  }

  invalidateHost(hostId: string): Promise<void> {
    const parsedHostId = agentIdentifierSchema.parse(hostId)
    return this.#queue(async () => {
      const state = structuredClone(await this.#ensureLoaded())
      const next = state.connections.filter(
        (connection) => connection.hostId !== parsedHostId
      )
      if (next.length === state.connections.length) {
        return
      }
      state.connections = next
      await this.#writeState(state)
    })
  }

  dispose(): void {
    this.#disposed = true
  }

  async #ensureLoaded(): Promise<PersistedControllerState> {
    if (this.#state !== undefined) {
      return this.#state
    }
    if (this.#load !== undefined) {
      return await this.#load
    }
    this.#load = this.#loadState()
    try {
      return await this.#load
    } finally {
      this.#load = undefined
    }
  }

  async #loadState(): Promise<PersistedControllerState> {
    let state: PersistedControllerState | undefined
    try {
      const value = await this.#file.read()
      if (value !== undefined) {
        state = persistedControllerStateReadSchema.parse(value)
      }
    } catch (error) {
      const corrupt =
        error instanceof CorruptControllerStateError ||
        error instanceof z.ZodError
      if (!corrupt || this.#file.isolateCorrupt === undefined) {
        throw error
      }
      // Recovery state only enables resuming live remote channels; losing
      // it costs a reconnect. Keep the unreadable file as a backup rather
      // than blocking every future startup.
      await this.#file.isolateCorrupt()
      state = undefined
    }
    if (state === undefined) {
      state = {
        version: 1 as const,
        controllerId: randomUUID(),
        connections: []
      }
      await this.#file.write(state)
    }
    this.#state = state
    return state
  }

  #queue<T>(operation: () => Promise<T>): Promise<T> {
    if (this.#disposed) {
      return Promise.reject(new Error('Controller state store is closed'))
    }
    const result = this.#updates.then(operation, operation)
    this.#updates = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  async #writeState(state: PersistedControllerState): Promise<void> {
    await this.#file.write(state)
    this.#state = state
  }
}

function assertCacheKey(value: string): void {
  if (!/^[a-f0-9]{64}$/u.test(value)) {
    throw new Error('Invalid controller state cache key')
  }
}
