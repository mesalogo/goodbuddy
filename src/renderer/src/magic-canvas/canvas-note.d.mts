import type { CoreContent } from './model'

/** How a mounted canvas is being looked at; never part of the document. */
export type CanvasView = { layout: string; fitWidth: boolean; zoom: number; scrollTop: number; scrollLeft: number }

export interface CanvasController {
  content(): CoreContent
  flush(): Promise<CoreContent>
  activePage(): Promise<number>
  /** One-based page most visible on screen: the scrolled-to page in continuous layout, else the current page. */
  visiblePage(): number
  /** Area in CSS pixels of this canvas that is visible on screen, after clipping by scroll containers. */
  visibleArea(): number
  /** Makes `page` (one-based) the current page without changing the layout. */
  showPage(page: number): Promise<void>
  view(): CanvasView
  /** Applies a view returned by `view()`; show the page it was taken on first. */
  restoreView(view: CanvasView): Promise<void>
  /** The element sized to the visible current page, used to overlay page-relative UI. */
  pageElement(): HTMLElement
  capturePages(options?: { firstPageOnly?: boolean; thumbnailWidth?: number; pageLimit?: number; pageStart?: number; includeImages?: boolean }): Promise<{ pageId: string; dataUrl: string; text?: string }[]>
  focus(): void
  setDisabled(value: boolean): void
  destroy(): Promise<void>
  hasContent(): boolean
}

export function mountCanvasNote(host: HTMLElement, initialContent: CoreContent, options: {
  disabled?: boolean
  signal?: AbortSignal
  onChange?(content: CoreContent): void
  onError?(message: string): void
  pickPdf?(): Promise<{ assetId: string; name: string } | null>
  readPdf?(reference: { assetId: string }): Promise<Uint8Array>
  onPdfText?(assetId: string, pageNumber: number, text: string): void
  savePdf?(bytes: Uint8Array, name: string): Promise<void>
  onVisiblePage?(page: number): void
}): CanvasController
