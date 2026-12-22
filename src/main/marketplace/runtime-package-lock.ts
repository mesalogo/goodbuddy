import type { MarketplaceRuntimeId } from '../../shared/marketplace-runtime-contracts'

/**
 * Exact upstream npm tarballs the Pi archive is built from (build/pi-resources.cjs).
 * Only these versions are validated with GoodBuddy; updating Pi means updating this
 * lock, re-running scripts/validate-pi.mjs and the Pi Runtime tests.
 */
export type LockedNpmPackage = {
  name: string
  version: string
  /** npm `dist.integrity` (sha512, base64). */
  integrity: string
  size: number
  /** Package-relative paths to keep; omitted keeps the whole package. */
  keep?: readonly string[]
}

export type MarketplaceRuntimeLock = {
  runtimeId: 'pi'
  version: string
  packages: readonly LockedNpmPackage[]
}

/**
 * Every marketplace Runtime is prepared on the build machine and shipped as one
 * `tar.zst` archive (build/pi-resources.cjs, build/native-dsh-resources.cjs), so
 * installers and upgrades write two files instead of thousands. Installing a
 * Runtime extracts the shipped archive under userData; the extraction is reused
 * across GoodBuddy upgrades until the archive changes.
 */
export type ManagedRuntimeId = MarketplaceRuntimeId

/** Entry relative to the extracted directory. Version and sha512 come from the shipped manifest. */
export const archiveRuntimeEntries: Record<ManagedRuntimeId, string> = {
  pi: 'node_modules/@earendil-works/pi-coding-agent/dist/bundle/index.js',
  dsh: 'node_modules/@deepseek-ai/dsh/lib/bin.js'
}

/**
 * Shipped next to the archive as `<bundledRuntimesPath>/<runtimeId>/runtime-archive.json`:
 * `{ runtimeId, version, archive, sha512, bytes, expandedBytes, files }`.
 */
export const RUNTIME_ARCHIVE_MANIFEST = 'runtime-archive.json'

export const piPackageLock: MarketplaceRuntimeLock = {
  runtimeId: 'pi',
  version: '1.7.0',
  packages: [
    {
      name: '@earendil-works/pi-coding-agent',
      version: '1.7.0',
      integrity:
        'sha512-opRelA1oqV/o+cByICMYU87oiHuICeCkghHMqsZsDwDz9F6qo8HFhoH4J/wZkr6tBeFor7ryOSwEmpZsusYrbA==',
      size: 8_016_090,
      // The official bundle inlines Pi's own dependencies; the rest of dist/ is unused.
      keep: ['package.json', 'LICENSE', 'dist/bundle/', 'dist/core/export-html/', 'dist/modes/interactive/']
    },
    {
      name: 'jiti',
      version: '2.7.0',
      integrity:
        'sha512-AC/7JofJvZGrrneWNaEnJeOLUx+JlGt7tNa0wZiRPT4MY1wmfKjt2+6O2p2uz2+skll8OZZmJMNqeke7kKbNgQ==',
      size: 427_320
    },
    {
      name: '@silvia-odwyer/photon-node',
      version: '0.3.4',
      integrity:
        'sha512-bnly4BKB3KDTFxrUIcgCLbaeVVS8lrAkri1pEzskpmxu9MdfGQTy8b8EgcD83ywD3RPMsIulY8xJH5Awa+t9fA==',
      size: 728_547
    },
    {
      name: 'typebox',
      version: '1.3.27',
      integrity:
        'sha512-zu+jc1pcy4UiNThxikUr36f0Rybk9PEeCg/NE6adeWr/SKsdNO4EzZHYRDlv2YCVAfj3Odq3dESSo/jNyoBXzA==',
      size: 264_178
    },
    {
      name: 'quickjs-wasi',
      version: '3.6.2',
      integrity:
        'sha512-FCqGtGOrMgzUiIrMNMA2YnsOxCNwo31dzqXvclXUC6xeT35NJLKXQJsvbeCTjvoFAwZgEAPg8U6+KAPDGXn8Mg==',
      size: 568_844
    }
  ]
}
