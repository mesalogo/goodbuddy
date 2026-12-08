import { randomBytes } from 'node:crypto'
import { agentIdentifierSchema } from '../shared/agent-protocol/contracts'

export type ControllerLease = {
  controllerId: string
  connectionId: string
  generation: number
  leaseExpiresAt: number
  capabilityGeneration: number
}

type MutableController = {
  generation: number
  leaseExpiresAt: number
  capabilityGeneration: number
  connectionId?: string
  attached: boolean
}

export class ControllerRegistryError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'stale-generation'
      | 'lease-expired'
      | 'not-attached'
  ) {
    super(message)
    this.name = 'ControllerRegistryError'
  }
}

/**
 * Generations only need to be monotonic within one daemon boot: a Desktop
 * cannot resume across a boot (`daemonBootId` changes), so nothing is persisted.
 */
export class ControllerRegistry {
  readonly #controllers = new Map<string, MutableController>()
  readonly #now: () => number
  readonly #leaseMs: number

  constructor(options: {
    now?: () => number
    leaseMs?: number
  } = {}) {
    this.#now = options.now ?? Date.now
    this.#leaseMs = options.leaseMs ?? 24 * 60 * 60 * 1000
  }

  attach(controllerIdInput: string): ControllerLease {
    const controllerId = agentIdentifierSchema.parse(controllerIdInput)
    let record = this.#controllers.get(controllerId)
    if (record === undefined) {
      record = {
        generation: 0,
        leaseExpiresAt: 0,
        capabilityGeneration: 1,
        attached: false
      }
      this.#controllers.set(controllerId, record)
    }
    record.generation += 1
    record.connectionId = `conn-${randomBytes(18).toString('base64url')}`
    record.attached = true
    record.leaseExpiresAt = this.#now() + this.#leaseMs
    return snapshot(controllerId, record)
  }

  resume(
    controllerId: string,
    generation: number,
    capabilityGeneration: number
  ): ControllerLease {
    const record = this.#assertCurrent(controllerId, generation)
    if (capabilityGeneration !== record.capabilityGeneration) {
      throw new ControllerRegistryError(
        'Controller capability generation is stale',
        'stale-generation'
      )
    }
    record.leaseExpiresAt = this.#now() + this.#leaseMs
    return snapshot(controllerId, record)
  }

  assertCurrent(controllerId: string, generation: number): ControllerLease {
    return snapshot(
      controllerId,
      this.#assertCurrent(controllerId, generation)
    )
  }

  revokeCapabilities(controllerId: string): number {
    const record = this.#controllers.get(controllerId)
    if (record === undefined) {
      throw new ControllerRegistryError(
        'Controller has not attached',
        'not-attached'
      )
    }
    record.capabilityGeneration += 1
    return record.capabilityGeneration
  }

  disconnect(controllerId: string, generation: number): void {
    const record = this.#assertCurrent(controllerId, generation)
    record.attached = false
  }

  #assertCurrent(controllerIdInput: string, generation: number): MutableController {
    const controllerId = agentIdentifierSchema.parse(controllerIdInput)
    const record = this.#controllers.get(controllerId)
    if (record === undefined) {
      throw new ControllerRegistryError(
        'Controller has not attached',
        'not-attached'
      )
    }
    if (record.generation !== generation) {
      throw new ControllerRegistryError(
        'Connection generation is stale',
        'stale-generation'
      )
    }
    if (!record.attached) {
      throw new ControllerRegistryError(
        'Controller is not currently attached',
        'not-attached'
      )
    }
    if (record.leaseExpiresAt < this.#now()) {
      throw new ControllerRegistryError(
        'Controller lease has expired',
        'lease-expired'
      )
    }
    return record
  }
}

function snapshot(
  controllerId: string,
  record: MutableController
): ControllerLease {
  if (record.connectionId === undefined || !record.attached) {
    throw new ControllerRegistryError(
      'Controller is not currently attached',
      'not-attached'
    )
  }
  return {
    controllerId,
    connectionId: record.connectionId,
    generation: record.generation,
    leaseExpiresAt: record.leaseExpiresAt,
    capabilityGeneration: record.capabilityGeneration
  }
}
