import { readFile } from 'node:fs/promises'
import {
  realtimeVoiceSettingsSchema,
  realtimeVoiceSettingsUpdateSchema,
  type RealtimeVoiceSettings
} from '../../shared/realtime-voice-contracts'
import { isMissingFileError, writeJsonFileAtomically } from '../settings-file-utils'

export class RealtimeVoiceSettingsStore {
  private queue: Promise<unknown> = Promise.resolve()
  /** Called after changed settings were saved. */
  onChanged?: () => void

  constructor(private readonly path: string) {}

  async get(): Promise<RealtimeVoiceSettings> {
    try {
      return realtimeVoiceSettingsSchema.parse(JSON.parse(await readFile(this.path, 'utf8')))
    } catch (error) {
      if (isMissingFileError(error)) return realtimeVoiceSettingsSchema.parse({})
      throw new Error('无法读取实时对话设置', { cause: error })
    }
  }

  update(input: unknown): Promise<RealtimeVoiceSettings> {
    const changes = realtimeVoiceSettingsUpdateSchema.parse(input)
    const operation = this.queue.then(async () => {
      const settings = { ...await this.get(), ...changes }
      await writeJsonFileAtomically(this.path, settings)
      this.onChanged?.()
      return settings
    })
    this.queue = operation.catch(() => undefined)
    return operation
  }
}
