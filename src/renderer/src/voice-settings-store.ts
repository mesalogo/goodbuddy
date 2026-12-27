import { useSyncExternalStore } from 'react'
import type { RealtimeVoiceSettings, RealtimeVoiceSettingsUpdate } from '../../shared/realtime-voice-contracts'

// Shared by the title bar icon and the settings: the icon follows the saved address at once.
let current: RealtimeVoiceSettings | undefined
const listeners = new Set<() => void>()

function publish(value: RealtimeVoiceSettings): void {
  current = value
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Undefined until the settings were loaded. */
export const useVoiceSettings = (): RealtimeVoiceSettings | undefined =>
  useSyncExternalStore(subscribe, () => current)

export async function loadVoiceSettings(): Promise<void> {
  const settings = await window.goodbuddy.realtimeVoice?.getSettings()
  if (settings) publish(settings)
}

export async function saveVoiceSettings(update: RealtimeVoiceSettingsUpdate): Promise<void> {
  const settings = await window.goodbuddy.realtimeVoice?.updateSettings(update)
  if (settings) publish(settings)
}
