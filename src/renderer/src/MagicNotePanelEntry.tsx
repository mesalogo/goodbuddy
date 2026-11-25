import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ExternalLink, Pencil, Pin, PinOff, Quote, Trash2 } from 'lucide-react'
import type { MagicNoteDetail, MagicNoteEntry, MagicNoteRichContent } from '../../shared/magic-notes-contracts'
import { magicNoteDraftStore } from './magic-note-draft-store'
import { MagicNoteSource, type OpenMagicNoteSource } from './MagicNoteSource'
import { MagicNoteDeleteConfirmation, MagicNoteDiscardDialog, MagicNoteEditActions, MagicNoteEntryActionButton, noteContentEqual } from './MagicNoteEditorChrome'

const Content = lazy(async () => ({ default: (await import('./MagicNoteContent')).MagicNoteContent }))
const Editor = lazy(async () => ({ default: (await import('./MagicNoteEditor')).MagicNoteEditor }))
const Thumbnail = lazy(async () => ({ default: (await import('./MagicCanvasThumbnail')).MagicCanvasThumbnail }))

/**
 * One record in the side panel. Same card, header and action buttons as the full
 * workspace record; the panel adds quoting and opening in the full workspace and
 * leaves out AI comments. Canvas records are edited in the full workspace.
 */
