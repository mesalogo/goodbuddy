import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import {
  defaultInAppShortcutSettings,
  inAppShortcutActions,
  inAppShortcutSettingsSchema,
  shortcutAcceleratorSchema,
  type InAppShortcutSettings
} from '../shared/shortcut'
import {
  assertSupportedSettingsVersion,
  isolateCorruptSettingsFile,
  isMissingFileError,
  writeJsonFileAtomically
} from './settings-file-utils'

const CURRENT_SETTINGS_VERSION = 1

// Missing actions fall back to their defaults and unknown ones are dropped, so
// files written by other versions that add or remove actions stay readable.
const storedInAppShortcutSettingsSchema = z.object({
  version: z.literal(CURRENT_SETTINGS_VERSION),
  shortcuts: z
    .object(
      Object.fromEntries(
        inAppShortcutActions.map((action) => [action, shortcutAcceleratorSchema.optional()])
      )
    )
    .passthrough()
})

function withDefaults(shortcuts: Record<string, unknown>): InAppShortcutSettings {
  return Object.fromEntries(
    inAppShortcutActions.map((action) => [
      action,
      typeof shortcuts[action] === 'string' ? shortcuts[action] : defaultInAppShortcutSettings[action]
    ])
  ) as InAppShortcutSettings
}

export class InAppShortcutSettingsStore {
  private settings?: InAppShortcutSettings
  private loadOperation?: Promise<InAppShortcutSettings>
  private updateQueue: Promise<void> = Promise.resolve()

  constructor(private readonly filePath: string) {}

  private async readStored(): Promise<InAppShortcutSettings> {
    let contents: string
    try {
      contents = await readFile(this.filePath, 'utf8')
    } catch (error) {
      if (isMissingFileError(error)) return { ...defaultInAppShortcutSettings }
      throw new Error('In-app shortcut settings could not be read', { cause: error })
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(contents) as unknown
    } catch {
      parsed = undefined
    }
    if (parsed !== undefined) {
      assertSupportedSettingsVersion(
        parsed,
        CURRENT_SETTINGS_VERSION,
        (version) => `当前 GoodBuddy 不支持应用内快捷键设置版本 ${version}，请升级应用后重试`
      )
      const result = storedInAppShortcutSettingsSchema.safeParse(parsed)
      if (result.success) return withDefaults(result.data.shortcuts)
    }
    await isolateCorruptSettingsFile(
      this.filePath,
      'In-app shortcut settings are corrupt and could not be isolated'
    )
    return { ...defaultInAppShortcutSettings }
  }

  private async load(): Promise<InAppShortcutSettings> {
    if (this.settings) return this.settings
    if (!this.loadOperation) {
      this.loadOperation = this.readStored()
        .then((settings) => {
          this.settings = settings
          return settings
        })
        .finally(() => {
          this.loadOperation = undefined
        })
    }
    return this.loadOperation
  }

  async get(): Promise<InAppShortcutSettings> {
    return { ...(await this.load()) }
  }

  update(input: unknown): Promise<InAppShortcutSettings> {
    const operation = this.updateQueue.then(async () => {
      const shortcuts = inAppShortcutSettingsSchema.parse(input)
      await writeJsonFileAtomically(this.filePath, {
        version: CURRENT_SETTINGS_VERSION,
        shortcuts
      })
      this.settings = shortcuts
      return { ...shortcuts }
    })
    this.updateQueue = operation.then(
      () => undefined,
      () => undefined
    )
    return operation
  }
}
