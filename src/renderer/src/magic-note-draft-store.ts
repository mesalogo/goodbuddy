import type { MagicNoteLocalDraft } from '../../shared/magic-note-drafts'

type DraftApi = {
  getDraft: (key: string) => Promise<MagicNoteLocalDraft | null>
  saveDraft: (key: string, draft: MagicNoteLocalDraft | null) => Promise<void>
}

/** Unsaved editing state only; published notes remain owned by note storage. */
export function createMagicNoteDraftStore(api: () => DraftApi) {
  const values = new Map<string, MagicNoteLocalDraft | null>()
  const pending = new Set<string>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const writes = new Map<string, Promise<void>>()
  const failures = new Set<string>()
  const listeners = new Set<() => void>()
  const emit = () => { for (const listener of listeners) listener() }
  const flush = async (key: string): Promise<void> => {
    clearTimeout(timers.get(key))
    timers.delete(key)
    const previous = writes.get(key)
    if (previous) { await previous; return flush(key) }
    if (!pending.has(key)) return
    const value = values.get(key) ?? null
    pending.delete(key)
    const write = Promise.resolve().then(() => api().saveDraft(key, value))
    writes.set(key, write)
    try {
      await write
      failures.delete(key)
    } catch (error) {
      pending.add(key)
      failures.add(key)
      throw error
    } finally {
      writes.delete(key)
      emit()
    }
    if (pending.has(key)) await flush(key)
  }
  return {
    dispose(): void {
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
      values.clear()
      pending.clear()
      failures.clear()
    },
    get: (key: string) => values.get(key),
    async load(key: string): Promise<MagicNoteLocalDraft | null> {
      if (values.has(key)) return values.get(key) ?? null
      const value = await api().getDraft(key)
      if (!values.has(key)) values.set(key, value)
      return values.get(key) ?? null
    },
    set(key: string, value: MagicNoteLocalDraft | null): void {
      values.set(key, value)
      pending.add(key)
      clearTimeout(timers.get(key))
      timers.set(key, setTimeout(() => { void flush(key).catch(() => undefined) }, 500))
      emit()
    },
    flush,
    async flushAll(): Promise<void> { await Promise.all([...new Set([...pending, ...writes.keys()])].map(flush)) },
    status: (): 'saved' | 'pending' | 'error' => failures.size ? 'error' : pending.size || writes.size ? 'pending' : 'saved',
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    }
  }
}

export const magicNoteDraftStore = createMagicNoteDraftStore(() => window.goodbuddy.magicNotes)
