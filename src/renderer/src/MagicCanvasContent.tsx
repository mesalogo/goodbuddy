import { forwardRef, useCallback, useEffect, useLayoutEffect, useState, useRef, useImperativeHandle } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import i18n from './i18n'
import { MagicCanvasEditor, type MagicCanvasEditorHandle, type MagicNoteCanvasContent } from './MagicCanvasEditor'
import './magic-canvas.css'

export type MagicCanvasContentProps = {
  content: MagicNoteCanvasContent
  onError?: (message: string) => void
  onEdit?: () => void
}

/** Percentages of the current page, origin at the top-left corner. */
export type MagicCanvasRegion = { x: number; y: number; width: number; height: number }

export type MagicCanvasContentHandle = Pick<MagicCanvasEditorHandle, 'capturePages' | 'activePage' | 'visiblePage' | 'visibleArea' | 'showPage'> & {
  /** Overlays the visible page and resolves with the dragged region, or null when cancelled. */
  selectRegion(hint: string): Promise<MagicCanvasRegion | null>
  cancelRegion(): void
  /** Notifies when the page most visible on screen changes; returns an unsubscribe function. */
  onVisiblePage(listener: (page: number) => void): () => void
}

type Selection = { host: HTMLElement; hint: string; resolve(region: MagicCanvasRegion | null): void }

const FULL_PAGE: MagicCanvasRegion = { x: 0, y: 0, width: 100, height: 100 }
const MIN_SIZE = 0.5
const clamp = (value: number): number => Math.max(0, Math.min(100, value))

function RegionOverlay({ hint, label, onDone }: { hint: string; label: string; onDone(region: MagicCanvasRegion | null): void }): React.JSX.Element {
  const [region, setRegion] = useState<MagicCanvasRegion>()
  const drag = useRef<{ x: number; y: number; box: DOMRect } | undefined>(undefined)
  const element = useRef<HTMLDivElement>(null)
  useEffect(() => { element.current?.focus({ preventScroll: true }) }, [])
  const point = (event: React.PointerEvent, box: DOMRect) => ({
    x: clamp((event.clientX - box.left) / box.width * 100),
    y: clamp((event.clientY - box.top) / box.height * 100)
  })
  return <div ref={element} className="magic-canvas-region" tabIndex={0} role="group" aria-label={label}
    onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onDone(null); return }
      if (event.key === 'Enter') { event.preventDefault(); onDone(region ?? FULL_PAGE); return }
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
      if (!step) return
      event.preventDefault()
      setRegion(current => {
        const base = current ?? FULL_PAGE
        if (event.shiftKey) {
          // Shift resizes from the bottom-right corner; the region never collapses below the minimum.
          return { ...base, width: Math.max(MIN_SIZE, Math.min(100 - base.x, base.width + step[0]!)), height: Math.max(MIN_SIZE, Math.min(100 - base.y, base.height + step[1]!)) }
        }
        return { ...base, x: Math.max(0, Math.min(100 - base.width, base.x + step[0]!)), y: Math.max(0, Math.min(100 - base.height, base.y + step[1]!)) }
      })
    }}
    onPointerDown={event => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      const box = event.currentTarget.getBoundingClientRect()
      drag.current = { ...point(event, box), box }
      setRegion(undefined)
      event.currentTarget.setPointerCapture(event.pointerId)
    }}
    onPointerMove={event => {
      if (!drag.current) return
      const { x, y } = point(event, drag.current.box)
      setRegion({ x: Math.min(x, drag.current.x), y: Math.min(y, drag.current.y), width: Math.abs(x - drag.current.x), height: Math.abs(y - drag.current.y) })
    }}
    onPointerUp={event => {
      if (!drag.current) return
      const { x, y } = point(event, drag.current.box)
      const next = { x: Math.min(x, drag.current.x), y: Math.min(y, drag.current.y), width: Math.abs(x - drag.current.x), height: Math.abs(y - drag.current.y) }
      drag.current = undefined
      // A plain click is not a selection; keep the overlay open so the user can drag again.
      if (next.width >= MIN_SIZE && next.height >= MIN_SIZE) onDone(next)
      else setRegion(undefined)
    }}
    onPointerCancel={() => { drag.current = undefined }}>
    <span className="magic-canvas-region__hint">{hint}</span>
    {region && <span className="magic-canvas-region__box" style={{ left: `${region.x}%`, top: `${region.y}%`, width: `${region.width}%`, height: `${region.height}%` }} />}
  </div>
}

