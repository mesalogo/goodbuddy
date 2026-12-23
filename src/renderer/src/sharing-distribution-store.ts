import type { DeviceSharingApi, SharingDistributionStatus } from '../../shared/device-sharing-contracts'

type State = { status: SharingDistributionStatus | null; loaded: boolean; error: string; checking: boolean; checkError: string }
type Api = Pick<DeviceSharingApi, 'getDistributionStatus' | 'onDistributionChanged' | 'checkDistributionNow'>

/** Read-only view of the Main-owned distribution status: initial read plus pushed changes. */
export function createSharingDistributionStore(api: Api) {
  let state: State = { status: null, loaded: false, error: '', checking: false, checkError: '' }
  let pushes = 0
  const listeners = new Set<() => void>()
  const update = (patch: Partial<State>): void => { state = { ...state, ...patch }; listeners.forEach(listener => listener()) }
  return {
    getState: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    /** Subscribes to pushes, then reads the current status; a push wins over an older read. */
    start: (): (() => void) => {
      let active = true
      const stop = api.onDistributionChanged(status => { pushes++; update({ status, loaded: true, error: '' }) })
      const before = pushes
      void api.getDistributionStatus().then(
        status => { if (active && pushes === before) update({ status, loaded: true, error: '' }) },
        (error: unknown) => { if (active && pushes === before) update({ loaded: true, error: String(error) }) }
      )
      return () => { active = false; stop() }
    },
    /** Asks Main to check ShareServer now; Main pushes the resulting status. */
    checkNow: async (): Promise<void> => {
      if (state.checking) return
      // Make an in-flight initial read stale before requesting a newer status.
      // Otherwise its older null result can overwrite the manual check result.
      pushes++
      update({ checking: true, checkError: '' })
      try {
        const status = await api.checkDistributionNow()
        update({ checking: false, status: status ?? state.status, loaded: true, error: '' })
      } catch (error: unknown) {
        update({ checking: false, checkError: error instanceof Error ? error.message : String(error) })
      }
    }
  }
}
