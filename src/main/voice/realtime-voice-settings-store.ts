import { readFile } from 'node:fs/promises'
import {
  realtimeVoiceProviders,
  realtimeVoiceSettingsSchema,
  realtimeVoiceSettingsUpdateSchema,
  type RealtimeVoiceSettings
} from '../../shared/realtime-voice-contracts'
import { isMissingFileError, writeJsonFileAtomically } from '../settings-file-utils'

/** Files from before providers existed hold the MiniCPM-o address and voice at the top. */
function groupByProvider({ gatewayUrl, voice, ...settings }: Record<string, unknown>): Record<string, unknown> {
  return gatewayUrl === undefined && voice === undefined
    ? settings
    : { ...settings, providers: { 'minicpm-o-4.5': { gatewayUrl, voice }, 'minicpm-o-5.5': {} } }
}

export class RealtimeVoiceSettingsStore {
  private queue: Promise<unknown> = Promise.resolve()
  /** Called after changed settings were saved. */
  onChanged?: () => void

  constructor(private readonly path: string) {}

  async get(): Promise<RealtimeVoiceSettings> {
    try {
      return realtimeVoiceSettingsSchema.parse(groupByProvider(JSON.parse(await readFile(this.path, 'utf8'))))
    } catch (error) {
      if (isMissingFileError(error)) return realtimeVoiceSettingsSchema.parse({})
      throw new Error('无法读取实时对话设置', { cause: error })
    }
  }

  update(input: unknown): Promise<RealtimeVoiceSettings> {
    const changes = realtimeVoiceSettingsUpdateSchema.parse(input)
    const operation = this.queue.then(async () => {
      const current = await this.get()
      const providers = { ...current.providers } as Record<string, Record<string, unknown>>
      for (const id of realtimeVoiceProviders) {
        providers[id] = { ...providers[id], ...changes.providers?.[id] }
      }
      const settings = { ...current, ...changes, providers } as RealtimeVoiceSettings
      await writeJsonFileAtomically(this.path, settings)
      this.onChanged?.()
      return settings
    })
    this.queue = operation.catch(() => undefined)
    return operation
  }
}
