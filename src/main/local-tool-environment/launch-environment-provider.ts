/**
 * Supplies a fresh, immutable snapshot of the environment prepared for local
 * tool launches. Consumers must only copy the values they explicitly support.
 */
export type LaunchEnvironmentProvider = {
  (): Readonly<NodeJS.ProcessEnv>
  // Only the desktop service supplies this. Keep values out of reuse keys.
  prepared?: () => { environment: Readonly<NodeJS.ProcessEnv>; revision: number } | undefined
}

export function launchEnvironmentKey(provider?: LaunchEnvironmentProvider) {
  return provider?.prepared?.()?.revision ?? provider?.()
}

/**
 * Settles once the launch environment has been built at startup. Consumers that
 * can run before startup finishes await it before reading the provider.
 */
export type LaunchEnvironmentReady = () => Promise<void>
