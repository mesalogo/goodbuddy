import { piPackageLock, type LockedNpmPackage, type MarketplaceRuntimeLock } from './runtime-package-lock'

/**
 * Runtime versions published in the ShareServer store (build/store-runtime-package.cjs).
 * Kept apart from the shipped versions, so a newer Runtime can be published without
 * changing what the GoodBuddy installer contains. Validate a version before locking it:
 * docs/agent-runtime/design/runtime-store.md.
 */
export type StoreRuntimeLock = MarketplaceRuntimeLock & {
  platform: 'win32' | 'darwin' | 'linux' | 'all'
  arch: 'x64' | 'arm64' | 'all'
  /** Set when the version needs adapter changes that older GoodBuddy versions lack. */
  minAppVersion?: string
}

const piVersion = '1.12.0'

/** Pi 1.12.0 pins the same external packages as the shipped version; only Pi itself changes. */
const piPackage: LockedNpmPackage = {
  ...piPackageLock.packages[0]!,
  version: piVersion,
  integrity: 'sha512-DI7YaoRnLoudJD1Foj+eN1aqTuXowMkM8Biix+IAstlSNPOMSdcESqQO8/YGLenf/JZOBzt5Cgc4FZs+ZANtXQ==',
  size: 8_189_975
}

export const storeRuntimeLocks: Record<string, StoreRuntimeLock> = {
  pi: {
    runtimeId: 'pi',
    version: piVersion,
    platform: 'all',
    arch: 'all',
    packages: [piPackage, ...piPackageLock.packages.slice(1)]
  }
}
