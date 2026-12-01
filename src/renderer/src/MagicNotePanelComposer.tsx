import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MagicNoteDetail, MagicNoteRichContent } from '../../shared/magic-notes-contracts'
import { magicNoteDraftStore } from './magic-note-draft-store'
import { MagicNoteDiscardDialog, MagicNoteEditActions, hasNoteContent as hasRichContent } from './MagicNoteEditorChrome'

const Editor = lazy(async () => ({ default: (await import('./MagicNoteEditor')).MagicNoteEditor }))

/**
 * Rich-text composer for appending an entry from the side panel. It keeps the
 * unsaved content as a local draft per note, so leaving and returning resumes it.
 * AI comments are intentionally not offered here; the full workspace has them.
 */
export function MagicNotePanelComposer({ noteId, onSaved, onError }: {
  noteId: string
  onSaved: (note: MagicNoteDetail & { createdEntryId?: string }) => void
  onError: (message: string) => void
}): React.JSX.Element {
  const { t } = useTranslation('magicNotes')
  const key = `panel-${noteId}`
  const [initial, setInitial] = useState<MagicNoteRichContent>()
  const [loaded, setLoaded] = useState(false)
  const [version, setVersion] = useState(0)
  const [hasDraft, setHasDraft] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const start = useRef<HTMLButtonElement>(null)
  const content = useRef<MagicNoteRichContent | undefined>(undefined)
  const submitting = useRef(false)

  useEffect(() => {
    let active = true
    void magicNoteDraftStore.load(key).then(draft => {
      if (!active) return
      // Older builds kept a plain-text quick draft under `capture`.
      const restored = draft?.content?.version === 1 ? draft.content
        : draft?.capture?.text && !draft.capture.source && !draft.capture.newNote
          ? { version: 1 as const, ops: [{ insert: draft.capture.text.endsWith('\n') ? draft.capture.text : `${draft.capture.text}\n` }] }
          : undefined
      content.current = restored
      setInitial(restored)
      setHasDraft(hasRichContent(restored))
      // A saved draft reopens the editor so unfinished writing is never hidden.
      if (hasRichContent(restored)) setOpen(true)
      setVersion(value => value + 1)
      setLoaded(true)
    }).catch(reason => { if (active) { setError(reason instanceof Error ? reason.message : String(reason)); setLoaded(true) } })
    return () => { active = false }
  }, [key])

  const save = async (): Promise<void> => {
    const value = content.current
    if (!value || !hasRichContent(value) || submitting.current) return
    submitting.current = true
    setSaving(true)
    setError('')
    try {
      const saved = await window.goodbuddy.magicNotes.createEntry({ noteId, content: value })
      content.current = undefined
      magicNoteDraftStore.set(key, { ...magicNoteDraftStore.get(key), content: undefined, capture: undefined })
      setInitial(undefined)
      setHasDraft(false)
      setOpen(false)
      setVersion(current => current + 1)
      onSaved(saved)
      void magicNoteDraftStore.flush(key).catch(() => undefined)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('errors.operationFailed'))
    } finally { submitting.current = false; setSaving(false) }
  }

  const expand = (): void => {
    setOpen(true)
    // The editor loads lazily, so retry for a short while until it exists.
    let frames = 0
    const focus = (): void => {
      const editor = root.current?.querySelector<HTMLElement>('.ql-editor')
      if (editor) editor.focus()
      else if (frames++ < 60) requestAnimationFrame(focus)
    }
    requestAnimationFrame(focus)
  }
  const discard = (): void => {
    content.current = undefined
    magicNoteDraftStore.set(key, { ...magicNoteDraftStore.get(key), content: undefined, capture: undefined })
    setInitial(undefined)
    setHasDraft(false)
    setDiscarding(false)
    setOpen(false)
    setVersion(current => current + 1)
  }
  const cancel = (): void => { if (hasDraft) setDiscarding(true); else setOpen(false) }

  if (!open) return <div className="magic-note-composer magic-note-panel__composer">
    <button type="button" className="magic-note-composer__start" ref={start} onClick={expand}>{t('notes.newEntryTitle')}</button>
  </div>
  // Same card, editor and footer classes as the full workspace composer, so both look identical.
  return <div className="magic-note-composer magic-note-panel__composer" inert={saving} ref={root}
    onKeyDown={event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void save() }
      else if (event.key === 'Escape' && !hasDraft) {
        event.stopPropagation()
        setOpen(false)
        requestAnimationFrame(() => start.current?.focus())
      }
    }}>
    {loaded && <Suspense fallback={<span>{t('status.loading')}</span>}>
      <Editor key={`${noteId}-${version}`} initialContent={initial} ariaLabel={t('notes.newEntryLabel')} onError={onError}
        onChange={value => {
          content.current = value
          const filled = hasRichContent(value)
          setHasDraft(filled)
          magicNoteDraftStore.set(key, { ...magicNoteDraftStore.get(key), capture: undefined, content: filled ? value : undefined })
        }} />
    </Suspense>}
    {error && <p className="magic-notes-field-error" role="alert" id="compact-note-save-error">{error}</p>}
    <footer>
      <MagicNoteEditActions className="magic-note-panel__actions" showStatus={hasDraft} disabled={saving} saveDisabled={!hasDraft}
        saveLabel={t(saving ? 'capture.saving' : 'actions.saveEntry')} onCancel={cancel} onSave={() => void save()} />
    </footer>
    {discarding && <MagicNoteDiscardDialog description={t('confirmations.discardDraftDescription')}
      onContinue={() => setDiscarding(false)} onDiscard={discard} />}
  </div>
}