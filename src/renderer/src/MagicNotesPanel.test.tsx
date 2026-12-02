import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DesktopApi } from '../../shared/contracts'
import type { MagicNoteDetail, MagicNoteSource } from '../../shared/magic-notes-contracts'
import { magicNoteRichContentSchema } from '../../shared/magic-notes-contracts'
import { capturedNoteContent, MagicNotesPanel } from './MagicNotesPanel'
import { useMagicNoteDraft } from './use-magic-note-draft'
import { MagicNoteSource as SourceBar } from './MagicNoteSource'
import i18n from './i18n'
import { magicNoteDraftStore } from './magic-note-draft-store'

vi.mock('./MagicNoteEditor', () => ({ MagicNoteEditor: ({ initialContent, ariaLabel, onChange }: { initialContent?: { ops: { insert: string }[] }; ariaLabel: string; onChange: (value: unknown) => void }) =>
  <textarea aria-label={ariaLabel} defaultValue={initialContent?.ops.map(op => op.insert).join('').replace(/\n$/, '') ?? ''} onChange={event => onChange({ version: 1, ops: [{ insert: event.target.value }] })} /> }))
vi.mock('./MagicNoteContent', () => ({ MagicNoteContent: ({ content }: { content: { ops: { insert: string }[] } }) => <div>{content.ops[0]?.insert}</div> }))

const note: MagicNoteDetail = { id: '00000000-0000-4000-8000-000000000601', title: 'Release decisions', preview: 'Existing text', entryCount: 0, entries: [], pinned: true, tags: [], revision: 1, createdAt: '2026-09-26T00:00:00Z', updatedAt: '2026-09-26T00:00:00Z' }
const source: MagicNoteSource = { kind: 'message', conversationId: 'conversation-a', messageIds: ['message-a'], capturedAt: '2026-09-26T00:00:00Z', conversationTitle: 'Discussion A', projectName: 'Project A' }
const entry = { id: '00000000-0000-4000-8000-000000000602', noteId: note.id, content: capturedNoteContent('Captured text'), plainText: 'Captured text', comments: [], revision: 1, createdAt: note.createdAt, updatedAt: note.updatedAt, source }
const search = vi.fn<DesktopApi['magicNotes']['search']>()
const get = vi.fn<DesktopApi['magicNotes']['get']>()
const create = vi.fn<DesktopApi['magicNotes']['create']>()
const createEntry = vi.fn<DesktopApi['magicNotes']['createEntry']>()
const analyze = vi.fn<DesktopApi['magicNotes']['analyze']>()
const update = vi.fn<DesktopApi['magicNotes']['update']>()
const removeEntry = vi.fn<DesktopApi['magicNotes']['removeEntry']>()
const onNotify = vi.fn()
const onOpenWorkspace = vi.fn()
let onChanged: () => void

async function findRecord(entryId: string): Promise<HTMLElement> {
  return waitFor(() => {
    const record = document.getElementById(`compact-note-entry-${entryId}`)
    if (!record) throw new Error(`record ${entryId} not rendered`)
    return record
  })
}

function Harness({ mode = 'immediate' }: { mode?: 'immediate' | 'after-save-auto' | 'after-save-manual' }): React.JSX.Element {
  const state = useMagicNoteDraft()
  const [visible, setVisible] = useState(true)
  return <>
    <button onClick={() => setVisible(value => !value)}>Hide panel</button>
    <button onClick={() => { void state.guard().then(allowed => { if (allowed) state.setDraft({ text: 'Captured text', initialText: 'Captured text', title: 'Discussion A', initialTitle: 'Discussion A', targetId: '', newNote: false, source }) }) }}>Capture</button>
    <button onClick={() => { void state.guard().then(allowed => { if (allowed) { state.setDraft(undefined); setVisible(false) } }) }}>Close tab</button>
    <div hidden={!visible}><MagicNotesPanel state={state} active={visible} commentMode={mode} onNotify={onNotify} onOpenWorkspace={onOpenWorkspace} onOpenSource={async () => 'opened'} onCancelCapture={vi.fn()} /></div>
    {state.confirmation}
  </>
}

