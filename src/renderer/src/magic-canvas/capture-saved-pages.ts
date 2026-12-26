import { mountCanvasNote } from './canvas-note.mjs'
import { toCoreContent, type MagicNoteCanvasContent } from './model'
import { readPdfAsset } from './pdf-asset'

/** Capture the committed version independently of the editor's next draft. */
export async function captureSavedPages(content: MagicNoteCanvasContent, pageLimit: number | undefined, includeImages: boolean | undefined, signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError')
  const surface = document.createElement('div')
  surface.className = 'magic-note-thumbnail-renderer magic-canvas-editor'
  surface.setAttribute('aria-hidden', 'true')
  surface.inert = true
  document.body.append(surface)
  let controller: ReturnType<typeof mountCanvasNote> | undefined
  const cancel = (): void => { void controller?.destroy().catch(() => {}) }
  try {
    controller = mountCanvasNote(surface, toCoreContent(content), {
      disabled: true, signal,
      readPdf: ({ assetId }) => readPdfAsset(content.assets, assetId)
    })
    signal.addEventListener('abort', cancel, { once: true })
    return await controller.capturePages({ pageLimit, includeImages })
  } finally {
    signal.removeEventListener('abort', cancel)
    try { await controller?.destroy() } finally { surface.remove() }
  }
}
