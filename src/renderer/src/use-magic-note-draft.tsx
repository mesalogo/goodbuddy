import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import type { MagicNoteSource } from '../../shared/magic-notes-contracts'
import { activateModalFocus, trapTabFocus } from './dialog-focus'
import { useWindowDocument } from './window-document'
import { useWorkspaceUnsavedChanges } from './workspace-unsaved-changes'
import { magicNoteDraftStore } from './magic-note-draft-store'

export type MagicNoteDraft = {
  text: string
  title: string
  targetId: string
  newNote: boolean
  source?: MagicNoteSource
  incomplete?: boolean
  initialText: string
  initialTitle: string
}

/** Without `persisted` the draft lives as long as the component, as in a dialog of its own. */
export function useMagicNoteDraft({ persisted = true }: { persisted?: boolean } = {}) {
  const [draft, updateDraft] = useState<MagicNoteDraft>()
  const [saving, setSaving] = useState(false)
  useWorkspaceUnsavedChanges(saving)
  const [selectedNoteId, setSelectedNoteId] = useState('')
  const [confirmation, setConfirmation] = useState<{ resolve: (discard: boolean) => void }>()
  const pendingGuard = useRef<Promise<boolean> | undefined>(undefined)
  const current = useRef({ draft, saving })
  const changed = useRef(false)
  const setDraft = useCallback((update: SetStateAction<MagicNoteDraft | undefined>) => {
    changed.current = true
    const next = typeof update === 'function' ? update(current.current.draft) : update
    const previous = current.current.draft
    current.current = { ...current.current, draft: next }
    updateDraft(next)
    if (!persisted) return
    magicNoteDraftStore.set('panel-session', { noteId: next?.targetId || selectedNoteId, capture: next })
    const targetId = next && !next.source && !next.newNote ? next.targetId
      : !next && previous && !previous.source && !previous.newNote ? previous.targetId : undefined
    if (targetId) magicNoteDraftStore.set(`panel-${targetId}`, {
      ...magicNoteDraftStore.get(`panel-${targetId}`), capture: next
    })
  }, [persisted, selectedNoteId])
  const restoreDraft = useCallback((noteId: string, value?: MagicNoteDraft): void => {
    changed.current = true
    current.current = { ...current.current, draft: value }
    updateDraft(value)
    setSelectedNoteId(noteId)
    if (persisted) magicNoteDraftStore.set('panel-session', { noteId, capture: value })
  }, [persisted])
  useEffect(() => {
    if (!persisted) return undefined
    let mounted = true
    const flush = () => { void magicNoteDraftStore.flushAll().catch(() => undefined) }
    window.addEventListener('beforeunload', flush)
    void magicNoteDraftStore.load('panel-session').then(value => {
      if (!mounted || changed.current) return
      // Quick appends now live in the panel composer; only capture drafts belong here.
      const capture = value?.capture && (value.capture.source || value.capture.newNote) ? value.capture : undefined
      updateDraft(capture)
      current.current = { ...current.current, draft: capture }
      setSelectedNoteId(value?.noteId ?? '')
    }).catch(() => undefined)
    return () => { mounted = false; window.removeEventListener('beforeunload', flush); flush() }
  }, [persisted])
  useLayoutEffect(() => { current.current = { draft, saving } }, [draft, saving])
  const guard = useCallback(async (onlyModified = false): Promise<boolean> => {
    const { draft: value, saving: busy } = current.current
    if (busy) return false
    if (!value || (onlyModified && value.text === value.initialText && value.title === value.initialTitle)) return true
    if (!value.source && !value.text && !value.title) return true
    if (!pendingGuard.current) pendingGuard.current = new Promise<boolean>(resolve => setConfirmation({ resolve }))
    return pendingGuard.current
  }, [])
  // The result keeps its identity while nothing in it changes, so views that
  // receive it (the notes panel) can skip re-rendering with their parent.
  return useMemo(() => {
    const finishGuard = (discard: boolean): void => {
      if (discard) setDraft(undefined)
      confirmation?.resolve(discard)
      setConfirmation(undefined)
      pendingGuard.current = undefined
    }
    return { persisted, draft, setDraft, restoreDraft, saving, setSaving, selectedNoteId, setSelectedNoteId, guard,
      confirmation: confirmation ? <MagicNoteDraftConfirmation onResolve={finishGuard} /> : null }
  }, [confirmation, draft, guard, persisted, saving, selectedNoteId, setDraft, restoreDraft])
}

function MagicNoteDraftConfirmation({ onResolve }: { onResolve: (discard: boolean) => void }): React.JSX.Element {
  const { t } = useTranslation('magicNotes')
  const { body } = useWindowDocument()
  const dialog = useRef<HTMLElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => activateModalFocus(() => cancel.current), [])
  return createPortal(<div className="custom-task-dialog" onMouseDown={event => { if (event.target === event.currentTarget) onResolve(false) }}>
    <section className="custom-task-dialog__surface" role="dialog" aria-modal="true" aria-labelledby="note-draft-title" aria-describedby="note-draft-description" ref={dialog} onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onResolve(false) }
      else trapTabFocus(event, dialog.current)
    }}>
      <header className="custom-task-dialog__header"><h2 id="note-draft-title">{t('confirmations.discardDraftTitle')}</h2><button type="button" className="icon-button" aria-label={t('actions.cancel')} onClick={() => onResolve(false)}><X size={16} /></button></header>
      <div className="custom-task-dialog__content" id="note-draft-description">{t('confirmations.discardDraftDescription')}</div>
      <footer className="custom-task-dialog__actions"><button className="secondary-button" type="button" ref={cancel} onClick={() => onResolve(false)}>{t('actions.continueEditing')}</button><button className="danger-solid" type="button" onClick={() => onResolve(true)}>{t('actions.discardAndSwitch')}</button></footer>
    </section>
  </div>, body)
}