// Mount canvases this close to the visible area, and keep them briefly after they leave it.
const MOUNT_MARGIN = '600px'
const MOUNT_DELAY_MS = 150
const UNMOUNT_DELAY_MS = 3000

type EditorWaiter = { resolve(editor: MagicCanvasEditorHandle): void; reject(error: Error): void }

/**
 * A read-only canvas that only exists near the visible area, so a note holding many books
 * loads the ones being read. Handle methods mount it on demand and work at any scroll position.
 */
export const MagicCanvasContent = forwardRef<MagicCanvasContentHandle, MagicCanvasContentProps>(function MagicCanvasContent({ content, onError, onEdit }, ref) {
  const { t } = useTranslation('magicNotes')
  const host = useRef<HTMLDivElement>(null)
  const editorRef = useRef<MagicCanvasEditorHandle>(null)
  const [selection, setSelection] = useState<Selection>()
  const selectionRef = useRef<Selection | undefined>(undefined)
  const finish = (region: MagicCanvasRegion | null): void => {
    const current = selectionRef.current
    selectionRef.current = undefined
    setSelection(undefined)
    current?.resolve(region)
  }
  const visibleListeners = useRef(new Set<(page: number) => void>())
  const [mounted, setMounted] = useState(() => typeof IntersectionObserver === 'undefined')
  const [height, setHeight] = useState<number>()
  const near = useRef(mounted)
  const holds = useRef(0)
  const timer = useRef<number | undefined>(undefined)
  const waiters = useRef<EditorWaiter[]>([])
  // The page being read survives unmounting; it only follows pages that were really on screen.
  const page = useRef(1)
  const view = useRef<ReturnType<MagicCanvasEditorHandle['view']>>(undefined)
  const ready = useRef(false)
  const restored = useRef<Promise<void>>(Promise.resolve())
  const alive = useRef(true)

  const mount = useCallback(() => {
    if (editorRef.current) return
    // Keep the placeholder's height until the canvas is ready, so the records below stay put.
    const reserved = host.current?.getBoundingClientRect().height
    if (reserved) setHeight(reserved)
    setMounted(true)
  }, [])
  const scheduleUnmount = useCallback(() => {
    window.clearTimeout(timer.current)
    if (typeof IntersectionObserver === 'undefined') return
    const attempt = (): void => {
      if (near.current || holds.current || !editorRef.current) return
      const element = host.current
      if (selectionRef.current || element?.contains(document.activeElement)) {
        timer.current = window.setTimeout(attempt, UNMOUNT_DELAY_MS)
        return
      }
      // A canvas that never finished loading has no size or view worth remembering.
      if (ready.current) {
        const measured = element?.getBoundingClientRect().height
        if (measured) setHeight(measured)
        view.current = editorRef.current.view()
      }
      setMounted(false)
    }
    timer.current = window.setTimeout(attempt, UNMOUNT_DELAY_MS)
  }, [])

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !host.current) return
    let first = true
    const observer = new IntersectionObserver((entries) => {
      const entry = entries.at(-1)!
      // A hidden tab reports an empty box; keep its canvases for when it is shown again.
      if (!entry.isIntersecting && !entry.boundingClientRect.width && !entry.boundingClientRect.height) return
      near.current = entry.isIntersecting
      window.clearTimeout(timer.current)
      if (!entry.isIntersecting) scheduleUnmount()
      else if (first) mount()
      // Scrolling quickly past a record must not load its book.
      else timer.current = window.setTimeout(mount, MOUNT_DELAY_MS)
      first = false
    }, { rootMargin: MOUNT_MARGIN, scrollMargin: MOUNT_MARGIN })
    observer.observe(host.current)
    return () => { observer.disconnect(); window.clearTimeout(timer.current) }
  }, [mount, scheduleUnmount])

  const [snapshot, setSnapshot] = useState({ content, revision: 0 })
  if (snapshot.content !== content) {
    // Every note update returns new objects; only a real change may reload the canvas.
    const same = JSON.stringify(snapshot.content) === JSON.stringify(content)
    setSnapshot({ content, revision: snapshot.revision + (same ? 0 : 1) })
  }
  const movePage = (next: number): void => {
    if (next === page.current) return
    page.current = next
    for (const listener of visibleListeners.current) listener(next)
  }
  const revision = useRef(snapshot.revision)
  const pageCount = content.pages.length
  useLayoutEffect(() => {
    if (revision.current !== snapshot.revision) {
      revision.current = snapshot.revision
      view.current = undefined
      movePage(Math.min(page.current, pageCount))
    }
    const editor = editorRef.current
    if (mounted && editor) for (const waiter of waiters.current.splice(0)) waiter.resolve(editor)
    // Replacing or unmounting the editor removes its page element, so a pending selection is stale.
    return () => { ready.current = false; finish(null) }
  }, [mounted, snapshot.revision, pageCount])
  useEffect(() => {
    alive.current = true
    const pending = waiters.current
    return () => {
      alive.current = false
      for (const waiter of pending.splice(0)) waiter.reject(new Error(i18n.t('magicNotes:canvas.notReady')))
    }
  }, [])

  const restore = async (): Promise<void> => {
    const editor = editorRef.current
    if (!editor) return
    try {
      if (page.current > 1) await editor.showPage(page.current)
      if (view.current) await editor.restoreView(view.current)
    } catch { /* The canvas reports its own errors; it stays usable on its first page. */ }
    finally {
      if (editorRef.current === editor) {
        ready.current = true
        setHeight(undefined)
      }
    }
  }
  const reportPage = (next: number): void => {
    // Pages reported while loading are not what the reader was looking at.
    if (!ready.current || !editorRef.current?.visibleArea()) return
    movePage(next)
  }

  useImperativeHandle(ref, () => {
    // The editor calls onReady before its own promises settle, so `restored` is current by then.
    const settled = async (editor: MagicCanvasEditorHandle): Promise<void> => {
      await editor.activePage()
      await restored.current
    }
    const withEditor = async <T,>(run: (editor: MagicCanvasEditorHandle) => Promise<T>): Promise<T> => {
      if (!alive.current) throw new Error(i18n.t('magicNotes:canvas.notReady'))
      holds.current += 1
      try {
        const editor = editorRef.current ?? await new Promise<MagicCanvasEditorHandle>((resolve, reject) => {
          waiters.current.push({ resolve, reject })
          mount()
        })
        return await run(editor)
      } finally {
        holds.current -= 1
        if (!near.current && !holds.current) scheduleUnmount()
      }
    }
    return {
      capturePages: (pageLimit, includeImages, pageStart) => withEditor(editor => editor.capturePages(pageLimit, includeImages, pageStart)),
      activePage: () => withEditor(async editor => { await settled(editor); return editor.activePage() }),
      visiblePage() {
        const editor = editorRef.current
        return editor && ready.current && editor.visibleArea() ? editor.visiblePage() : page.current
      },
      visibleArea() { return editorRef.current?.visibleArea() ?? 0 },
      showPage: (next) => withEditor(async editor => {
        await settled(editor)
        await editor.showPage(next)
        movePage(await editor.activePage())
      }),
      onVisiblePage(listener) {
        visibleListeners.current.add(listener)
        return () => { visibleListeners.current.delete(listener) }
      },
      selectRegion: (hint) => withEditor(async editor => {
        await settled(editor)
        const element = await editor.pageElement()
        finish(null)
        element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
        return new Promise<MagicCanvasRegion | null>(resolve => {
          const next = { host: element, hint, resolve }
          selectionRef.current = next
          setSelection(next)
        })
      }),
      cancelRegion() { finish(null) }
    }
  }, [mount, scheduleUnmount])

  const firstPage = content.pages[0]
  // A canvas opens on one page that fills the record's width.
  const estimate: React.CSSProperties | undefined = firstPage && { aspectRatio: `${firstPage.width} / ${firstPage.height}` }
  return <div ref={host} className="magic-canvas-content" style={height ? { minHeight: height } : undefined}>
    {onEdit && <button type="button" className="magic-canvas-open" onClick={onEdit}>{t('canvas.edit')}</button>}
    {mounted
      ? <MagicCanvasEditor ref={editorRef} key={snapshot.revision} initialContent={content} disabled onChange={() => {}} onError={onError ?? (() => {})}
          onReady={() => { restored.current = restore() }} onVisiblePage={reportPage} />
      : <div className="magic-canvas-placeholder" style={height ? undefined : estimate}>{t('status.loading')}</div>}
    {selection && createPortal(<RegionOverlay hint={selection.hint} label={t('questions.captureRegion')} onDone={finish} />, selection.host)}
  </div>
})
