import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { MagicNoteContent } from '../../shared/magic-notes-contracts'
import { canvasHasContent } from './magic-canvas/model'
import { activateModalFocus, trapTabFocus } from './dialog-focus'
import { MagicNoteDraftStatus } from './MagicNoteDraftStatus'

/**
 * Editing chrome shared by the full notes workspace and the side panel, so both
 * surfaces keep the same markup, classes and confirmations. Each surface keeps
 * its own state; only what the user sees and operates lives here.
 */

export function hasNoteContent(content?: MagicNoteContent): boolean {
  if (content?.version === 2) return canvasHasContent(content)
  return Boolean(content?.ops.some(operation => operation.attributes?.table !== undefined
    || (typeof operation.insert === 'string' ? operation.insert.trim().length > 0 : true)))
}

export function noteContentEqual(left?: MagicNoteContent, right?: MagicNoteContent): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

/** Draft status, optional extra actions, then Cancel and Save, in that order on both surfaces. */
export function MagicNoteEditActions({ className, saveLabel, disabled, saveDisabled, showStatus = true, onCancel, onSave, children }: {
  className: string
  saveLabel: string
  disabled?: boolean
  saveDisabled?: boolean
  /** Hide "draft saved" while there is nothing to keep, e.g. an empty composer. */
  showStatus?: boolean
  onCancel: () => void
  onSave: () => void
  children?: ReactNode
}): React.JSX.Element {
  const { t } = useTranslation('magicNotes')
  return <div className={className}>
    {showStatus && <MagicNoteDraftStatus />}
    {children}
    <button type="button" className="secondary-button" disabled={disabled} onClick={onCancel}>{t('actions.cancel')}</button>
    <button type="button" className="primary-button" disabled={disabled || saveDisabled} onClick={onSave}>{saveLabel}</button>
  </div>
}

/** Modal "discard draft?" confirmation with focus trapping; Escape keeps editing. */
export function MagicNoteDiscardDialog({ description, onContinue, onDiscard, continueRef, discardRef }: {
  description: string
  onContinue: () => void
  onDiscard: () => void
  continueRef?: RefObject<HTMLButtonElement | null>
  discardRef?: RefObject<HTMLButtonElement | null>
}): React.JSX.Element {
  const { t } = useTranslation('magicNotes')
  const titleId = useId()
  const descriptionId = useId()
  const dialog = useRef<HTMLDivElement>(null)
  const ownContinue = useRef<HTMLButtonElement>(null)
  const continueButton = continueRef ?? ownContinue
  useEffect(() => activateModalFocus(() => continueButton.current), [continueButton])
  return <div
    aria-describedby={descriptionId}
    aria-labelledby={titleId}
    aria-modal="true"
    className="magic-note-draft-confirmation"
    onKeyDown={(event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onContinue()
        return
      }
      trapTabFocus(event, dialog.current)
    }}
    ref={dialog}
    role="alertdialog"
    tabIndex={-1}
  >
    <strong id={titleId}>{t('confirmations.discardDraftTitle')}</strong>
    <span id={descriptionId}>{description}</span>
    <div>
      <button className="secondary-button" onClick={onContinue} ref={continueButton} type="button">{t('actions.continueEditing')}</button>
      <button className="danger-solid" onClick={onDiscard} ref={discardRef} type="button">{t('actions.discardAndSwitch')}</button>
    </div>
  </div>
}

/** Record header action: icon plus label; the label hides in narrow records (see .magic-note-entry container query). */
export function MagicNoteEntryActionButton({ icon, label, danger, ...props }: {
  icon: ReactNode
  label: string
  danger?: boolean
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'type' | 'children'>): React.JSX.Element {
  return <button {...props} type="button" aria-label={label} title={label}
    className={`magic-note-entry__action-button${danger ? ' magic-note-entry__delete-button' : ''}`}>
    {icon}<span>{label}</span>
  </button>
}

/** Inline "delete this entry?" confirmation shown under the entry header. */
export function MagicNoteDeleteConfirmation({ disabled, onCancel, onConfirm }: {
  disabled?: boolean
  onCancel: () => void
  onConfirm: () => void
}): React.JSX.Element {
  const { t } = useTranslation('magicNotes')
  return <div className="magic-note-entry__delete" role="group" aria-label={t('actions.deleteEntry')}>
    <span>{t('confirmations.deleteEntry')}</span>
    <button className="secondary-button" type="button" onClick={onCancel}>{t('actions.cancel')}</button>
    <button className="danger-solid" type="button" disabled={disabled} onClick={onConfirm}>{t('actions.deleteEntry')}</button>
  </div>
}
