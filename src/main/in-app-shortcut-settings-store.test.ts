import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { defaultInAppShortcutSettings } from '../shared/shortcut'
import { InAppShortcutSettingsStore } from './in-app-shortcut-settings-store'

const directories: string[] = []

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })
    )
  )
})

async function createStore(): Promise<{
  directory: string
  filePath: string
  store: InAppShortcutSettingsStore
}> {
  const directory = await mkdtemp(join(tmpdir(), 'goodbuddy-in-app-shortcut-'))
  directories.push(directory)
  const filePath = join(directory, 'in-app-shortcut-settings.json')
  return { directory, filePath, store: new InAppShortcutSettingsStore(filePath) }
}

describe('InAppShortcutSettingsStore', () => {
  it('returns the defaults without writing a file', async () => {
    const { filePath, store } = await createStore()
    await expect(store.get()).resolves.toEqual(defaultInAppShortcutSettings)
    await expect(readFile(filePath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('persists canonical versioned shortcuts and reloads them', async () => {
    const { filePath, store } = await createStore()
    await expect(
      store.update({ ...defaultInAppShortcutSettings, toggleSidebar: 'ctrl+shift+b' })
    ).resolves.toEqual({ ...defaultInAppShortcutSettings, toggleSidebar: 'Control+Shift+B' })
    expect(JSON.parse(await readFile(filePath, 'utf8'))).toEqual({
      version: 1,
      shortcuts: { ...defaultInAppShortcutSettings, toggleSidebar: 'Control+Shift+B' }
    })
    await expect(new InAppShortcutSettingsStore(filePath).get()).resolves.toEqual({
      ...defaultInAppShortcutSettings,
      toggleSidebar: 'Control+Shift+B'
    })
  })

  it('fills missing actions with defaults and ignores unknown ones', async () => {
    const { filePath, store } = await createStore()
    await writeFile(filePath, JSON.stringify({
      version: 1,
      shortcuts: { openSettings: 'Control+;', futureAction: 'Control+J' }
    }))
    await expect(store.get()).resolves.toEqual({ ...defaultInAppShortcutSettings, openSettings: 'Control+;' })
  })

  it('isolates a corrupt file and falls back to defaults', async () => {
    const { directory, filePath, store } = await createStore()
    await writeFile(filePath, '{not json')
    await expect(store.get()).resolves.toEqual(defaultInAppShortcutSettings)
    expect((await readdir(directory)).some((name) => name.includes('.corrupt-'))).toBe(true)
  })

  it('rejects newer setting versions', async () => {
    const { filePath, store } = await createStore()
    await writeFile(filePath, JSON.stringify({ version: 2, shortcuts: {} }))
    await expect(store.get()).rejects.toThrow('不支持应用内快捷键设置版本 2')
  })

  it('rejects invalid shortcuts without replacing saved state', async () => {
    const { filePath, store } = await createStore()
    await store.update(defaultInAppShortcutSettings)
    const saved = await readFile(filePath, 'utf8')
    await expect(store.update({ ...defaultInAppShortcutSettings, openSettings: 'K' })).rejects.toThrow()
    expect(await readFile(filePath, 'utf8')).toBe(saved)
  })
})
