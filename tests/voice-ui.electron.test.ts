// @vitest-environment node
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtemp, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { build } from 'esbuild'
import { expect, it } from 'vitest'

it('checks voice settings, session controls and reopened popup in Chromium', async () => {
  const dir = await mkdtemp(resolve('temp/voice-ui-'))
  const entry = 'tests/support/voice-ui.tsx'
  const server = await createServer({ configFile: false, root: resolve('.'), cacheDir: join(dir, 'vite'),
    plugins: [react(), { name: 'voice-ui', configureServer(server) {
      server.middlewares.use('/voice.html', async (_, res) => {
        res.setHeader('Content-Type', 'text/html')
        res.end(await server.transformIndexHtml('/voice.html', `<!doctype html><body><div id="root"></div><script type="module" src="/${entry}"></script></body>`))
      })
    } }], optimizeDeps: { entries: [entry] }, server: { host: '127.0.0.1', port: 0, watch: null }
  })
  try {
    const main = join(dir, 'driver.cjs')
    await build({ entryPoints: ['tests/support/voice-ui-driver.ts'], bundle: true, platform: 'node', external: ['electron'], outfile: main })
    await server.listen()
    const env = { ...process.env, GB_VOICE_URL: server.resolvedUrls!.local[0] + 'voice.html' }
    delete (env as NodeJS.ProcessEnv).ELECTRON_RUN_AS_NODE
    const report = await promisify(execFile)(createRequire(import.meta.url)('electron') as string, [main], { env, timeout: 90000 })
    expect(report.stdout).toContain('VOICE_UI_OK')
  } finally {
    await server.close()
    await rm(dir, { recursive: true, force: true, maxRetries: 5 })
  }
}, 120000)
