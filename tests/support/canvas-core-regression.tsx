import Quill from 'quill'
import { jsPDF } from 'jspdf'
import { mountFlowText } from '../../src/renderer/src/magic-canvas/canvas-flow.mjs'
import { createRoot } from 'react-dom/client'
import { mountCanvasNote } from '../../src/renderer/src/magic-canvas/canvas-note.mjs'
import { MagicCanvasThumbnail } from '../../src/renderer/src/MagicCanvasThumbnail'
import { fromCoreContent, toCoreContent } from '../../src/renderer/src/magic-canvas/model'
import { captureSavedPages } from '../../src/renderer/src/magic-canvas/capture-saved-pages'
import '../../src/renderer/src/i18n'
import 'quill/dist/quill.snow.css'
import '../../src/renderer/src/styles.css'
import '../../src/renderer/src/magic-canvas.css'

async function canvasRegression() {
  const started = performance.now()
  const mark = (phase: string) => console.info('CanvasRegressionPhase ' + JSON.stringify({ phase, elapsedMs: performance.now() - started }))
  mark('annotations')
  const errors: string[] = []
  const host = document.createElement('div')
  host.className = 'magic-canvas-editor'
  document.body.append(host)
  let editor = mountCanvasNote(host, { version: 2, pages: [{
    id: 'first', width: 794, height: 1123,
    background: { type: 'template', template: 'blank' },
    objects: [{ type: 'Path', canvasKind: 'pen', path: [['M', 20, 20], ['L', 150, 80]],
      stroke: '#ff0000', strokeWidth: 4, fill: null }]
  }], flow: { version: 1, ops: [{ insert: 'Flow line\n'.repeat(50) }] } }, { onError: (error) => errors.push(error) })
  const initial = await editor.flush()
  const ink = async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const canvas = host.querySelector<HTMLCanvasElement>('.lower-canvas')!
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    let count = 0
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) count++
    return count
  }
  const visibleInkBefore = await ink()
  host.querySelector<HTMLButtonElement>('[data-tool="flow-text"]')!.click()
  host.querySelector<HTMLButtonElement>('.canvas-note-next-page')!.click()
  await editor.flush()
  const activePage = await editor.activePage()
  const beforeShrink = host.querySelector('.canvas-note-page-counter')!.textContent
  const quill = Quill.find(host.querySelector('.canvas-flow-quill')!) as Quill
  quill.setText('Short flow\n', 'user')
  const saved = JSON.parse(JSON.stringify(await editor.flush()))
  const afterShrink = host.querySelector('.canvas-note-page-counter')!.textContent
  const visibleInkAfter = await ink()
  const flowTransform = host.querySelector<HTMLElement>('.canvas-flow-surface')!.style.transform
  await editor.destroy()
  editor = mountCanvasNote(host, saved, { onError: (error) => errors.push(error) })
  const reopened = await editor.flush()
  const reopenedInk = await ink()
  const styles = (surface: Element) => {
    const style = getComputedStyle(surface)
    return { fontSize: style.fontSize, lineHeight: style.lineHeight, columnFill: style.columnFill, padding: style.padding }
  }
  const editorStyles = styles(host.querySelector('.canvas-flow-surface')!)
  const [expectedThumbnail] = await editor.capturePages({ firstPageOnly: true, thumbnailWidth: 240 })
  await editor.destroy()
  mark('thumbnail')
  const thumbnailHost = document.createElement('div')
  document.body.append(thumbnailHost)
  let thumbnailStyles: ReturnType<typeof styles> | undefined
  const observer = new MutationObserver(() => {
    const surface = document.querySelector('.magic-note-thumbnail-renderer .canvas-flow-surface')
    if (surface) thumbnailStyles = styles(surface)
  })
  observer.observe(document.body, { childList: true, subtree: true })
  const root = createRoot(thumbnailHost)
  root.render(<MagicCanvasThumbnail content={fromCoreContent(saved, [])} />)
  for (let i = 0; i < 400 && !thumbnailHost.querySelector('img'); i++) await new Promise(resolve => setTimeout(resolve, 25))
  const thumbnailMatchesEditor = thumbnailHost.querySelector('img')?.src === expectedThumbnail.dataUrl
  root.unmount()
  observer.disconnect()
  thumbnailHost.remove()
  const imageImports = []
  const pixel = document.createElement('canvas')
  pixel.width = pixel.height = 1
  const png = await new Promise<Blob>((resolve) => pixel.toBlob(blob => resolve(blob!), 'image/png'))
  for (const size of [2 * 1024 * 1024 + 1, 20 * 1024 * 1024, 20 * 1024 * 1024 + 1]) {
    mark(`image-import-${size}`)
    const importErrors: string[] = []
    editor = mountCanvasNote(host, undefined, { onError: error => importErrors.push(error) })
    await editor.flush()
    const input = host.querySelector<HTMLInputElement>('.canvas-note-image-input')!
    const transfer = new DataTransfer()
    transfer.items.add(new File([png, new Uint8Array(size - png.size)], 'boundary.png', { type: 'image/png' }))
    input.files = transfer.files
    input.dispatchEvent(new Event('change'))
    const imported = await editor.flush()
    const persisted = fromCoreContent(imported, [])
    await editor.destroy()
    editor = mountCanvasNote(host, toCoreContent(persisted), { onError: error => importErrors.push(error) })
    const restored = await editor.flush()
    imageImports.push({ size, imported: imported.pages[0].objects.length,
      restored: restored.pages[0].objects.length, errors: importErrors })
    await editor.destroy()
  }
  mark('pdf-import')
  const pdf = new jsPDF()
  for (let page = 1; page <= 51; page++) {
    if (page > 1) pdf.addPage()
    pdf.text(`Page ${page}`, 20, 20)
  }
  const pdfBytes = pdf.output('arraybuffer')
  editor = mountCanvasNote(host, undefined, {
    onError: error => errors.push(error),
    pickPdf: async () => ({ assetId: 'long-pdf', name: 'long.pdf' }),
    readPdf: async () => pdfBytes.slice(0)
  })
  await editor.flush()
  host.querySelector<HTMLButtonElement>('.canvas-note-import-pdf')!.click()
  const importedPdf = await editor.flush()
  host.querySelector<HTMLButtonElement>('.canvas-note-add-page')!.click()
  const extendedPdf = await editor.flush()
  await editor.destroy()
  mark('pdf-restore-and-capture')
  editor = mountCanvasNote(host, extendedPdf, { readPdf: async () => pdfBytes.slice(0), onError: error => errors.push(error) })
  const restoredPdf = await editor.flush()
  mark('continuous-and-resolution')
  const waitUntil = async (predicate: () => boolean) => {
    for (let i = 0; i < 200; i++) {
      if (predicate()) return
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    throw new Error('Canvas view did not settle: ' + JSON.stringify({ pixels: host.querySelector<HTMLCanvasElement>('.canvas-note-background')?.width, zoom: host.querySelector('.canvas-note-zoom-reset')?.textContent, pages: host.querySelectorAll('.canvas-note-continuous-page').length, previews: host.querySelectorAll('.canvas-note-continuous-page > canvas').length, width: restoredPdf.pages[0].width, dpr: devicePixelRatio, errors }))
  }
  host.querySelector<HTMLButtonElement>('.canvas-note-zoom-reset')!.click()
  const background = host.querySelector<HTMLCanvasElement>('.canvas-note-background')!
  await waitUntil(() => background.width === Math.floor(restoredPdf.pages[0].width * devicePixelRatio))
  const normalPixels = background.width
  for (let i = 0; i < 4; i++) host.querySelector<HTMLButtonElement>('.canvas-note-zoom-in')!.click()
  await waitUntil(() => background.width === Math.floor(restoredPdf.pages[0].width * devicePixelRatio * 2))
  const zoomedPixels = background.width
  const logicalWidth = parseFloat(background.style.width)
  host.querySelector<HTMLButtonElement>('.canvas-note-zoom-fit')!.click()
  const layout = host.querySelector<HTMLSelectElement>('.canvas-note-layout')!
  layout.value = 'continuous'
  layout.dispatchEvent(new Event('change', { bubbles: true }))
  const viewport = host.querySelector<HTMLElement>('.canvas-note-viewport')!
  viewport.scrollTop = viewport.clientHeight
  viewport.dispatchEvent(new Event('scroll'))
  await waitUntil(() => !!host.querySelector('.canvas-note-continuous-page:not(.canvas-note-current-page) > canvas'))
  const initialVisiblePages = host.querySelectorAll('.canvas-note-continuous-page').length
  const second = host.querySelector<HTMLElement>(`[data-page-id="${restoredPdf.pages[1].id}"]`)!
  second.click()
  await editor.flush()
  const continuousActivePage = await editor.activePage()
  host.querySelector<HTMLButtonElement>('[data-tool="text"]')!.click()
  const annotationCanvas = host.querySelector<HTMLCanvasElement>('.upper-canvas')!
  const rect = annotationCanvas.getBoundingClientRect()
  const pointer = { bubbles: true, clientX: rect.left + 50, clientY: rect.top + 70, button: 0, pointerId: 1, isPrimary: true, pointerType: 'mouse' }
  annotationCanvas.dispatchEvent(new PointerEvent('pointerdown', pointer))
  annotationCanvas.dispatchEvent(new PointerEvent('pointerup', pointer))
  const beforeLayoutToggle = await editor.flush()
  layout.value = 'paged'; layout.dispatchEvent(new Event('change', { bubbles: true }))
  const afterLayoutToggle = await editor.flush()
  const continuousPreservesContent = JSON.stringify(beforeLayoutToggle) === JSON.stringify(afterLayoutToggle)
  layout.value = 'continuous'; layout.dispatchEvent(new Event('change', { bubbles: true }))
  viewport.scrollTop = viewport.scrollHeight
  viewport.dispatchEvent(new Event('scroll'))
  await waitUntil(() => !!host.querySelector(`[data-page-id="${restoredPdf.pages.at(-1)!.id}"]`))
  const lastVisiblePages = host.querySelectorAll('.canvas-note-continuous-page').length
  const savedCaptures = await captureSavedPages(fromCoreContent(beforeLayoutToggle, [{ id: 'long-pdf', name: 'long.pdf', mimeType: 'application/pdf', dataUrl: 'data:application/pdf;base64,' + btoa(String.fromCharCode(...new Uint8Array(pdfBytes))) }]), 2, true, new AbortController().signal)
  const tenPages = await editor.capturePages({ pageLimit: 10, includeImages: false })
  const ninthPage = await editor.capturePages({ pageStart: 9, pageLimit: 1, includeImages: false })
  let invalidRangeRejected = false
  try { await editor.capturePages({ pageStart: 999, pageLimit: 1 }) } catch { invalidRangeRejected = true }
  await editor.destroy()
  host.remove()
  mark('pressure-and-export')
  const exportHost = document.createElement('div')
  exportHost.className = 'magic-canvas-editor'
  document.body.append(exportHost)
  const sourcePdf = new jsPDF()
  sourcePdf.text('Original PDF text', 20, 20)
  const sourceBytes = sourcePdf.output('arraybuffer')
  let exported: Uint8Array | null = null
  editor = mountCanvasNote(exportHost, undefined, {
    onError: error => errors.push(error),
    pickPdf: async () => ({ assetId: 'source-pdf', name: 'source.pdf' }),
    readPdf: async () => sourceBytes.slice(0),
    savePdf: async (bytes: Uint8Array) => { exported = bytes }
  })
  await editor.flush()
  exportHost.querySelector<HTMLButtonElement>('.canvas-note-import-pdf')!.click()
  await editor.flush()
  exportHost.querySelector<HTMLButtonElement>('[data-tool="pen"]')!.click()
  const penCanvas = exportHost.querySelector<HTMLCanvasElement>('.upper-canvas')!
  const penRect = penCanvas.getBoundingClientRect()
  const pen = (type: string, step: number, pressure: number) => {
    const target = type === 'pointerdown' ? penCanvas : document
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: penRect.left + 60 + step * 8, clientY: penRect.top + 200,
      button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 7, isPrimary: true, pointerType: 'pen', pressure }))
  }
  pen('pointerdown', 0, 0.1)
  for (let step = 1; step <= 20; step++) pen('pointermove', step, step / 20)
  pen('pointerup', 20, 0)
  exportHost.querySelector<HTMLButtonElement>('[data-tool="flow-text"]')!.click()
  const exportQuill = Quill.find(exportHost.querySelector('.canvas-flow-quill')!) as Quill
  exportQuill.setText('Searchable flow 搜索正文\n', 'user')
  const pressureContent = await editor.flush()
  exportHost.querySelector<HTMLButtonElement>('.canvas-note-export-pdf')!.click()
  for (let i = 0; i < 400 && !exported; i++) await new Promise(resolve => setTimeout(resolve, 25))
  await editor.flush()
  await editor.destroy()
  exportHost.remove()
  const pressureStroke = pressureContent.pages[0].objects.find((object: { canvasKind?: string }) => object.canvasKind === 'pen')
  let exportedBase64 = ''
  for (const byte of exported ?? new Uint8Array()) exportedBase64 += String.fromCharCode(byte)
  exportedBase64 = btoa(exportedBase64)
  mark('flow-history')
  const layer = document.createElement('div')
  const toolbar = document.createElement('div')
  document.body.append(layer, toolbar)
  let flow = mountFlowText(layer, toolbar, { version: 1, ops: [
    { insert: 'Task' }, { insert: '\n', attributes: { list: 'unchecked' } }, { insert: '\n' }
  ] })
  let flowQuill = Quill.find(layer.firstElementChild!) as Quill
  const checklistBefore = flow.content()
  flowQuill.setSelection(5, 0, 'api')
  flow.insertPageBreak('page-2')
  flow.removePageBreak('page-2')
  const checklistAfter = await flow.flush()
  flow.destroy()
  const overflowErrors: string[] = []
  flow = mountFlowText(layer, toolbar, { version: 1, ops: [{ insert: 'x'.repeat(19995) + '\n' }] },
    { onError: (error: string) => overflowErrors.push(error) })
  flowQuill = Quill.find(layer.firstElementChild!) as Quill
  flowQuill.setSelection(19995, 0, 'api')
  flowQuill.insertText(19995, 'HELLO', 'user')
  flowQuill.setSelection(20000, 0, 'api')
  flowQuill.history.cutoff()
  flowQuill.insertText(20000, '!', 'user')
  const acceptedLength = flow.text().length
  flow.undo()
  const undoneLength = flow.text().length
  const retainedRedo = flow.canRedo()
  flow.redo()
  const redoneLength = flow.text().length
  flow.destroy()
  layer.remove()
  toolbar.remove()
  mark('complete')
  return { errors, activePage, tenPageCount: tenPages.length, ninthPageId: ninthPage[0].pageId, expectedNinthPageId: restoredPdf.pages[8].id, invalidRangeRejected,
    initialPages: initial.pages.length, initialObjects: initial.pages[0].objects,
    beforeShrink, afterShrink, savedPages: saved.pages.length, savedObjects: saved.pages[0].objects,
    reopenedObjects: reopened.pages[0].objects, visibleInkBefore, visibleInkAfter, reopenedInk, flowTransform,
    editorStyles, thumbnailStyles, thumbnailMatchesEditor, imageImports,
    normalPixels, zoomedPixels, logicalWidth, initialVisiblePages, lastVisiblePages, continuousActivePage, continuousPreservesContent, savedCaptureCount: savedCaptures.length,
    continuousObjects: beforeLayoutToggle.pages[1].objects.length,
    checklistBefore, checklistAfter, overflowErrors,
    importedPdfPages: importedPdf.pages.length, extendedPdfPages: extendedPdf.pages.length, restoredPdfPages: restoredPdf.pages.length,
    acceptedLength, undoneLength, retainedRedo, redoneLength,
    pressureStroke: pressureStroke ? { fill: pressureStroke.fill, stroke: pressureStroke.stroke ?? null } : null, exportedBase64 }
}

Object.assign(window, { canvasRegression })
