import { isNotFoundError, MAGIC_NOTE_NOT_FOUND_CODE } from '../../shared/error-codes'
import { ArrowLeft, ExternalLink, Pin, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type MagicNoteCommentFormat, type MagicNoteDetail, type MagicNoteRichContent, type MagicNoteSummary } from '../../shared/magic-notes-contracts'
import type { MagicNoteCommentMode } from '../../shared/application-settings-contracts'
import { type OpenMagicNoteSource } from './MagicNoteSource'
import type { useMagicNoteDraft } from './use-magic-note-draft'
import type { AppNotificationInput } from './notifications'
import { SegmentedControl } from './WorkspacePrimitives'
import { InlineHelp } from './InlineHelp'
import './magic-notes-panel.css'
import { MagicNotePanelEntry } from './MagicNotePanelEntry'
import { MagicNotePanelComposer } from './MagicNotePanelComposer'
import { MagicNoteDraftStatus } from './MagicNoteDraftStatus'

export function capturedNoteContent(text: string): MagicNoteRichContent {
  const value = text.endsWith('\n') ? text : `${text}\n`
  return { version: 1, ops: [{ insert: value }] }
}

export type MagicNotesPanelProps = {
  state: ReturnType<typeof useMagicNoteDraft>
  active: boolean
  commentMode?: MagicNoteCommentMode
  commentFormat?: MagicNoteCommentFormat
  onNotify: (notification: AppNotificationInput) => void
  onOpenWorkspace: (noteId: string, entryId?: string) => void
  onOpenSource: OpenMagicNoteSource
  onCancelCapture: () => void
  onQuote?: (text: string) => void
}

