// @vitest-environment node
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { expect, it } from 'vitest'
import { AssistantDatabase } from '../src/main/assistant/assistant-database'
import type { MagicNoteCanvasContent } from '../src/shared/magic-notes-contracts'

it('preserves annotations when flow removes the active page and renders scoped thumbnails', async () => {
  await mkdir(resolve('temp'), { recursive: true })
  const directory = await mkdtemp(join(resolve('temp'), 'goodbuddy-canvas-core-'))
  const server = await createServer({
    configFile: false, root: resolve('.'), cacheDir: join(directory, 'vite'),
    plugins: [react({ exclude: [/node_modules/, /[\\/]temp[\\/]/] }), { name: 'canvas-regression', configureServer(server) {
      server.middlewares.use('/canvas-regression.html', async (_request, response) => {
        response.setHeader('Content-Type', 'text/html')
        response.end(await server.transformIndexHtml('/canvas-regression.html',
          '<html><body><script type="module" src="/tests/support/canvas-core-regression.tsx"></script></body></html>'))
      })
    } }],
    server: { host: '127.0.0.1', port: 0, watch: null },
    optimizeDeps: { noDiscovery: true, include: ['fabric', 'quill', 'jspdf', 'pdf-lib', 'perfect-freehand', 'react', 'react-dom/client', 'react-i18next'] }
  })
  try {
    await server.listen()
    const driver = join(directory, 'driver.cjs')
    await writeFile(driver, `
      const { app, BrowserWindow } = require('electron');
      const fs = require('node:fs');
      app.setPath('userData', ${JSON.stringify(join(directory, 'profile'))});
      app.whenReady().then(async () => {
        const win = new BrowserWindow({ show: true, width: 1200, height: 950,
          webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
        win.webContents.on('console-message', details => {
          if (details.level === 'error') console.error(details.message);
          if (details.message.startsWith('CanvasRegressionPhase ')) console.log(details.message);
        });
        await win.loadURL(${JSON.stringify(server.resolvedUrls!.local[0] + 'canvas-regression.html')});
        // Canvas pixels and Quill selection need the real visible rendering path.
        win.focus();
        win.webContents.focus();
        for (let i = 0; i < 400; i++) {
          if (await win.webContents.executeJavaScript('typeof window.canvasRegression === "function"')) break;
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        const result = await win.webContents.executeJavaScript('(async () => { try { return await window.canvasRegression(); } catch (error) { return {failure: error.stack || String(error)}; } })()');
        if (result.failure) throw new Error(result.failure);
        fs.writeFileSync(${JSON.stringify(join(directory, 'result.json'))}, JSON.stringify(result));
        win.destroy();
        app.exit(0);
      }).catch(error => { console.error(error); app.exit(1); });
    `)
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    const child = spawn(createRequire(import.meta.url)('electron'), [driver], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', (data) => { output += data })
    child.stderr.on('data', (data) => { output += data })
    let timedOut = false
    const timeout = setTimeout(() => { timedOut = true; child.kill() }, 60000)
    try {
      const { code, signal } = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
        child.once('close', (code, signal) => resolve({ code, signal }))
        child.once('error', reject)
      })
      expect(timedOut, `Canvas Electron exceeded 60s (exit=${code}, signal=${signal}).\n${output}`).toBe(false)
      expect(code, output).toBe(0)
    } finally { clearTimeout(timeout) }
    const result = JSON.parse(await readFile(join(directory, 'result.json'), 'utf8'))
    expect(result.activePage).toBe(2)
    expect(result.tenPageCount).toBe(10)
    expect(result.invalidRangeRejected).toBe(true)
    expect(result.ninthPageId).toEqual(result.expectedNinthPageId)
    expect(result.checklistAfter).toEqual(result.checklistBefore)
    expect(result.overflowErrors).toHaveLength(0)
    expect(result.acceptedLength).toBe(20001)
    expect(result.undoneLength).toBe(20000)
    expect(result.retainedRedo).toBe(true)
    expect(result.redoneLength).toBe(20001)
    expect(result.importedPdfPages).toBe(51)
    expect(result.extendedPdfPages).toBe(52)
    expect(result.restoredPdfPages).toBe(52)
    expect(Math.abs(result.zoomedPixels - result.normalPixels * 2)).toBeLessThanOrEqual(1)
    expect(result.logicalWidth).toBe(794)
    expect(result.initialVisiblePages).toBeLessThan(6)
    expect(result.lastVisiblePages).toBeLessThan(6)
    expect(result.continuousActivePage).toBe(2)
    expect(result.continuousObjects).toBe(1)
    expect(result.continuousPreservesContent).toBe(true)
    expect(result.savedCaptureCount).toBe(2)
    // Stylus input produces a filled, variable-width outline instead of a constant stroke.
    expect(result.pressureStroke).toMatchObject({ stroke: null })
    expect(typeof result.pressureStroke.fill).toBe('string')
    // The export keeps the imported page's own text and adds the flow text as a searchable layer.
    const pdfjsRoot = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const task = pdfjs.getDocument({
      data: Uint8Array.from(Buffer.from(result.exportedBase64, 'base64')),
      BinaryDataFactory: class { async fetch({ kind, filename }: { kind: string; filename: string }) {
        const folder = ({ cMapUrl: 'cmaps', standardFontDataUrl: 'standard_fonts', wasmUrl: 'wasm' } as Record<string, string>)[kind]!
        return new Uint8Array(await readFile(join(pdfjsRoot, folder, filename)))
      } },
      useWorkerFetch: false, isEvalSupported: false
    } as Parameters<typeof pdfjs.getDocument>[0])
    try {
      const exportedPdf = await task.promise
      const page = await exportedPdf.getPage(1)
      const text = (await page.getTextContent()).items.map(item => 'str' in item ? item.str : '').join('')
      expect(text).toContain('Original PDF text')
      expect(text.replace(/\s/g, '')).toContain('Searchableflow搜索正文')
    } finally { await task.destroy() }
    const database = new AssistantDatabase(join(directory, 'assistant.sqlite'))
    try {
      database.initialize(directory)
      const content: MagicNoteCanvasContent = {
        version: 2, kind: 'paged-canvas', assets: [], flow: result.checklistBefore,
        pages: [{ id: 'page-1', width: 794, height: 1123, objects: [],
          background: { type: 'template', template: 'blank' } }]
      }
      const entry = database.createMagicNote({ title: 'Checklist preservation', content }).entries[0]!
      const todos = database.listMagicTodos()
      expect(todos).toHaveLength(1)
      database.updateMagicNoteEntry({ entryId: entry.id, expectedRevision: entry.revision,
        content: { ...content, flow: result.checklistAfter }, plainText: '' })
      expect(database.listMagicTodos()).toEqual(todos)
      database.close()
      database.initialize(directory)
      expect(database.listMagicTodos()).toEqual(todos)
      expect(database.getMagicNoteEntry(entry.id).content).toEqual({ ...content, flow: result.checklistAfter })
    } finally { database.close() }
    console.info('Canvas Electron regression:', JSON.stringify(result))
    expect(result.errors).toEqual([])
    expect(result.initialPages).toBe(2)
    expect(result.beforeShrink).toBe('2 / 2')
    expect(result.afterShrink).toBe('1 / 1')
    expect(result.savedPages).toBe(1)
    expect(result.savedObjects).toEqual(result.initialObjects)
    expect(result.reopenedObjects).toEqual(result.initialObjects)
    expect(result.visibleInkAfter).toBe(result.visibleInkBefore)
    expect(result.reopenedInk).toBe(result.visibleInkBefore)
    expect(result.visibleInkBefore).toBeGreaterThan(0)
    expect(result.flowTransform).toBe('translateX(0px)')
    expect(result.thumbnailStyles).toEqual(result.editorStyles)
    expect(result.thumbnailMatchesEditor).toBe(true)
    expect(result.imageImports).toEqual([
      { size: 2 * 1024 * 1024 + 1, imported: 1, restored: 1, errors: [] },
      { size: 20 * 1024 * 1024, imported: 1, restored: 1, errors: [] },
      { size: 20 * 1024 * 1024 + 1, imported: 1, restored: 1, errors: [] }
    ])
  } finally {
    await server.close()
    await rm(directory, { recursive: true, force: true })
  }
}, 90000)
