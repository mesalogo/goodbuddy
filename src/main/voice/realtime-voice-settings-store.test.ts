import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { RealtimeVoiceSettingsStore } from './realtime-voice-settings-store'

let directory: string
beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), 'goodbuddy-voice-')) })
afterEach(() => rm(directory, { recursive: true, force: true }))

const stored = (gatewayUrl: string, voice: string, options: object = {}): object => ({
  provider: 'minicpm-o-4.5', providers: { 'minicpm-o-4.5': { gatewayUrl, voice }, 'minicpm-o-5.5': { realtimeUrl: '', voice: '', useNativeAgent: true } }, speakReplies: true, bargeIn: true, earlyTranscription: true, turnEndSilenceMs: 1000, ...options
})

it('reads files from before providers and options existed and merges concurrent changes', async () => {
  const path = join(directory, 'settings.json')
  const store = new RealtimeVoiceSettingsStore(path)
  expect(await store.get()).toEqual(stored('', ''))
  await writeFile(path, JSON.stringify({ gatewayUrl: 'ws://voice.test', voice: '女声', bargeIn: false }))
  expect(await store.get()).toEqual(stored('ws://voice.test', '女声', { bargeIn: false }))
  await writeFile(path, JSON.stringify({ gatewayUrl: 'ws://voice.test' }))
  expect(await store.get()).toEqual(stored('ws://voice.test', ''))
  await Promise.all([
    store.update({ providers: { 'minicpm-o-4.5': { voice: '男声' } } }),
    store.update({ speakReplies: false })
  ])
  expect(await store.get()).toEqual(stored('ws://voice.test', '男声', { speakReplies: false }))
  expect(() => store.update({ providers: { 'minicpm-o-4.5': { gatewayUrl: 'http://voice.test' } } })).toThrow()
  expect(() => store.update({ turnEndSilenceMs: 100 })).toThrow()
  expect(() => store.update({ turnEndSilenceMs: 5001 })).toThrow()
})

it('reports a change once the new settings can be read', async () => {
  const store = new RealtimeVoiceSettingsStore(join(directory, 'settings.json'))
  const seen: Promise<string>[] = []
  store.onChanged = () => { seen.push(store.get().then((settings) => settings.providers['minicpm-o-4.5'].gatewayUrl)) }
  await store.update({ providers: { 'minicpm-o-4.5': { gatewayUrl: 'ws://voice.test' } } })
  await store.update({ providers: { 'minicpm-o-4.5': { gatewayUrl: '' } } })
  expect(seen).toHaveLength(2)
  expect(await seen[1]).toBe('')
})
