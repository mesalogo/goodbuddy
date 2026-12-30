import { z } from 'zod'
import type { AgentRuntimeProvider } from './runtime-selection-contracts'

/**
 * Runtimes managed outside the core application code. Pi and DeepSeek Harness
 * (`dsh`, including its DS Web client) each ship as one prepared archive that is
 * extracted when installed or first used. Users can install, uninstall, import
 * an offline package, or export one for either. An uninstalled Runtime is not
 * offered in Runtime selectors. Pi can also be upgraded from the ShareServer store.
 * See docs/agent-runtime/design/marketplace-delivery.md and runtime-store.md.
 */

export const marketplaceRuntimeIds = ['pi', 'dsh'] as const
export const marketplaceRuntimeIdSchema = z.enum(marketplaceRuntimeIds)
export type MarketplaceRuntimeId = z.infer<typeof marketplaceRuntimeIdSchema>

/** The Runtime provider each package provides; `dsh` is DeepSeek Harness, including its DS Web client. */
export const marketplaceRuntimeProviders: Record<MarketplaceRuntimeId, AgentRuntimeProvider> = {
  pi: 'pi',
  dsh: 'deepseek-harness'
}

/** Runtimes installable from the store; DeepSeek Harness only ships with GoodBuddy. */
export const storeRuntimeIds: readonly MarketplaceRuntimeId[] = ['pi']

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
    phase: z.enum(['downloading', 'verifying', 'installing']),
    completedBytes: z.number().int().min(0),
    totalBytes: z.number().int().min(0)
  })
  .strict()
export type MarketplaceRuntimeProgress = z.infer<typeof marketplaceRuntimeProgressSchema>

/** Where an installed package came from; recorded with the installation. */
export const runtimePackageOrigins = ['store', 'offline'] as const
export type RuntimePackageOrigin = (typeof runtimePackageOrigins)[number]

export const marketplaceRuntimeItemSchema = z
  .object({
    runtimeId: marketplaceRuntimeIdSchema,
    state: marketplaceRuntimeInstallStateSchema,
    /** Version in use, or the one GoodBuddy ships while the Runtime is uninstalled. */
    version: z.string(),
    installedVersion: z.string().nullable(),
    installedBytes: z.number().int().min(0).nullable(),
    /** `bundled`: shipped with GoodBuddy. Otherwise where the installed package came from. */
    source: z.enum(['bundled', ...runtimePackageOrigins]).nullable(),
    /** Version shipped with GoodBuddy, when the installer includes one. */
    bundledVersion: z.string().nullable(),
    /** A newer installed version whose files are damaged; the shipped version is used instead. */
    damagedVersion: z.string().optional(),
    /**
     * False after the user uninstalls the Runtime (and on a fresh GoodBuddy
     * installation until it is installed): Runtime selectors leave it out.
     */
    selectable: z.boolean(),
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

/** The best package the store has for one Runtime on this machine. */
export const runtimeStoreOfferSchema = z
  .object({
    runtimeId: marketplaceRuntimeIdSchema,
    status: z.enum(['available', 'unsupported-platform', 'requires-app-update']),
    version: z.string(),
    /** Set only when `status` is `available`. */
    artifactId: z.string().nullable(),
    size: z.number().int().min(0).nullable(),
    /** Set only when `status` is `requires-app-update`. */
    minAppVersion: z.string().nullable()
  })
  .strict()
export type RuntimeStoreOffer = z.infer<typeof runtimeStoreOfferSchema>

/** The newest version of a Skill in the store that this machine can use. */
export type SkillStoreOffer = {
  skillId: string
  name: string
  description: string
  publisher: string
  version: string
  size: number
  /** What the publisher says the Skill needs; GoodBuddy shows it but does not install it. */
  requires: string[]
}

/** An MCP service this device may use through its ShareServer. */
export type McpStoreOffer = {
  /** Absolute; an installed MCP server with this URL is the same service. */
  url: string
  name: string
  description: string
  publisher: string
  toolCount: number
}

export type StoreCatalog = {
  serverUrl: string
  /**
   * `public` when this device is not registered or not approved, `anonymous` when it
   * is registered without a member account. Both only see public items. `none` when
   * no ShareServer address was entered yet.
   */
  scope: 'device' | 'anonymous' | 'public' | 'none'
  offers: RuntimeStoreOffer[]
  skills: SkillStoreOffer[]
  mcpServers: McpStoreOffer[]
}

export const runtimeStoreInstallSchema = z
  .object({ runtimeId: marketplaceRuntimeIdSchema, artifactId: z.string().min(1).max(200) })
  .strict()

export type MarketplaceRuntimeBridge = {
  getInventory: () => Promise<MarketplaceRuntimeInventory>
  install: (input: { runtimeId: MarketplaceRuntimeId }) => Promise<void>
  /** Opens a file dialog; resolves false when the user cancels. */
  importPackage: (input: { runtimeId: MarketplaceRuntimeId }) => Promise<boolean>
  exportPackage: (input: { runtimeId: MarketplaceRuntimeId }) => Promise<boolean>
  uninstall: (input: { runtimeId: MarketplaceRuntimeId }) => Promise<void>
  /** Goes back from a newer installed version to the one shipped with GoodBuddy. */
  restoreBundled: (input: { runtimeId: MarketplaceRuntimeId }) => Promise<void>
  /** Reads the catalog of the connected ShareServer; rejects when it cannot be reached. */
  getStoreCatalog: () => Promise<StoreCatalog>
  /** Downloads and installs a store package; resolves false when the user cancels. */
  installFromStore: (input: z.infer<typeof runtimeStoreInstallSchema>) => Promise<boolean>
  cancelDownload: (input: { runtimeId: MarketplaceRuntimeId }) => Promise<void>
  onChanged: (listener: (inventory: MarketplaceRuntimeInventory) => void) => () => void
}
