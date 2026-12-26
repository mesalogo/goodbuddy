import { act, cleanup, render } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MagicCanvasContent, type MagicCanvasContentHandle } from './MagicCanvasContent'
import { createEmptyCanvasContent, type MagicNoteCanvasContent } from './magic-canvas/model'
import './i18n'

const core = vi.hoisted(() => ({ mount: vi.fn() }))
vi.mock('./magic-canvas/canvas-note.mjs', () => ({ mountCanvasNote: core.mount }))

type FakeCanvas = {
  page: number
  destroy: ReturnType<typeof vi.fn>
  restoreView: ReturnType<typeof vi.fn>
  report(page: number): void
}
let canvases: FakeCanvas[]
let notify: (visible: boolean, size?: number) => void
let area: number
const view = { layout: 'continuous', fitWidth: false, zoom: 1.5, scrollTop: 420, scrollLeft: 0 }

function book(pages = 5): MagicNoteCanvasContent {
  const content = createEmptyCanvasContent()
  const page = content.pages[0]!
  return { ...content, pages: Array.from({ length: pages }, (_, index) => ({ ...page, id: `page-${index + 1}` })) }
}

beforeEach(() => {
  vi.useFakeTimers()
  canvases = []
  area = 100
  core.mount.mockReset().mockImplementation((_host, content, options) => {
    const canvas: FakeCanvas = {
      page: 1, destroy: vi.fn(async () => {}), restoreView: vi.fn(async () => {}),
      report(page) { canvas.page = page; options.onVisiblePage(page) }
    }
    canvases.push(canvas)
    return {
      content: () => content, flush: async () => content, destroy: canvas.destroy, setDisabled: vi.fn(), focus: vi.fn(),
      activePage: async () => canvas.page, visiblePage: () => canvas.page, visibleArea: () => area,
      showPage: async (page: number) => { canvas.page = page },
      view: () => view, restoreView: canvas.restoreView, pageElement: () => document.body,
      capturePages: async () => [{ pageId: `page-${canvas.page}`, dataUrl: '' }]
    }
  })
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: (entries: unknown[]) => void) {
      notify = (visible, size = 500) => act(() => callback([{ isIntersecting: visible, boundingClientRect: { width: size, height: size } }]))
    }
    observe() {}
    disconnect() {}
  })
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

const settle = (ms = 0): Promise<void> => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

it('loads a canvas only near the visible area and ignores records scrolled past quickly', async () => {
  render(<MagicCanvasContent content={book()} />)
  notify(false)
  await settle(5000)
  expect(core.mount).not.toHaveBeenCalled()
  notify(true)
  await settle(50)
  notify(false)
  await settle(5000)
  expect(core.mount).not.toHaveBeenCalled()
  notify(true)
  await settle(200)
  expect(core.mount).toHaveBeenCalledOnce()
})

it('unmounts after leaving the visible area and restores the page and view on return', async () => {
  const ref = createRef<MagicCanvasContentHandle>()
  const pages: number[] = []
  render(<MagicCanvasContent ref={ref} content={book()} />)
  notify(true)
  await settle()
  ref.current!.onVisiblePage(page => pages.push(page))
  act(() => canvases[0]!.report(4))
  area = 0
  // The live page is meaningless off screen and must not replace the page being read.
  act(() => canvases[0]!.report(1))
  notify(false)
  await settle(1000)
  expect(canvases[0]!.destroy).not.toHaveBeenCalled()
  await settle(3000)
  expect(canvases[0]!.destroy).toHaveBeenCalledOnce()
  expect(ref.current!.visiblePage()).toBe(4)
  area = 100
  notify(true)
  await settle(200)
  expect(canvases[1]!.page).toBe(4)
  expect(canvases[1]!.restoreView).toHaveBeenCalledExactlyOnceWith(view)
  expect(pages).toEqual([4])
})

it('keeps canvases of a hidden tab', async () => {
  render(<MagicCanvasContent content={book()} />)
  notify(true)
  await settle()
  notify(false, 0)
  await settle(10_000)
  expect(canvases[0]!.destroy).not.toHaveBeenCalled()
})

it('mounts an off-screen canvas for a handle call and releases it afterwards', async () => {
  const ref = createRef<MagicCanvasContentHandle>()
  render(<MagicCanvasContent ref={ref} content={book()} />)
  notify(false)
  await settle()
  let captured: unknown
  void ref.current!.capturePages(1, true, 1).then(value => { captured = value })
  await settle()
  expect(captured).toEqual([{ pageId: 'page-1', dataUrl: '' }])
  const listener = vi.fn()
  ref.current!.onVisiblePage(listener)
  area = 0
  void ref.current!.showPage(3)
  await settle()
  expect(listener).toHaveBeenCalledExactlyOnceWith(3)
  await settle(4000)
  expect(canvases[0]!.destroy).toHaveBeenCalledOnce()
  let active = 0
  void ref.current!.activePage().then(page => { active = page })
  await settle()
  expect(active).toBe(3)
})

it('keeps the canvas while a region is being selected, and rejects calls after unmounting', async () => {
  const ref = createRef<MagicCanvasContentHandle>()
  const rendered = render(<MagicCanvasContent ref={ref} content={book()} />)
  notify(true)
  await settle()
  const handle = ref.current!
  let region: unknown = 'pending'
  void handle.selectRegion('Drag').then(value => { region = value })
  await settle()
  notify(false)
  await settle(10_000)
  expect(canvases[0]!.destroy).not.toHaveBeenCalled()
  act(() => handle.cancelRegion())
  await settle(4000)
  expect(region).toBeNull()
  expect(canvases[0]!.destroy).toHaveBeenCalledOnce()
  rendered.unmount()
  await expect(handle.activePage()).rejects.toThrow()
})

it('reloads only when the content really changed, keeping the page within range', async () => {
  const ref = createRef<MagicCanvasContentHandle>()
  const content = book()
  const rendered = render(<MagicCanvasContent ref={ref} content={content} />)
  notify(true)
  await settle()
  act(() => canvases[0]!.report(5))
  rendered.rerender(<MagicCanvasContent ref={ref} content={structuredClone(content)} />)
  await settle()
  expect(core.mount).toHaveBeenCalledOnce()
  rendered.rerender(<MagicCanvasContent ref={ref} content={{ ...content, pages: content.pages.slice(0, 3) }} />)
  await settle()
  expect(core.mount).toHaveBeenCalledTimes(2)
  expect(canvases[1]!.page).toBe(3)
})
