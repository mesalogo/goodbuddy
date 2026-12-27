import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { RealtimeVoiceSettingsStore } from './realtime-voice-settings-store'

let directory: string
beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), 'goodbuddy-voice-')) })
afterEach(() => rm(directory, { recursive: true, force: true }))

it('reads a file from before the options existed and merges concurrent changes', async () => {
  const path = join(directory, 'settings.json')
  await writeFile(path, JSON.stringify({ gatewayUrl: 'ws://voice.test' }))
  const store = new RealtimeVoiceSettingsStore(path)
  expect(await store.get()).toEqual({ gatewayUrl: 'ws://voice.test', speakReplies: true, voice: '', bargeIn: true })
  await Promise.all([store.update({ voice: '男声' }), store.update({ speakReplies: false })])
  expect(await store.get()).toEqual({ gatewayUrl: 'ws://voice.test', speakReplies: false, voice: '男声', bargeIn: true })
  expect(() => store.update({ gatewayUrl: 'http://voice.test' })).toThrow()
})

it('reports a change once the new settings can be read', async () => {
  const store = new RealtimeVoiceSettingsStore(join(directory, 'settings.json'))
  const seen: Promise<string>[] = []
  store.onChanged = () => { seen.push(store.get().then((settings) => settings.gatewayUrl)) }
  await store.update({ gatewayUrl: 'ws://voice.test' })
  await store.update({ gatewayUrl: '' })
  expect(seen).toHaveLength(2)
  expect(await seen[1]).toBe('')
})
