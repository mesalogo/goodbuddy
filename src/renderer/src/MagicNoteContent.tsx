import { useLayoutEffect, useRef } from 'react'
import Quill from 'quill'
import { useTranslation } from 'react-i18next'
import type { MagicNoteContent as NoteContent, MagicNoteRichContent } from '../../shared/magic-notes-contracts'
import { MagicCanvasContent, type MagicCanvasContentHandle } from './MagicCanvasContent'
import './magic-note-embeds'

export function MagicNoteContent({
  content, onError, canvasRef, onToggleChecklist
}: {
  content: NoteContent
  onError?: (message: string) => void
  canvasRef?: React.Ref<MagicCanvasContentHandle>
  /** Called with the zero-based checklist index when a read-mode checkbox is clicked. */
  onToggleChecklist?: (sourceIndex: number) => void
}): React.JSX.Element {
  return content.version === 2
    ? <MagicCanvasContent ref={canvasRef} content={content} onError={onError} />
    : <RichNoteContent content={content} onToggleChecklist={onToggleChecklist} />
}

const CHECKLIST_ITEM_SELECTOR = 'li[data-list="checked"], li[data-list="unchecked"]'

function RichNoteContent({
  content, onToggleChecklist
}: {
  content: MagicNoteRichContent
  onToggleChecklist?: (sourceIndex: number) => void
}): React.JSX.Element {
  const { t } = useTranslation('magicNotes')
  const containerRef = useRef<HTMLDivElement>(null)
  const quillRef = useRef<Quill | null>(null)

  // Same counting rule as magicNoteChecklistItems: every checklist line, including empty ones.
  const handleClick = (event: React.MouseEvent<HTMLDivElement>): void => {
    if (!onToggleChecklist || !(event.target instanceof Element)) {
      return
    }
    const marker = event.target.closest('.ql-ui')
    const item = marker?.closest(CHECKLIST_ITEM_SELECTOR)
    const container = containerRef.current
    if (!item || !container?.contains(item)) {
      return
    }
    const sourceIndex = Array.from(container.querySelectorAll(CHECKLIST_ITEM_SELECTOR)).indexOf(item)
    if (sourceIndex >= 0) {
      event.preventDefault()
      onToggleChecklist(sourceIndex)
    }
  }

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }
    const quill = new Quill(container, {
      readOnly: true,
      theme: 'snow',
      modules: { toolbar: false }
    })
    quill.disable()
    quillRef.current = quill
    return () => {
      quillRef.current = null
      container.replaceChildren()
    }
  }, [])

  // Apply the selected record before paint, including when React reuses this reader.
  useLayoutEffect(() => {
    quillRef.current?.setContents(content.ops, 'silent')
  }, [content])

  return (
    <div
      ref={containerRef}
      aria-label={t('editor.contentLabel')}
      className={onToggleChecklist ? 'magic-note-content magic-note-content--checkable' : 'magic-note-content'}
      onClick={handleClick}
    />
  )
}
