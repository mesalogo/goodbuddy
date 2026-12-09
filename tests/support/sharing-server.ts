import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { resolve } from 'node:path'

/**
 * Starts an isolated ShareServer from GOODBUDDY_SHARING_SERVER_ROOT on GOODBUDDY_SHARING_TEST_HOST
 * (default 127.0.0.1), storing its data in `dataDirectory`. Resolves once it listens.
 */
export async function startShareServer(dataDirectory: string): Promise<{ url: string; output: () => string; stop: () => Promise<void> }> {
  const host = process.env.GOODBUDDY_SHARING_TEST_HOST ?? '127.0.0.1'
  const probe = createServer()
  await new Promise<void>(done => probe.listen(0, '127.0.0.1', done))
  const port = (probe.address() as { port: number }).port
  await new Promise<void>(done => probe.close(() => done()))
  const backend = spawn(process.execPath, ['--import', 'tsx', resolve('tests/support/sharing-server-entry.ts')], {
    cwd: process.env.GOODBUDDY_SHARING_SERVER_ROOT,
    env: { ...process.env, DATABASE_URL: '', OFFICE_ENABLED: 'false', SHARESERVER_AUTH_ENABLED: 'true',
      SHARESERVER_MASTER_KEY: randomHex(), SHARESERVER_MASTER_KEY_FILE: '',
      SHARESERVER_PUBLIC_URL: `http://${host}:${port}`, SHARESERVER_HOST: host, SHARESERVER_PORT: String(port), SHARESERVER_DATA_DIR: dataDirectory },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let output = ''
  backend.stdout.on('data', data => { output += data })
  backend.stderr.on('data', data => { output += data })
  const stop = async (): Promise<void> => {
    if (backend.exitCode !== null || backend.signalCode !== null) return
    const stopped = new Promise(done => backend.once('exit', done))
    backend.kill()
    await stopped
  }
  try {
    await new Promise<void>((done, reject) => {
      const timer = setTimeout(() => reject(new Error(output || 'ShareServer startup timed out')), 15000)
      backend.once('error', reject)
      backend.once('exit', code => { clearTimeout(timer); reject(new Error(`ShareServer exit ${code}: ${output}`)) })
      backend.stdout.on('data', () => { if (output.includes('listening on')) { clearTimeout(timer); done() } })
    })
  } catch (error) { await stop(); throw error }
  return { url: `http://${host}:${port}`, output: () => output, stop }
}

function randomHex(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('')
}
