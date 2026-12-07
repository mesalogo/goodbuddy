import type {
  AgentRuntimeStatus,
  ModelConnectionTestEvent
} from '../../shared/contracts'

/**
 * Runs one model connection test and forwards its progress events.
 * The progress subscription lives only for the duration of this call.
 */
export async function runModelConnectionTest(
  profileId: string,
  testId: string,
  onEvent: (event: ModelConnectionTestEvent) => void
): Promise<AgentRuntimeStatus> {
  const settings = window.goodbuddy.settings
  const unsubscribe = settings.onModelConnectionTestProgress?.((progress) => {
    if (progress.testId === testId) onEvent(progress.event)
  })
  try {
    return await settings.testModelConnection(profileId, testId)
  } finally {
    unsubscribe?.()
  }
}
