// @vitest-environment node
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { expect, it } from 'vitest'
import { startShareServer } from './support/sharing-server'

// Real mode: an isolated ShareServer and one real persona model call; otherwise an in-driver HTTP stub.
const realMode = Boolean(process.env.GOODBUDDY_SHARING_SERVER_ROOT && process.env.GOODBUDDY_SHARING_TEST_HOST && process.env.GOODBUDDY_SHARING_MODEL_ENV)

it(`asks an @ persona from the real App through preload, queue, SQLite and ShareServer (${realMode ? 'real' : 'stub'})`, async () => {
  const parent = resolve('temp/persona-mention')
  await mkdir(parent, { recursive: true })
  const directory = await mkdtemp(join(parent, 'electron-'))
  const shareServer = realMode ? await startShareServer(join(directory, 'server-data')) : undefined
  const server = await createServer({ configFile: false, root: resolve('.'), cacheDir: join(directory, 'vite'),
    plugins: [react(), { name: 'persona-mention', configureServer(server) {
      server.middlewares.use('/persona.html', async (_request, response) => {
        response.setHeader('Content-Type', 'text/html')
        response.end(await server.transformIndexHtml('/persona.html', '<html><body><div id="root"></div><script type="module" src="/tests/support/magic-notes-capture-renderer.tsx"></script></body></html>'))
      })
    } }], server: { host: '127.0.0.1', port: 0, watch: null },
    optimizeDeps: { entries: ['tests/support/magic-notes-capture-renderer.tsx'], include: ['fabric', 'quill', 'quill/blots/block', 'quill-delta', 'jspdf', 'pdfjs-dist', 'react', 'react-dom/client', 'react-i18next'] }
  })
  try {
    const driver = join(directory, 'main.mjs')
    await build({ entryPoints: ['tests/support/persona-mention-main.ts'], outfile: driver,
      bundle: true, platform: 'node', format: 'esm', external: ['electron'], plugins: [
        { name: 'external-packages', setup(builder) {
          builder.onResolve({ filter: /^[^./]/ }, async args => {
            if (args.pluginData?.resolved || /^[A-Za-z]:/.test(args.path) || args.path.startsWith('node:') || args.path === 'electron') return
            const result = await builder.resolve(args.path, { resolveDir: resolve('.'), kind: 'import-statement', pluginData: { resolved: true } })
            return result.errors.length ? { errors: result.errors } : { path: result.external ? result.path : pathToFileURL(result.path).href, external: true }
          })
        } }
      ] })
    await build({ entryPoints: ['src/preload/index.ts'], outfile: join(directory, 'preload.cjs'), bundle: true, platform: 'node', format: 'cjs', external: ['electron'] })
    await server.listen()
    const bootstrap = join(directory, 'bootstrap.cjs')
    await writeFile(bootstrap, `import(${JSON.stringify(pathToFileURL(driver).href)}).catch(error => { console.error(error); require('electron').app.exit(1) })`)
    const env: NodeJS.ProcessEnv = { ...process.env, GB_PERSONA_DIRECTORY: directory, GB_PERSONA_URL: server.resolvedUrls!.local[0] + 'persona.html',
      ...(shareServer ? { GB_SHARING_URL: shareServer.url } : {}) }
    delete env.ELECTRON_RUN_AS_NODE
    const child = spawn(createRequire(import.meta.url)('electron'), [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), bootstrap], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', data => { output += data })
    child.stderr.on('data', data => { output += data })
    const timeout = setTimeout(() => child.kill(), realMode ? 200000 : 100000)
    try {
      const code = await new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject) })
      expect(code, `${output}\n${shareServer?.output() ?? ''}`).toBe(0)
      expect(output).toContain('"personaMentionVerified":true')
      expect(output).toContain(realMode ? '"realModelCalls":1' : '"cancelVerified":true')
      process.stdout.write(output)
    } finally { clearTimeout(timeout) }
  } finally {
    await server.close()
    await shareServer?.stop()
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}, 240000)
