// @vitest-environment node
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { expect, it } from 'vitest'
import { startShareServer } from './support/sharing-server'

it.skipIf(!process.env.GOODBUDDY_SHARING_SERVER_ROOT)('uses the real ShareServer through Electron preload and trusted Main IPC', async () => {
  const temporaryRoot = resolve('temp', 'device-sharing')
  await mkdir(temporaryRoot, { recursive: true })
  const directory = await mkdtemp(join(temporaryRoot, 'registration-'))
  const shareServer = await startShareServer(join(directory, 'server-data'))
  const server = await createServer({ configFile: false, root: resolve('.'), cacheDir: join(directory, 'vite'), optimizeDeps: { entries: ['tests/support/device-sharing-renderer.tsx'] },
    plugins: [react(), { name: 'sharing-smoke', configureServer(server) {
      server.middlewares.use('/sharing.html', async (_request, response) => {
        response.setHeader('Content-Type', 'text/html')
        response.end(await server.transformIndexHtml('/sharing.html', '<html><body><div id="root"></div><script type="module" src="/tests/support/device-sharing-renderer.tsx"></script></body></html>'))
      })
    } }], server: { host: '127.0.0.1', port: 0, watch: null } })
  try {
    await build({ entryPoints: ['tests/support/device-sharing-main.ts'], outfile: join(directory, 'main.cjs'), bundle: true, platform: 'node', format: 'cjs', external: ['electron'] })
    await build({ entryPoints: ['src/preload/index.ts'], outfile: join(directory, 'preload.cjs'), bundle: true, platform: 'node', format: 'cjs', external: ['electron'] })
    await server.listen()
    const env: NodeJS.ProcessEnv = { ...process.env, GB_SHARING_DIRECTORY: directory, GB_SHARING_URL: shareServer.url,
      GB_SHARING_RENDERER: server.resolvedUrls!.local[0] + 'sharing.html' }
    delete env.ELECTRON_RUN_AS_NODE
    const child = spawn(createRequire(import.meta.url)('electron'), [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), join(directory, 'main.cjs')], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', data => { output += data })
    child.stderr.on('data', data => { output += data })
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; child.kill() }, 150000)
    try {
      expect(await new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject) }), output).toBe(0)
      expect(timedOut).toBe(false)
      expect(output).toContain('SHARING_MODEL_DISTRIBUTION_OK')
      expect(output).toContain('SHARING_ACCOUNT_REGISTRATION_OK')
      if (process.env.GOODBUDDY_SHARING_MODEL_ENV) expect(output).toContain('SHARING_PERSONAS_OK')
      process.stdout.write(output)
    } finally { clearTimeout(timer) }
  } finally {
    await server.close()
    await shareServer.stop()
    await rm(directory, { recursive: true, force: true })
  }
}, 180000)