export function MagicNotesPanel({ state, active, commentMode, commentFormat = 'combined', onNotify, onOpenWorkspace, onOpenSource, onCancelCapture, onQuote }: MagicNotesPanelProps): React.JSX.Element {
  const { t, i18n } = useTranslation('magicNotes')
  const { draft, setDraft, saving, setSaving, selectedNoteId, setSelectedNoteId, guard } = state
  const [query, setQuery] = useState('')
  const [notes, setNotes] = useState<MagicNoteSummary[]>([])
  const [detail, setDetail] = useState<MagicNoteDetail>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [previousSource, setPreviousSource] = useState(draft?.source)
  if (previousSource !== draft?.source) {
    setPreviousSource(draft?.source)
    setSaveError('')
  }
  const [refresh, setRefresh] = useState(0)
  const [highlight, setHighlight] = useState<string>()
  const [entryPage, setEntryPage] = useState(0)
  const [renaming, setRenaming] = useState(false)
  const [previousNoteId, setPreviousNoteId] = useState(selectedNoteId)
  if (previousNoteId !== selectedNoteId) { setPreviousNoteId(selectedNoteId); setEntryPage(0); setRenaming(false) }
  const submitting = useRef(false)
  const preview = useRef<HTMLTextAreaElement>(null)
  const title = useRef<HTMLInputElement>(null)
  const currentDetail = detail?.id === selectedNoteId ? detail : undefined
  // Same as the full workspace: the pinned record comes first.
  const orderedEntries = useMemo(() => {
    const entries = [...currentDetail?.entries ?? []]
    const pinnedIndex = entries.findIndex(entry => entry.id === currentDetail?.pinnedEntryId)
    if (pinnedIndex > 0) entries.unshift(...entries.splice(pinnedIndex, 1))
    return entries
  }, [currentDetail])
  const captureDraft = Boolean(draft?.source || draft?.newNote)
  const content = useMemo(() => draft ? capturedNoteContent(draft.text) : undefined, [draft])
  const valid = Boolean(draft && (draft.newNote ? draft.title.trim().length > 0 : draft.targetId) && (draft.text.trim() || (draft.newNote && !draft.source)))

  useEffect(() => window.goodbuddy.magicNotes.onChanged(() => setRefresh(value => value + 1)), [])
  useEffect(() => {
    if (!active) return
    let current = true
    const timer = setTimeout(() => {
      setLoading(true)
      setError('')
      void Promise.all([
        window.goodbuddy.magicNotes.search({ query, limit: 100 }),
        selectedNoteId ? window.goodbuddy.magicNotes.get(selectedNoteId).catch(reason => {
          if (isNotFoundError(reason, MAGIC_NOTE_NOT_FOUND_CODE)) {
            if (current) {
              setSelectedNoteId(''); setDetail(undefined); setSaveError(t('capture.deletedTarget'))
              setDraft(value => value?.targetId === selectedNoteId ? { ...value, targetId: '' } : value)
            }
            return undefined
          }
          throw reason
        }) : undefined
      ]).then(([items, note]) => { if (current) { setNotes(items); setDetail(note) } })
        .catch(reason => { if (current) setError(reason instanceof Error ? reason.message : t('errors.operationFailed')) })
        .finally(() => { if (current) setLoading(false) })
    }, query ? 180 : 0)
    return () => { current = false; clearTimeout(timer) }
  // Drafts are independent of external refreshes and search responses.
  }, [active, query, selectedNoteId, refresh, setSelectedNoteId, setDraft, t])

  const captureSource = draft?.source
  const newNote = draft?.newNote
  useEffect(() => { if (active && captureSource) preview.current?.focus() }, [active, captureSource])
  useEffect(() => { if (active && newNote) title.current?.focus() }, [active, newNote])
  useEffect(() => {
    if (!highlight || !active) return
    const article = document.getElementById(`compact-note-entry-${highlight}`)
    article?.scrollIntoView?.({ block: 'nearest' })
    article?.focus({ preventScroll: true })
    const timer = setTimeout(() => setHighlight(undefined), 2400)
    return () => clearTimeout(timer)
  }, [highlight, active])

  const startNew = (): void => {
    if (draft?.source || draft?.newNote) { setDraft({ ...draft, newNote: true }); return }
    setDraft({ text: '', initialText: '', title: '', initialTitle: '', targetId: '', newNote: true })
  }
  const select = async (noteId: string): Promise<void> => {
    if (draft?.source || draft?.newNote) { setDraft({ ...draft, targetId: noteId, newNote: false }); setSelectedNoteId(noteId); setSaveError(''); return }
    state.restoreDraft(noteId)
  }
  const cancel = async (): Promise<void> => {
    if (!await guard(true)) return
    setDraft(undefined)
    setSaveError('')
    if (draft?.source) onCancelCapture()
    else requestAnimationFrame(() => (document.getElementById('compact-note-append') ?? document.getElementById('compact-note-search'))?.focus())
  }
  const save = async (): Promise<void> => {
    if (!draft || !content || !valid || submitting.current) return
    submitting.current = true
    setSaving(true)
    setSaveError('')
    try {
      const saved = draft.newNote
        ? await window.goodbuddy.magicNotes.create({ title: draft.title.trim(), ...(draft.text.trim() ? { content } : {}), source: draft.source })
        : await window.goodbuddy.magicNotes.createEntry({ noteId: draft.targetId, content, source: draft.source })
      setSelectedNoteId(saved.id)
      setDetail(saved)
      setDraft(undefined)
      state.restoreDraft(saved.id)
      setHighlight(saved.createdEntryId)
      if (saved.createdEntryId) setEntryPage(Math.floor(Math.max(0, saved.entries.findIndex(entry => entry.id === saved.createdEntryId)) / 20))
      setRefresh(value => value + 1)
      onNotify({ tone: 'success', message: t(saved.createdEntryId ? 'notifications.entrySaved' : 'notifications.noteCreated') })
      if (commentMode === 'after-save-auto' && saved.createdEntryId) {
        void window.goodbuddy.magicNotes.analyze(saved.createdEntryId, { requestId: crypto.randomUUID(), direction: 'general', format: commentFormat })
          .catch(reason => onNotify({ tone: 'error', message: t('canvas.savedAnalysisFailed', { error: reason instanceof Error ? reason.message : t('errors.operationFailed') }) }))
      }
    } catch (reason) {
      setSaveError(isNotFoundError(reason, MAGIC_NOTE_NOT_FOUND_CODE) ? t('capture.deletedTarget') : reason instanceof Error ? reason.message : t('errors.operationFailed'))
    } finally { submitting.current = false; setSaving(false) }
  }
  const updateNote = async (patch: { title?: string; pinned?: boolean; pinnedEntryId?: string | null }): Promise<void> => {
    if (!currentDetail) return
    try {
      const updated = await window.goodbuddy.magicNotes.update({ noteId: currentDetail.id, expectedRevision: currentDetail.revision, ...patch })
      setDetail(updated)
      setRefresh(value => value + 1)
    } catch (reason) {
      onNotify({ tone: 'error', message: reason instanceof Error ? reason.message : t('errors.operationFailed') })
      setRefresh(value => value + 1)
    }
  }
  const openWorkspace = async (entryId?: string): Promise<void> => {
    if (!currentDetail) return
    onOpenWorkspace(currentDetail.id, entryId)
  }
  const backToList = async (): Promise<void> => {
    setSelectedNoteId('')
    requestAnimationFrame(() => document.getElementById('compact-note-search')?.focus())
  }
  const list = (
    <>
      <label htmlFor="compact-note-search">{t('capture.search')}</label>
      <input id="compact-note-search" type="search" value={query} maxLength={1000}
        onChange={event => setQuery(event.target.value)} disabled={saving} />
      {loading ? <p role="status">{t('status.loadingNotes')}</p> : notes.length === 0 ? (
        !error && <p>{t(query ? 'capture.noResults' : 'capture.empty')}</p>
      ) : (
        <div className="magic-note-panel__list">
          {notes.map(note => (
            <button type="button" className="magic-note-panel__note" key={note.id}
              aria-pressed={draft?.targetId === note.id && !draft.newNote}
              disabled={saving} onClick={() => void select(note.id)}>
              <strong>{note.pinned && <Pin size={13} aria-label={t('status.pinned')} />}{note.title}</strong>
              <span>{note.preview}</span>
              <time dateTime={note.updatedAt}>{new Date(note.updatedAt).toLocaleString(i18n.language)}</time>
            </button>
          ))}
        </div>
      )}
    </>
  )
  return (
    <section className="magic-note-panel" aria-label={t('capture.quick')} aria-busy={saving}
      onKeyDown={event => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        if (draft?.source || draft?.newNote) void cancel()
        else if (currentDetail) void backToList()
      }}>
      <header className="magic-note-panel__header">
        {!captureDraft && currentDetail && (
          <button className="icon-button" type="button" title={t('capture.back')}
            aria-label={t('capture.back')} disabled={saving} onClick={() => void backToList()}>
            <ArrowLeft size={16} />
          </button>
        )}
        {!captureDraft && currentDetail
          ? renaming
            ? <input className="magic-note-panel__title" aria-label={t('capture.title')} autoFocus
              defaultValue={currentDetail.title} disabled={saving} maxLength={1000}
              onBlur={event => {
                const value = event.target.value.trim()
                setRenaming(false)
                if (value && value !== currentDetail.title) void updateNote({ title: value })
              }}
              onKeyDown={event => {
                if (event.key === 'Enter') event.currentTarget.blur()
                else if (event.key === 'Escape') { event.currentTarget.value = currentDetail.title; event.stopPropagation(); event.currentTarget.blur() }
              }} />
            : <button className="magic-note-panel__title-button" type="button" title={t('panel.renameNote')}
              aria-label={t('panel.renameNote')} disabled={saving} onClick={() => setRenaming(true)}>{currentDetail.title}</button>
          : <strong>{draft?.source ? t('capture.add') : currentDetail?.title ?? t('page.title')}</strong>}
        {!captureDraft && currentDetail && (
          <div className="magic-note-panel__actions">
            <button className="icon-button" type="button" title={t(currentDetail.pinned ? 'actions.unpinNote' : 'actions.pinNote')}
              aria-label={t(currentDetail.pinned ? 'actions.unpinNote' : 'actions.pinNote')} aria-pressed={currentDetail.pinned} disabled={saving}
              onClick={() => void updateNote({ pinned: !currentDetail.pinned })}>
              <Pin size={16} />
            </button>
            <button className="icon-button" type="button" title={t('capture.openWorkspace')}
              aria-label={t('capture.openWorkspace')} disabled={saving} onClick={() => void openWorkspace()}>
              <ExternalLink size={16} />
            </button>
          </div>
        )}
      </header>
      {error && <p role="alert">{error} <button className="secondary-button" type="button"
        onClick={() => setRefresh(value => value + 1)}>{t('actions.retry')}</button></p>}
      <div className="magic-note-panel__scroll">
        {draft && (draft.source || draft.newNote) ? (
          <>
            {draft.source && <div className="magic-note-source">
              <div className="magic-note-panel__source-heading">
                <span>{draft.source.projectName && `${draft.source.projectName} / `}{draft.source.conversationTitle}</span>
                <InlineHelp label={t('capture.scopeHelp')}>
                  {t(draft.source.kind === 'message' ? 'capture.messageScope' : 'capture.conversationScope')}
                </InlineHelp>
              </div>
              {draft.incomplete && <p>{t('capture.incomplete')}</p>}
            </div>}
            <textarea ref={preview} id="compact-note-text" aria-label={t('capture.content')} value={draft.text} disabled={saving}
              onChange={event => setDraft({ ...draft, text: event.target.value })} />
            <h3>{t('capture.target')}</h3>
            <SegmentedControl ariaLabel={t('capture.target')} disabled={saving}
              value={draft.newNote ? 'new' : 'existing'}
              options={[{ value: 'existing', label: t('capture.choose') }, { value: 'new', label: t('actions.newNote') }]}
              onChange={value => setDraft({ ...draft, newNote: value === 'new' })} />
            {draft.newNote ? (
              <>
                <label htmlFor="compact-note-title">{t('capture.title')}</label>
                <input ref={title} id="compact-note-title" value={draft.title} disabled={saving}
                  onChange={event => setDraft({ ...draft, title: event.target.value })} />
              </>
            ) : (
              <>
                {draft.targetId && <p>{notes.find(note => note.id === draft.targetId)?.title ??
                  (currentDetail?.id === draft.targetId ? currentDetail.title : t('capture.choose'))}</p>}
                {list}
              </>
            )}
          </>
        ) : currentDetail ? (
          <>
            {currentDetail.entries.length === 0 && <p>{t('notes.emptyEntries')}</p>}
            {orderedEntries.slice(entryPage * 20, (entryPage + 1) * 20).map(entry => (
              <MagicNotePanelEntry key={entry.id} entry={entry} noteTitle={currentDetail.title} onQuote={onQuote}
                pinned={currentDetail.pinnedEntryId === entry.id} highlighted={highlight === entry.id}
                onTogglePin={() => void updateNote({ pinnedEntryId: currentDetail.pinnedEntryId === entry.id ? null : entry.id })}
                onOpenSource={onOpenSource}
                onOpenWorkspace={entryId => void openWorkspace(entryId)}
                onError={message => onNotify({ tone: 'error', message })}
                onSaved={note => setDetail(current => current?.id === note.id ? note : current)} />
            ))}
            {currentDetail.entries.length > 20 && <nav className="magic-note-panel__actions" aria-label={t('records.title')}>
              <button type="button" className="secondary-button" disabled={entryPage === 0} onClick={() => setEntryPage(page => page - 1)}>{t('panel.previous')}</button>
              <span>{entryPage + 1} / {Math.ceil(currentDetail.entries.length / 20)}</span>
              <button type="button" className="secondary-button" disabled={(entryPage + 1) * 20 >= currentDetail.entries.length} onClick={() => setEntryPage(page => page + 1)}>{t('panel.next')}</button>
            </nav>}
          </>
        ) : (
          <>{list}<button className="secondary-button" type="button" onClick={startNew}>
            <Plus size={14} />{t('actions.newNote')}
          </button></>
        )}
      </div>
      {(captureDraft || currentDetail) && (
        <footer className="magic-note-panel__footer">
          {captureDraft ? <div className="magic-note-panel__submit">
            {state.persisted && <MagicNoteDraftStatus />}
            {saveError && <p role="alert" id="compact-note-save-error">{saveError}</p>}
            <div className="magic-note-panel__actions">
              <button className="secondary-button" type="button" disabled={saving}
                onClick={() => void cancel()}>{t('actions.cancel')}</button>
              <button className="primary-button" type="button" disabled={saving || !valid} onClick={() => void save()}>
                {t(saving ? 'capture.saving' : draft?.newNote && !draft.text.trim() && !draft.source ? 'actions.createNote' : 'capture.add')}
              </button>
            </div>
          </div> : currentDetail && <MagicNotePanelComposer key={currentDetail.id} noteId={currentDetail.id}
            onError={message => onNotify({ tone: 'error', message })}
            onSaved={saved => {
              setDetail(saved)
              setHighlight(saved.createdEntryId)
              if (saved.createdEntryId) setEntryPage(Math.floor(Math.max(0, saved.entries.findIndex(entry => entry.id === saved.createdEntryId)) / 20))
              setRefresh(value => value + 1)
              onNotify({ tone: 'success', message: t('notifications.entrySaved') })
            }} />}
        </footer>
      )}
    </section>
  )
}
