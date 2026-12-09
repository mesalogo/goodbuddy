import { useEffect, useState } from 'react'
import type { SshHost, SshHostAgentConnectionState } from '../../shared/ssh-host-contracts'

export type SshHostStatuses = {
  /** False until the first snapshot arrives, so missing hosts are not reported early. */
  loaded: boolean
  hosts: readonly SshHost[]
  connectionStates: Readonly<Record<string, SshHostAgentConnectionState>>
}

const emptyStatuses: SshHostStatuses = { loaded: false, hosts: [], connectionStates: {} }

/**
 * SSH Host names and Agent connection states for labelling remote projects.
 * Loads one snapshot while enabled and follows live connection updates; live
 * updates received before the snapshot arrives win over the snapshot.
 */
export function useSshHostStatuses(enabled: boolean): SshHostStatuses {
  const [statuses, setStatuses] = useState<SshHostStatuses>(emptyStatuses)
  useEffect(() => {
    const api = enabled ? window.goodbuddy?.sshHosts : undefined
    if (!api) return
    let active = true
    const live = new Map<string, SshHostAgentConnectionState>()
    const unsubscribe = api.onAgentConnectionStatus(({ hostId, state }) => {
      live.set(hostId, state)
      setStatuses((current) => current.connectionStates[hostId] === state ? current
        : { ...current, connectionStates: { ...current.connectionStates, [hostId]: state } })
    })
    void api.getSnapshot().then((snapshot) => {
      if (!active) return
      setStatuses({
        loaded: true,
        hosts: snapshot.hosts,
        connectionStates: { ...snapshot.agentConnectionStatusByHostId, ...Object.fromEntries(live) }
      })
    }, () => undefined)
    return () => {
      active = false
      unsubscribe()
    }
  }, [enabled])
  return enabled ? statuses : emptyStatuses
}
