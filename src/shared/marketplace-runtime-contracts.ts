import { z } from 'zod'

/**
 * Runtimes managed outside the core application code. GoodBuddy pins each
 * Runtime to exact upstream npm tarballs (version + sha512 integrity). The
 * installer may ship a prepared copy (Pi does); users can still install the
 * pinned version, import an offline package, or export one.
 * See docs/agent-runtime/design/marketplace-delivery.md.
 */

export const marketplaceRuntimeIds = ['pi'] as const
export const marketplaceRuntimeIdSchema = z.enum(marketplaceRuntimeIds)
export type MarketplaceRuntimeId = z.infer<typeof marketplaceRuntimeIdSchema>

export const RUNTIME_OFFLINE_PACKAGE_EXTENSION = '.gbruntime'

export const marketplaceRuntimeInstallStateSchema = z.enum([
  'not-installed',
  'installing',
  'installed',
  'update-available',
  'broken'
])
export type MarketplaceRuntimeInstallState = z.infer<
  typeof marketplaceRuntimeInstallStateSchema
>

export const marketplaceRuntimeProgressSchema = z
  .object({
    phase: z.enum(['downloading', 'verifying', 'installing', 'checking']),
    completedBytes: z.number().int().min(0),
    totalBytes: z.number().int().min(0)
  })
  .strict()
export type MarketplaceRuntimeProgress = z.infer<typeof marketplaceRuntimeProgressSchema>

export const marketplaceRuntimeItemSchema = z
  .object({
    runtimeId: marketplaceRuntimeIdSchema,
    state: marketplaceRuntimeInstallStateSchema,
    /** Version GoodBuddy is pinned to and installs. */
    version: z.string(),
    installedVersion: z.string().nullable(),
    installedBytes: z.number().int().min(0).nullable(),
    /**
     * Where the version in use comes from: shipped with GoodBuddy (cannot be
     * uninstalled) or installed by the user under userData (preferred when current).
     */
    source: z.enum(['bundled', 'user']).nullable(),
    /** Version shipped with GoodBuddy, when the installer includes one. */
    bundledVersion: z.string().nullable(),
    downloadBytes: z.number().int().min(0),
    inUse: z.boolean(),
    error: z.string().max(400).nullable(),
    progress: marketplaceRuntimeProgressSchema.nullable()
  })
  .strict()
export type MarketplaceRuntimeItem = z.infer<typeof marketplaceRuntimeItemSchema>

export const marketplaceRuntimeInventorySchema = z
  .object({ runtimes: z.array(marketplaceRuntimeItemSchema) })
  .strict()
export type MarketplaceRuntimeInventory = z.infer<typeof marketplaceRuntimeInventorySchema>

export const marketplaceRuntimeActionSchema = z
  .object({ runtimeId: marketplaceRuntimeIdSchema })
  .strict()

export type MarketplaceRuntimeBridge = {
  getInventory: () => Promise<MarketplaceRuntimeInventory>
  install: (input: { runtimeId: MarketplaceRuntimeId }) => Promise<void>
  /** Opens a file dialog; resolves false when the user cancels. */
  importPackage: (input: { runtimeId: MarketplaceRuntimeId }) => Promise<boolean>
  exportPackage: (input: { runtimeId: MarketplaceRuntimeId }) => Promise<boolean>
  uninstall: (input: { runtimeId: MarketplaceRuntimeId }) => Promise<void>
  onChanged: (listener: (inventory: MarketplaceRuntimeInventory) => void) => () => void
}
