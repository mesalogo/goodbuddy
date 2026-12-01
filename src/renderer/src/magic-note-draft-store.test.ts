import { afterEach, expect, it, vi } from 'vitest'
import { createMagicNoteDraftStore } from './magic-note-draft-store'

afterEach(() => vi.useRealTimers())

it('coalesces typing and persists the latest draft after an in-flight write', async () => {
  vi.useFakeTimers()
  let finish!: () => void
  const saveDraft = vi.fn().mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve })).mockResolvedValue(undefined)
  const store = createMagicNoteDraftStore(() => ({ getDraft: async () => null, saveDraft }))
  store.set('workspace-session', { title: 'a' })
  store.set('workspace-session', { title: 'b' })
  await vi.advanceTimersByTimeAsync(500)
  expect(saveDraft).toHaveBeenCalledExactlyOnceWith('workspace-session', { title: 'b' })
  store.set('workspace-session', { title: 'c' })
  finish()
  await store.flushAll()
  expect(saveDraft).toHaveBeenLastCalledWith('workspace-session', { title: 'c' })
  expect(store.status()).toBe('saved')
  store.dispose()
})

it('keeps failed drafts for retry and never replaces newer input with a late read', async () => {
  let finish!: (value: { title: string }) => void
  const saveDraft = vi.fn().mockRejectedValueOnce(new Error('disk full')).mockResolvedValue(undefined)
  const store = createMagicNoteDraftStore(() => ({ getDraft: () => new Promise(resolve => { finish = resolve }), saveDraft }))
  const load = store.load('panel-session')
  store.set('panel-session', { title: 'new input' })
  finish({ title: 'old disk copy' })
  expect(await load).toEqual({ title: 'new input' })
  await expect(store.flushAll()).rejects.toThrow('disk full')
  expect(store.status()).toBe('error')
  expect(store.get('panel-session')).toEqual({ title: 'new input' })
  await store.flushAll()
  expect(store.status()).toBe('saved')
  store.set('panel-session', null)
  await store.flushAll()
  expect(saveDraft).toHaveBeenLastCalledWith('panel-session', null)
  store.dispose()
})
