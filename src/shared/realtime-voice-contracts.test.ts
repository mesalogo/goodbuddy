import { expect, it } from 'vitest'
import {
  realtimeVoiceProviderModels,
  realtimeVoiceSettingsSchema,
  selectedVoiceProvider
} from './realtime-voice-contracts'

it('defaults MiniCPM-o 5.5 to its model-native Agent', () => {
  const settings = realtimeVoiceSettingsSchema.parse({
    provider: 'minicpm-o-5.5',
    providers: { 'minicpm-o-5.5': { realtimeUrl: 'ws://voice.test/v1/realtime' } }
  })
  expect(settings.providers['minicpm-o-5.5'].useNativeAgent).toBe(true)
  expect(selectedVoiceProvider(settings)).toMatchObject({ realtimeUrl: 'ws://voice.test/v1/realtime', useNativeAgent: true })
  expect(realtimeVoiceProviderModels[settings.provider]).toBe('MiniCPM-o 5.5')
})

it('keeps the 4.5 provider on the legacy gateway contract', () => {
  const settings = realtimeVoiceSettingsSchema.parse({
    provider: 'minicpm-o-4.5',
    providers: { 'minicpm-o-4.5': { gatewayUrl: 'ws://voice.test' } }
  })
  expect(selectedVoiceProvider(settings)).toMatchObject({ gatewayUrl: 'ws://voice.test' })
  expect('realtimeUrl' in selectedVoiceProvider(settings)).toBe(false)
})
