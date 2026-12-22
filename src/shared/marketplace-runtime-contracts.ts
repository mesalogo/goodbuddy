import { z } from 'zod'
import type { AgentRuntimeProvider } from './runtime-selection-contracts'

/**
 * Runtimes managed outside the core application code. Pi and DeepSeek Harness
 * (`dsh`, including its DS Web client) each ship as one prepared archive that is
 * extracted when installed or first used. Users can install, uninstall, import
 * an offline package, or export one for either. An uninstalled Runtime is not
 * offered in Runtime selectors.
 * See docs/agent-runtime/design/marketplace-delivery.md.
 */

export const marketplaceRuntimeIds = ['pi', 'dsh'] as const
export const marketplaceRuntimeIdSchema = z.enum(marketplaceRuntimeIds)
export type MarketplaceRuntimeId = z.infer<typeof marketplaceRuntimeIdSchema>

/** The Runtime provider each package provides; `dsh` is DeepSeek Harness, including its DS Web client. */
export const marketplaceRuntimeProviders: Record<MarketplaceRuntimeId, AgentRuntimeProvider> = {
  pi: 'pi',
  dsh: 'deepseek-harness'
}

export const RUNTIME_OFFLINE_PACKAGE_EXTENSION = '.gbruntime'

export const marketplaceRuntimeInstallStateSchema = z.enum([
  'not-installed',
  'installing',
  'installed',
  'broken'
])
export type MarketplaceRuntimeInstallState = z.infer<
  typeof marketplaceRuntimeInstallStateSchema
>

export const marketplaceRuntimeProgressSchema = z
  .object({
    phase: z.enum(['verifying', 'installing']),
    completedBytes: z.number().int().min(0),
    totalBytes: z.number().int().min(0)
  })
  .strict()
export type MarketplaceRuntimeProgress = z.infer<typeof marketplaceRuntimeProgressSchema>

export const marketplaceRuntimeItemSchema = z
  .object({
    runtimeId: marketplaceRuntimeIdSchema,
    state: marketplaceRuntimeInstallStateSchema,
    /** Version GoodBuddy ships and installs (or the imported version when none ships). */
    version: z.string(),
    installedVersion: z.string().nullable(),
    installedBytes: z.number().int().min(0).nullable(),
    /** Installed from the archive shipped with GoodBuddy, or from an imported offline package. */
    source: z.enum(['bundled', 'user']).nullable(),
    /** Version shipped with GoodBuddy, when the installer includes one. */
    bundledVersion: z.string().nullable(),
    /**
     * False after the user uninstalls the Runtime (and on a fresh GoodBuddy
     * installation until it is installed): Runtime selectors leave it out.
     */
    selectable: z.boolean(),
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
