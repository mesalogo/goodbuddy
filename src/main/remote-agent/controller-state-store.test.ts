import { describe, expect, it } from 'vitest'
import {
  ControllerStateStore,
  type ControllerConnectionState,
  type ControllerStateFile,
  type PersistedControllerState
} from './controller-state-store'

class MemoryStateFile implements ControllerStateFile {
  value?: unknown
  writes = 0

  async read(): Promise<unknown | undefined> {
    return structuredClone(this.value)
  }

  async write(value: PersistedControllerState): Promise<void> {
    this.value = structuredClone(value)
    this.writes += 1
  }
}

class IsolatingMemoryStateFile extends MemoryStateFile {
  isolated: unknown[] = []
  readError?: Error

  override async read(): Promise<unknown | undefined> {
    if (this.readError !== undefined) {
      throw this.readError
    }
    return await super.read()
  }

  async isolateCorrupt(): Promise<void> {
    this.isolated.push(structuredClone(this.value))
    this.value = undefined
  }
}

const connection: ControllerConnectionState = {
  cacheKey: 'a'.repeat(64),
  hostId: 'host-1',
  previousConnectionId: 'connection-1',
  previousGeneration: 2,
  daemonBootId: 'boot-1',
  capabilityGeneration: 3
}

describe('ControllerStateStore', () => {
  it('creates one stable controller ID and persists only active recovery state', async () => {
    const file = new MemoryStateFile()
    const first = new ControllerStateStore(file)
    const controllerId = await first.getControllerId()
    await first.updateConnection(connection)
    first.dispose()

    const second = new ControllerStateStore(file)
    expect(await second.getControllerId()).toBe(controllerId)
    expect(await second.getConnection(connection.cacheKey)).toEqual(
      connection
    )
    const serialized = JSON.stringify(file.value)
    expect(serialized).not.toMatch(
      /password|secret|token|payload|result|hostname/iu
    )
  })

  it('isolates host invalidation from other cached identities', async () => {
    const file = new MemoryStateFile()
    const store = new ControllerStateStore(file)
    await store.updateConnection(connection)
    await store.updateConnection({
      ...connection,
      cacheKey: 'b'.repeat(64),
      hostId: 'host-2',
      previousConnectionId: 'connection-2'
    })
    await store.invalidateHost('host-1')
    expect(await store.getConnection('a'.repeat(64))).toBeUndefined()
    expect(await store.getConnection('b'.repeat(64))).toMatchObject({
      hostId: 'host-2'
    })
  })

  it('reads legacy synchronization fields but omits them from new writes', async () => {
    const file = new MemoryStateFile()
    file.value = {
      version: 1,
      controllerId: 'controller-1',
      connections: [
        {
          ...connection,
          installationId: 'agent-v1',
          protocolMajor: 1,
          acpBindings: [
            {
              bindingId: 'binding-1',
              channelId: 'binding-1',
              channelEpoch: '7',
              cursors: {
                lastOutboundJournaledSequence: '4',
                lastOutboundDeliveredSequence: '4',
                lastInboundJournaledSequence: '6',
                lastMainAckSequence: '5'
              }
            }
          ],
          eventCursors: [
            {
              streamId: 'run-1',
              streamEpoch: '1',
              acknowledgedSequence: '8'
            }
          ],
          nonterminalOperationIds: ['operation-1'],
          acpBindingIds: ['binding-1']
        }
      ]
    }
    const store = new ControllerStateStore(file)
    await expect(store.getConnection(connection.cacheKey)).resolves.toEqual(
      connection
    )
    await store.updateConnection(connection)
    expect(file.value).toEqual({
      version: 1,
      controllerId: 'controller-1',
      connections: [connection]
    })
  })

  it('rejects duplicate connections and unknown persisted fields', async () => {
    const file = new MemoryStateFile()
    file.value = {
      version: 1,
      controllerId: 'controller-1',
      connections: [connection, connection]
    }
    await expect(
      new ControllerStateStore(file).getControllerId()
    ).rejects.toThrow(/unique/iu)
    file.value = {
      version: 1,
      controllerId: 'controller-1',
      connections: [],
      password: 'must-not-load'
    }
    const malformed = new ControllerStateStore(file)
    await expect(malformed.getControllerId()).rejects.toThrow()
  })

  it('isolates corrupt persisted state instead of blocking startup', async () => {
    const file = new IsolatingMemoryStateFile()
    file.value = {
      version: 1,
      controllerId: 'controller-1',
      connections: [{ cacheKey: 'not-a-hash' }]
    }
    const store = new ControllerStateStore(file)
    const controllerId = await store.getControllerId()
    expect(controllerId).not.toBe('controller-1')
    expect(file.isolated).toEqual([
      {
        version: 1,
        controllerId: 'controller-1',
        connections: [{ cacheKey: 'not-a-hash' }]
      }
    ])
    expect(file.value).toEqual({
      version: 1,
      controllerId,
      connections: []
    })
  })

  it('does not isolate state on non-corruption read failures', async () => {
    const file = new IsolatingMemoryStateFile()
    file.readError = Object.assign(new Error('EACCES'), { code: 'EACCES' })
    const store = new ControllerStateStore(file)
    await expect(store.getControllerId()).rejects.toThrow('EACCES')
    expect(file.isolated).toEqual([])
  })

  it('stores and reloads more connections than the former caps', async () => {
    const file = new MemoryStateFile()
    const store = new ControllerStateStore(file)
    for (let index = 0; index < 130; index += 1) {
      await store.updateConnection({
        ...connection,
        cacheKey: index.toString(16).padStart(64, '0')
      })
    }
    store.dispose()

    const reloaded = new ControllerStateStore(file)
    expect(await reloaded.getControllerId()).toBe(
      (file.value as PersistedControllerState).controllerId
    )
    expect((file.value as PersistedControllerState).connections).toHaveLength(130)
  })
})
