import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const paths = vi.hoisted(() => ({ userData: '' }))
vi.mock('electron', () => ({ app: { getPath: () => paths.userData } }))

const bounds = (x: number) => ({ x, y: 0, width: 900, height: 700 })
const file = (): string => join(paths.userData, 'conversation-window-state.json')
const stored = async (): Promise<Record<string, unknown>> => JSON.parse(await readFile(file(), 'utf8')) as Record<string, unknown>
/** A new process: nothing is cached. */
const start = async (): Promise<typeof import('./conversation-window-state')> => {
  vi.resetModules()
  return await import('./conversation-window-state')
}

beforeEach(async () => { paths.userData = await mkdtemp(join(tmpdir(), 'goodbuddy-window-state-')) })
afterEach(async () => { await rm(paths.userData, { recursive: true, force: true }) })

describe('conversation window places', () => {
  it('are remembered for the next start', async () => {
    const first = await start()
    expect(await first.loadConversationWindowBounds('a')).toBeUndefined()
    first.saveConversationWindowBounds('a', bounds(1))
    first.saveConversationWindowBounds('a', bounds(2))
    await vi.waitFor(async () => expect(await stored()).toEqual({ a: bounds(2) }))
    expect(await (await start()).loadConversationWindowBounds('a')).toEqual(bounds(2))
  })

  it('are written at once when the app exits', async () => {
    const state = await start()
    await state.loadConversationWindowBounds('a')
    state.saveConversationWindowBounds('a', bounds(1))
    state.saveConversationWindowBounds('b', bounds(2))
    await state.flushConversationWindowBounds()
    expect(await stored()).toEqual({ a: bounds(1), b: bounds(2) })
  })

  it('ignore an unreadable file and unusable values', async () => {
    await writeFile(file(), '{')
    expect(await (await start()).loadConversationWindowBounds('a')).toBeUndefined()
    await writeFile(file(), JSON.stringify({ a: { x: 1, y: null, width: 900, height: 700 } }))
    expect(await (await start()).loadConversationWindowBounds('a')).toBeUndefined()
  })

  it('forget the windows not moved for longest', async () => {
    const state = await start()
    await state.loadConversationWindowBounds('0')
    for (let index = 0; index < 50; index++) state.saveConversationWindowBounds(`w${index}`, bounds(index))
    state.saveConversationWindowBounds('w0', bounds(100))
    state.saveConversationWindowBounds('w50', bounds(50))
    expect(await state.loadConversationWindowBounds('w0')).toEqual(bounds(100))
    expect(await state.loadConversationWindowBounds('w1')).toBeUndefined()
    await vi.waitFor(async () => expect(Object.keys(await stored())).toHaveLength(50))
    await state.flushConversationWindowBounds()
  })
})
