import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MagicNotePanelEntry } from './MagicNotePanelEntry'
import { magicNoteDraftStore } from './magic-note-draft-store'
import type { MagicNoteEntry } from '../../shared/magic-notes-contracts'
import i18n from './i18n'

vi.mock('./MagicNoteEditor', () => ({ MagicNoteEditor: ({ initialContent, onChange, onReady }: { initialContent: { ops: { insert: string }[] }; onChange: (value: unknown) => void; onReady?: (value: unknown) => void }) =>
  <textarea aria-label="entry editor" defaultValue={initialContent.ops[0]?.insert}
    ref={element => { if (element && !element.dataset.ready) { element.dataset.ready = '1'; onReady?.(initialContent) } }}
    onChange={event => onChange({ version: 1, ops: [{ insert: event.target.value }] })} /> }))
vi.mock('./MagicNoteContent', () => ({ MagicNoteContent: ({ content }: { content: { ops: { insert: string }[] } }) => <div>{content.ops[0]?.insert}</div> }))

const text = 'Full long entry '.repeat(70) + 'TAIL_MARKER'
const entry: MagicNoteEntry = { id: '00000000-0000-4000-8000-000000000602', noteId: '00000000-0000-4000-8000-000000000601',
  content: { version: 1, ops: [{ insert: text }] }, plainText: text, comments: [], revision: 3, createdAt: '', updatedAt: '' }
const updateEntry = vi.fn()
beforeEach(async () => {
  magicNoteDraftStore.dispose()
  vi.clearAllMocks()
  await i18n.changeLanguage('en-US')
  Object.defineProperty(window, 'goodbuddy', { configurable: true, value: { magicNotes: {
    getDraft: async () => null, saveDraft: async () => undefined, updateEntry
  } } })
})
afterEach(() => { cleanup(); magicNoteDraftStore.dispose() })

it('expands the full body and quotes it without sending a message', async () => {
  const quote = vi.fn()
  render(<MagicNotePanelEntry entry={entry} noteTitle="Research" onSaved={vi.fn()} onError={vi.fn()} onQuote={quote} />)
  expect(screen.queryByText(/TAIL_MARKER/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Read full entry' }))
  expect(await screen.findByText(/TAIL_MARKER/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Quote in conversation' }))
  expect(quote).toHaveBeenCalledWith(expect.stringContaining(text))
  expect(updateEntry).not.toHaveBeenCalled()
})

it('restores edits, preserves revision conflicts and clears the draft only after successful save', async () => {
  const key = `panel-${entry.id}`
  const content = { version: 1 as const, ops: [{ insert: 'Retained edit' }] }
  magicNoteDraftStore.set(key, { editing: { id: entry.id, revision: 2, original: entry.content, content } })
  updateEntry.mockRejectedValueOnce(new Error('revision conflict')).mockResolvedValueOnce({ id: entry.noteId })
  const saved = vi.fn()
  render(<MagicNotePanelEntry entry={entry} noteTitle="Research" onSaved={saved} onError={vi.fn()} />)
  expect(await screen.findByLabelText('entry editor')).toHaveValue('Retained edit')
  expect(await screen.findByRole('alert')).toHaveTextContent('updated after your draft')
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('revision conflict'))
  expect(magicNoteDraftStore.get(key)?.editing?.content).toEqual(content)
  expect(updateEntry).toHaveBeenLastCalledWith({ entryId: entry.id, expectedRevision: entry.revision, content })
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
  await waitFor(() => expect(saved).toHaveBeenCalled())
  expect(magicNoteDraftStore.get(key)).toBeNull()
  expect(screen.queryByLabelText('entry editor')).not.toBeInTheDocument()
})

it('cancels an untouched edit directly and asks before discarding a changed one', async () => {
  const key = `panel-${entry.id}`
  render(<MagicNotePanelEntry entry={entry} noteTitle="Research" onSaved={vi.fn()} onError={vi.fn()} />)
  const openEditor = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    return screen.findByLabelText('entry editor')
  }
  await openEditor()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('entry editor')).not.toBeInTheDocument()
  expect(magicNoteDraftStore.get(key) ?? null).toBeNull()

  fireEvent.change(await openEditor(), { target: { value: 'Changed' } })
  expect(magicNoteDraftStore.get(key)?.editing?.content).toEqual({ version: 1, ops: [{ insert: 'Changed' }] })
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Discard and switch' }))
  expect(screen.queryByLabelText('entry editor')).not.toBeInTheDocument()
  expect(magicNoteDraftStore.get(key)).toBeNull()
})