export function MagicNotePanelEntry({ entry, noteTitle, pinned = false, highlighted = false, onTogglePin, onOpenSource, onSaved, onQuote, onError, onOpenWorkspace }: {
  entry: MagicNoteEntry
  noteTitle: string
  pinned?: boolean
  highlighted?: boolean
  onTogglePin?: () => void
  onOpenSource?: OpenMagicNoteSource
  onSaved: (note: MagicNoteDetail) => void
  onQuote?: (text: string) => void
  onOpenWorkspace?: (entryId: string) => void
  onError: (message: string) => void
}): React.JSX.Element {
  const { t, i18n } = useTranslation('magicNotes')
  const key = `panel-${entry.id}`
  const [expanded, setExpanded] = useState(false)
  const [editing, setEditing] = useState<MagicNoteRichContent>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [discarding, setDiscarding] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const content = useRef<MagicNoteRichContent | undefined>(undefined)
  // Normalized content the editor opened with; a restored draft is always unsaved work.
  const baseline = useRef<MagicNoteRichContent | undefined>(undefined)
  const restored = useRef(false)
  const isDirty = (): boolean => restored.current || !noteContentEqual(content.current, baseline.current)
  const stopEditing = (): void => {
    magicNoteDraftStore.set(key, null)
    restored.current = false
    baseline.current = undefined
    setDiscarding(false)
    setEditing(undefined)
  }
  const cancel = (): void => { if (isDirty()) setDiscarding(true); else stopEditing() }
  const revision = useRef(entry.revision)
  const latest = useRef({ revision: entry.revision, stale: t('drafts.stale') })
  useLayoutEffect(() => { latest.current = { revision: entry.revision, stale: t('drafts.stale') } })
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let active = true
    void magicNoteDraftStore.load(key).then(draft => {
      if (active && draft?.expanded) setExpanded(true)
      if (active && draft?.editing?.content.version === 1) {
        content.current = draft.editing.content
        restored.current = true
        // A newer saved revision must not make the restored edit fail silently on save.
        const stale = draft.editing.revision !== latest.current.revision
        revision.current = stale ? latest.current.revision : draft.editing.revision
        if (stale) setError(latest.current.stale)
        setEditing(draft.editing.content)
      }
    }).catch(reason => { if (active) setError(String(reason)) })
    return () => { active = false }
  }, [key])
  const startEditing = (): void => {
    if (entry.content.version !== 1) { onOpenWorkspace?.(entry.id); return }
    setDeleting(false)
    revision.current = entry.revision
    restored.current = false
    content.current = entry.content
    setEditing(entry.content)
  }
  const save = async () => {
    if (!content.current || saving) return
    setSaving(true)
    setError('')
    try {
      const note = await window.goodbuddy.magicNotes.updateEntry({ entryId: entry.id, expectedRevision: revision.current, content: content.current })
      magicNoteDraftStore.set(key, null)
      restored.current = false
      setEditing(undefined)
      setExpanded(true)
      onSaved(note)
      await magicNoteDraftStore.flush(key)
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { setSaving(false) }
  }
  const remove = async () => {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      const note = await window.goodbuddy.magicNotes.removeEntry(entry.id)
      magicNoteDraftStore.set(key, null)
      setDeleting(false)
      onSaved(note)
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { setSaving(false) }
  }
  const quote = () => {
    const selection = window.getSelection()
    const selected = selection && body.current?.contains(selection.anchorNode) && body.current?.contains(selection.focusNode)
      ? selection.toString().trim() : ''
    onQuote?.(`${t('page.title')} · ${noteTitle}\n${(selected || entry.plainText).split('\n').map(line => `> ${line}`).join('\n')}\n`)
  }
  const busy = saving || Boolean(editing)
  return <article id={`compact-note-entry-${entry.id}`} tabIndex={-1}
    className={`magic-note-entry magic-note-panel__entry${highlighted ? ' magic-note-panel__entry--highlight' : ''}`}>
    {entry.source && <MagicNoteSource source={entry.source} onOpen={onOpenSource} />}
    <header>
      <time dateTime={entry.createdAt}>
        {pinned && <Pin className="magic-note-entry__pin" size={14} role="img" aria-label={t('status.pinned')} />}
        {new Date(entry.createdAt).toLocaleString(i18n.language)}
      </time>
      <div className="magic-note-entry__actions">
        {onTogglePin && <MagicNoteEntryActionButton
          icon={pinned ? <PinOff aria-hidden="true" size={14} /> : <Pin aria-hidden="true" size={14} />}
          label={t(pinned ? 'actions.unpinEntry' : 'actions.pinEntry')} aria-pressed={pinned} disabled={busy} onClick={onTogglePin} />}
        <MagicNoteEntryActionButton icon={<Pencil aria-hidden="true" size={14} />}
          label={t(entry.content.version === 2 ? 'canvas.edit' : 'actions.edit')} disabled={busy} onClick={startEditing} />
        {onQuote && entry.plainText && <MagicNoteEntryActionButton icon={<Quote aria-hidden="true" size={14} />}
          label={t('panel.quote')} disabled={busy} onMouseDown={event => event.preventDefault()} onClick={quote} />}
        {onOpenWorkspace && <MagicNoteEntryActionButton icon={<ExternalLink aria-hidden="true" size={14} />}
          label={t('capture.openWorkspace')} disabled={saving} onClick={() => onOpenWorkspace(entry.id)} />}
        <MagicNoteEntryActionButton danger icon={<Trash2 aria-hidden="true" size={14} />}
          label={t('actions.deleteEntry')} disabled={busy} onClick={() => setDeleting(true)} />
      </div>
    </header>
    {deleting && <MagicNoteDeleteConfirmation disabled={saving} onCancel={() => setDeleting(false)} onConfirm={() => void remove()} />}
    {editing ? <div className="magic-note-entry__editor magic-note-panel__editing" inert={saving} onKeyDown={event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void save() }
      else if (event.key === 'Escape' && !event.defaultPrevented && !(event.target as HTMLElement).closest('[aria-modal="true"]')) {
        event.preventDefault()
        event.stopPropagation()
        cancel()
      }
    }}>
      <Suspense fallback={<span>{t('status.loading')}</span>}>
        <Editor initialContent={editing} ariaLabel={t('notes.editEntryLabel')} onError={onError}
          onReady={value => { if (!restored.current) baseline.current = value; content.current = value }}
          onChange={value => {
            content.current = value
            // Same rule as the full workspace: an untouched record keeps no draft.
            magicNoteDraftStore.set(key, isDirty() ? { editing: { id: entry.id, revision: revision.current, original: entry.content, content: value } } : null)
          }} />
      </Suspense>
      {error && <p className="magic-notes-field-error" role="alert">{error}</p>}
      <MagicNoteEditActions className="magic-note-entry__editor-actions" saveLabel={t('actions.saveChanges')} disabled={saving}
        onCancel={cancel} onSave={() => void save()} />
      {discarding && <MagicNoteDiscardDialog description={t('confirmations.discardDraftDescription')}
        onContinue={() => setDiscarding(false)} onDiscard={stopEditing} />}
    </div> : <div ref={body} className="magic-note-panel__body">
      {entry.content.version === 2 && !expanded && <>
        <Suspense fallback={<span>{t('status.loading')}</span>}><Thumbnail content={entry.content} /></Suspense>
        <span>{t('records.pages', { count: entry.content.pages.length })}</span>
      </>}
      {expanded || (entry.content.version === 1 && entry.plainText.length <= 600)
        ? <Suspense fallback={<span>{t('status.loading')}</span>}><Content content={entry.content} onError={onError} /></Suspense>
        : entry.content.version === 1 && <p className="magic-note-panel__preview">{entry.plainText.slice(0, 600)}…</p>}
      {(entry.plainText.length > 600 || entry.content.version === 2) && <button type="button" className="magic-note-panel__expand" aria-expanded={expanded}
        onClick={() => {
          setExpanded(!expanded)
          magicNoteDraftStore.set(key, { ...magicNoteDraftStore.get(key), expanded: !expanded })
        }}>{t(expanded ? 'panel.collapse' : 'panel.expand')}</button>}
      {error && <p className="magic-notes-field-error" role="alert">{error}</p>}
    </div>}
  </article>
}