beforeEach(async () => {
  magicNoteDraftStore.dispose()
  vi.resetAllMocks()
  await i18n.changeLanguage('en-US')
  search.mockResolvedValue([note])
  get.mockResolvedValue(note)
  const saved = { ...note, entries: [entry], entryCount: 1, createdEntryId: entry.id }
  create.mockImplementation(async () => { get.mockResolvedValue(saved); return saved })
  createEntry.mockImplementation(async () => { get.mockResolvedValue(saved); return saved })
  analyze.mockResolvedValue(note)
  Object.defineProperty(window, 'goodbuddy', { configurable: true, value: { magicNotes: { getDraft: vi.fn(async () => null), saveDraft: vi.fn(async () => undefined), search, get, create, createEntry, analyze, update, removeEntry, onChanged: (listener: () => void) => { onChanged = listener; return vi.fn() } } } })
})
afterEach(cleanup)
async function composer(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: 'New entry' }))
  return screen.findByLabelText('New entry content')
}

describe('compact notes', () => {
  it('creates the note and captured entry in one explicit submit and focuses the returned entry', async () => {
    render(<Harness />)
    fireEvent.click(screen.getByText('Capture'))
    await screen.findByDisplayValue('Captured text')
    expect(screen.getByRole('textbox', { name: 'Text to add' })).toBeVisible()
    expect(screen.queryByText('Text to add')).not.toBeInTheDocument()
    expect(screen.queryByText('Global')).not.toBeInTheDocument()
    expect(create).not.toHaveBeenCalled()
    expect(document.querySelector('.magic-note-panel__footer p')).toBeNull()
    expect(screen.getByRole('button', { name: 'Add to note' })).toBeDisabled()
    expect(screen.queryByText(/excluding reasoning/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'What gets saved' }))
    expect(screen.getByRole('tooltip')).toHaveTextContent('excluding reasoning')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'New note' }))
    expect(screen.getByLabelText('Note title')).toHaveValue('Discussion A')
    expect(document.getElementById('compact-note-validation')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add to note' }))
    await waitFor(() => {
      expect(create).toHaveBeenCalledWith({ title: 'Discussion A', content: capturedNoteContent('Captured text'), source })
      expect(createEntry).not.toHaveBeenCalled()
      expect(document.activeElement).toHaveAttribute('id', `compact-note-entry-${entry.id}`)
    })
    expect(analyze).not.toHaveBeenCalled()
    expect(onNotify).toHaveBeenCalledWith({ tone: 'success', message: 'Entry saved' })
  })

  it('preserves edited content and source through hiding, refresh, failure, and retry', async () => {
    render(<Harness />)
    fireEvent.click(screen.getByText('Capture'))
    const text = await screen.findByLabelText('Text to add')
    fireEvent.change(text, { target: { value: 'Edited **Markdown**\n```ts\nconst a = 1\n```' } })
    fireEvent.click(await screen.findByRole('button', { name: /Release decisions/ }))
    await waitFor(() => expect(get).toHaveBeenCalledWith(note.id))
    fireEvent.click(screen.getByText('Hide panel'))
    act(() => onChanged())
    fireEvent.click(screen.getByText('Hide panel'))
    expect(await screen.findByLabelText('Text to add')).toHaveValue('Edited **Markdown**\n```ts\nconst a = 1\n```')
    createEntry.mockRejectedValueOnce(new Error('Disk full'))
    fireEvent.click(screen.getByRole('button', { name: 'Add to note' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Disk full')
    expect(screen.getByLabelText('Text to add')).toHaveValue('Edited **Markdown**\n```ts\nconst a = 1\n```')
    fireEvent.click(screen.getByRole('button', { name: 'Add to note' }))
    await waitFor(() => expect(createEntry).toHaveBeenCalledTimes(2))
    expect(createEntry).toHaveBeenLastCalledWith({ noteId: note.id, content: capturedNoteContent('Edited **Markdown**\n```ts\nconst a = 1\n```'), source })
  })

  it('guards close, replacement, modified cancellation, and workspace navigation', async () => {
    render(<Harness />)
    fireEvent.click(screen.getByText('Capture'))
    await screen.findByDisplayValue('Captured text')
    for (const action of ['Close tab', 'Capture']) {
      fireEvent.click(screen.getByText(action))
      const dialog = await screen.findByRole('dialog')
      fireEvent.click(within(dialog).getByRole('button', { name: 'Continue editing' }))
      expect(screen.getByLabelText('Text to add')).toHaveValue('Captured text')
    }
    fireEvent.change(screen.getByLabelText('Text to add'), { target: { value: 'Changed preview' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard and switch' }))
    fireEvent.click(await screen.findByRole('button', { name: /Release decisions/ }))
    fireEvent.change(await composer(), { target: { value: 'Quick draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'Open in full workspace' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('New entry content')).toHaveValue('Quick draft')
    await waitFor(() => expect(onOpenWorkspace).toHaveBeenCalledWith(note.id, undefined))
  })

  it('appends rich entries from the panel without requesting AI comments, whatever the comment mode', async () => {
    render(<Harness mode="after-save-auto" />)
    fireEvent.click(await screen.findByRole('button', { name: /Release decisions/ }))
    fireEvent.change(await composer(), { target: { value: 'Quick text' } })
    expect(screen.getByRole('button', { name: 'Save entry' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Save entry' }))
    await waitFor(() => expect(createEntry).toHaveBeenCalledOnce())
    expect(createEntry).toHaveBeenCalledWith({ noteId: note.id, content: { version: 1, ops: [{ insert: 'Quick text' }] } })
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith({ tone: 'success', message: 'Entry saved' }))
    expect(analyze).not.toHaveBeenCalled()
    expect(await screen.findByRole('button', { name: 'New entry' })).toBeVisible()
  })

  it('restores an unsaved panel entry after leaving and returning', async () => {
    const view = render(<Harness />)
    fireEvent.click(await screen.findByRole('button', { name: /Release decisions/ }))
    fireEvent.change(await composer(), { target: { value: 'Half written' } })
    view.unmount()
    render(<Harness />)
    fireEvent.click(await screen.findByRole('button', { name: /Release decisions/ }))
    expect(await screen.findByLabelText('New entry content')).toHaveValue('Half written')
  })

  it('renames and pins the open note from the panel header', async () => {
    update.mockResolvedValue({ ...note, title: 'Renamed', revision: 2 })
    render(<Harness />)
    fireEvent.click(await screen.findByRole('button', { name: /Release decisions/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Rename note' }))
    const title = await screen.findByRole('textbox', { name: 'Note title' })
    fireEvent.change(title, { target: { value: 'Renamed' } })
    fireEvent.blur(title)
    await waitFor(() => expect(update).toHaveBeenCalledWith({ noteId: note.id, expectedRevision: 1, title: 'Renamed' }))
    fireEvent.click(screen.getByRole('button', { name: 'Unpin note' }))
    await waitFor(() => expect(update).toHaveBeenLastCalledWith({ noteId: note.id, expectedRevision: 2, pinned: false }))
  })

  it('deletes a record only after confirmation', async () => {
    get.mockResolvedValue({ ...note, entries: [entry], entryCount: 1 })
    removeEntry.mockResolvedValue({ ...note, entries: [], entryCount: 0, revision: 2 })
    render(<Harness />)
    fireEvent.click(await screen.findByRole('button', { name: /Release decisions/ }))
    const record = within(await findRecord(entry.id))
    fireEvent.click(record.getByRole('button', { name: 'Delete entry' }))
    expect(removeEntry).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('group', { name: 'Delete entry' })).getByRole('button', { name: 'Delete entry' }))
    await waitFor(() => expect(removeEntry).toHaveBeenCalledWith(entry.id))
  })

  it('pins a record from its header button and lists it first', async () => {
    const older = { ...entry, id: '00000000-0000-4000-8000-000000000603', plainText: 'Older text', content: capturedNoteContent('Older text') }
    get.mockResolvedValue({ ...note, entries: [entry, older], entryCount: 2 })
    update.mockResolvedValue({ ...note, entries: [entry, older], entryCount: 2, pinnedEntryId: older.id, revision: 2 })
    render(<Harness />)
    fireEvent.click(await screen.findByRole('button', { name: /Release decisions/ }))
    const record = within(await findRecord(older.id))
    fireEvent.click(record.getByRole('button', { name: 'Pin entry' }))
    await waitFor(() => expect(update).toHaveBeenCalledWith({ noteId: note.id, expectedRevision: 1, pinnedEntryId: older.id }))
    await waitFor(() => expect(document.querySelector('.magic-note-entry')?.id).toBe(`compact-note-entry-${older.id}`))
    expect(within(document.getElementById(`compact-note-entry-${older.id}`)!).getByRole('button', { name: 'Unpin entry' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('keeps the composer collapsed until used and confirms before discarding written text', async () => {
    render(<Harness />)
    fireEvent.click(await screen.findByRole('button', { name: /Release decisions/ }))
    await screen.findByRole('button', { name: 'New entry' })
    expect(screen.queryByLabelText('New entry content')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save entry' })).not.toBeInTheDocument()
    fireEvent.change(await composer(), { target: { value: 'Keep me' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    const group = await screen.findByRole('alertdialog', { name: 'Discard this unsaved draft?' })
    fireEvent.click(within(group).getByRole('button', { name: 'Continue editing' }))
    expect(screen.getByLabelText('New entry content')).toHaveValue('Keep me')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Discard this unsaved draft?' })).getByRole('button', { name: 'Discard and switch' }))
    expect(await screen.findByRole('button', { name: 'New entry' })).toBeVisible()
    expect(screen.queryByLabelText('New entry content')).not.toBeInTheDocument()
  })

  it('opens the full workspace at a record from its header button', async () => {
    get.mockResolvedValue({ ...note, entries: [entry], entryCount: 1 })
    render(<Harness />)
    fireEvent.click(await screen.findByRole('button', { name: /Release decisions/ }))
    const record = within(await findRecord(entry.id))
    fireEvent.click(record.getByRole('button', { name: 'Open in full workspace' }))
    await waitFor(() => expect(onOpenWorkspace).toHaveBeenCalledWith(note.id, entry.id))
  })

  it('shows the capture flow, not the composer, while a capture draft is open', async () => {
    render(<Harness />)
    fireEvent.click(screen.getByText('Capture'))
    await screen.findByDisplayValue('Captured text')
    expect(screen.queryByLabelText('New entry content')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New entry' })).not.toBeInTheDocument()
  })

  it('keeps a successful save when the panel composer is retried after a failure', async () => {
    createEntry.mockRejectedValueOnce(new Error('Disk full'))
    render(<Harness />)
    fireEvent.click(await screen.findByRole('button', { name: /Release decisions/ }))
    fireEvent.change(await composer(), { target: { value: 'Quick text' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save entry' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Disk full')
    expect(screen.getByLabelText('New entry content')).toHaveValue('Quick text')
    fireEvent.click(screen.getByRole('button', { name: 'Save entry' }))
    await waitFor(() => expect(createEntry).toHaveBeenCalledTimes(2))
  })

  it('locks duplicate submission until the save completes', async () => {
    let finish!: (result: Awaited<ReturnType<DesktopApi['magicNotes']['createEntry']>>) => void
    createEntry.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    render(<Harness />)
    fireEvent.click(await screen.findByRole('button', { name: /Release decisions/ }))
    fireEvent.change(await composer(), { target: { value: 'In-flight text' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save entry' }))
    expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Saving...' }))
    expect(createEntry).toHaveBeenCalledOnce()
    await act(async () => finish({ ...note, entries: [entry], entryCount: 1, createdEntryId: entry.id }))
    expect(await screen.findByRole('button', { name: 'New entry' })).toBeVisible()
  })

  it('saves a captured preview beyond the former text cap unchanged', async () => {
    render(<Harness />)
    fireEvent.click(screen.getByText('Capture'))
    const preview = await screen.findByLabelText('Text to add')
    const oversized = 'x'.repeat(512_001)
    fireEvent.change(preview, { target: { value: oversized } })
    fireEvent.click(screen.getByRole('button', { name: 'New note' }))
    expect(preview).toHaveValue(oversized)
    expect(screen.getByRole('button', { name: 'Add to note' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Add to note' }))
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ content: capturedNoteContent(oversized) })))
  })

  it('requires a non-empty title but accepts titles beyond the former length cap', async () => {
    render(<Harness />)
    fireEvent.click(await screen.findByRole('button', { name: 'New note' }))
    const title = screen.getByRole('textbox', { name: 'Note title' })
    expect(document.querySelector('.magic-note-panel__footer p')).toBeNull()
    expect(screen.getByRole('button', { name: 'Create note' })).toBeDisabled()
    fireEvent.change(title, { target: { value: 'x'.repeat(101) } })
    expect(title).not.toHaveAttribute('aria-invalid', 'true')
    expect(document.querySelector('.magic-note-panel__footer p')).toBeNull()
    expect(screen.getByRole('button', { name: 'Create note' })).toBeEnabled()
  })

  it('preserves text when the target disappears and requires a new selection', async () => {
    render(<Harness />)
    fireEvent.click(screen.getByText('Capture'))
    fireEvent.click(await screen.findByRole('button', { name: /Release decisions/ }))
    await waitFor(() => expect(get).toHaveBeenCalled())
    get.mockRejectedValue({ ok: false, code: 'magic-note-not-found' })
    search.mockResolvedValue([])
    act(() => onChanged())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add to note' })).toBeDisabled())
    expect(screen.getByLabelText('Text to add')).toHaveValue('Captured text')
    expect(createEntry).not.toHaveBeenCalled()
  })

  it('searches entry text, cancels stale requests, and does not replace the draft', async () => {
    let finishOld!: (notes: MagicNoteDetail[]) => void
    search.mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve }))
    render(<Harness />)
    await waitFor(() => expect(search).toHaveBeenCalled())
    fireEvent.change(screen.getByLabelText('Search notes'), { target: { value: 'deep entry text' } })
    await waitFor(() => expect(search).toHaveBeenLastCalledWith({ query: 'deep entry text', limit: 100 }))
    await screen.findByRole('button', { name: /Release decisions/ })
    await act(async () => finishOld([{ ...note, title: 'Stale result' }]))
    expect(screen.queryByText('Stale result')).not.toBeInTheDocument()
  })

  it('retains large previews and validates without truncating or splitting entries', () => {
    const text = 'a'.repeat(199_999) + '😀' + 'b'.repeat(200_000)
    const content = capturedNoteContent(text)
    expect(magicNoteRichContentSchema.safeParse(content).success).toBe(true)
    expect(content.ops.map(op => op.insert).join('')).toBe(text + '\n')
    expect(magicNoteRichContentSchema.safeParse(capturedNoteContent('中'.repeat(180_000))).success).toBe(true)
  })
})

it('distinguishes deleted source from transient failure and preserves source labels', async () => {
  const open = vi.fn().mockRejectedValueOnce(new Error('Read failed')).mockResolvedValue('missing')
  render(<SourceBar source={source} onOpen={open} />)
  fireEvent.click(screen.getByRole('button', { name: 'View source message' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Read failed')
  expect(screen.getByRole('button', { name: 'Return to conversation' })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByRole('button', { name: 'The original conversation no longer exists' })).toBeDisabled()
  expect(screen.getByText('From conversation: Discussion A')).toBeVisible()
  expect(open).toHaveBeenLastCalledWith(source, 'message-a')
})
