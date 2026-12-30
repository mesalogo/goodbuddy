import { useCallback, useEffect, useRef, useState } from 'react'
import type { CapabilitySnapshot } from '../../shared/capability-contracts'

/** Installed Skills and MCP servers, shared by the Store and Installed views. */
export type CapabilityState = {
  snapshot?: CapabilitySnapshot
  /** Why the last read failed; an earlier snapshot is still shown. */
  loadError?: unknown
  /** The running operation; only one runs at a time. */
  busy?: string
  /** Runs a change and shows its result; rejects when it failed. */
  perform: (key: string, operation: () => Promise<CapabilitySnapshot>) => Promise<void>
  /** Shows the result of a change made elsewhere. */
  update: (snapshot: CapabilitySnapshot) => void
  reload: () => void
}

export function useCapabilitySnapshot(enabled: boolean): CapabilityState {
  const bridge = window.goodbuddy?.capabilities
  const [snapshot, setSnapshot] = useState<CapabilitySnapshot>()
  const [loadError, setLoadError] = useState<unknown>()
  const [busy, setBusy] = useState<string>()
  // A read that started before a change must not overwrite the result of that change.
  const latest = useRef(0)

  const reload = useCallback((): void => {
    if (!enabled || !bridge) return
    const request = ++latest.current
    void bridge.getSnapshot().then(
      (next) => {
        if (request !== latest.current) return
        setSnapshot(next)
        setLoadError(undefined)
      },
      (reason: unknown) => {
        if (request === latest.current) setLoadError(reason)
      }
    )
  }, [bridge, enabled])
  useEffect(reload, [reload])

  const update = useCallback((next: CapabilitySnapshot): void => {
    latest.current += 1
    setSnapshot(next)
    setLoadError(undefined)
  }, [])
  const perform = useCallback<CapabilityState['perform']>(async (key, operation) => {
    latest.current += 1
    setBusy(key)
    try {
      update(await operation())
    } finally {
      setBusy(undefined)
    }
  }, [update])

  return { snapshot, loadError, busy, perform, update, reload }
}
