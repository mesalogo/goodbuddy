import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { activateModalFocus, trapTabFocus } from './dialog-focus'
import { MagicNotesPanel, type MagicNotesPanelProps } from './MagicNotesPanel'
import { useWindowDocument } from './window-document'

/** The "add to note" form of the sidebar, for conversation windows, which have no sidebar. */
export function NoteCaptureDialog(props: Pick<MagicNotesPanelProps, 'state' | 'commentMode' | 'commentFormat' | 'onNotify'>): React.JSX.Element {
  const { t } = useTranslation('magicNotes')
  const { body } = useWindowDocument()
  const dialog = useRef<HTMLElement>(null)
  // A layout effect, so it sees the focus before the form takes it.
  useLayoutEffect(() => activateModalFocus(() => dialog.current?.querySelector('textarea') ?? null), [])
  return createPortal(<div className="custom-task-dialog">
    <section ref={dialog} className="custom-task-dialog__surface note-capture-dialog" role="dialog" aria-modal="true"
      aria-label={t('capture.add')} onKeyDown={event => trapTabFocus(event, dialog.current)}>
      {/* While a message is being added the form offers neither the note's workspace nor its source. */}
      <MagicNotesPanel {...props} active onCancelCapture={() => undefined} onOpenWorkspace={() => undefined}
        onOpenSource={async () => 'missing'} />
    </section>
  </div>, body)
}
