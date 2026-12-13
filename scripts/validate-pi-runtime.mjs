// Run: node scripts/validate-pi-runtime.mjs [--live --max-calls=6] [--mirror]
// Validates the Pi marketplace Runtime end to end in Electron: installs the pinned
// npm tarballs with net.fetch, runs PiRuntime through the built Host bootstrap
// (out/main/pi-host-bootstrap.js; run `npx electron-vite build` first) and
// checks text, multi-turn, history replay, shell, Skill, MCP, upstream errors,
// cancellation, uninstall and offline export/import. Without --live the model
// is a local deterministic fixture (no external model calls).
import { build } from 'esbuild'
import { spawn } from 'node:child_process'
import * as fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import console from 'node:console'
import { setTimeout, clearTimeout } from 'node:timers'
import electron from 'electron'

async function main() {
  const root = path.resolve(import.meta.dirname, '..')
  // GB_PI_HOST_PATH: another built Host, for example resources/app.asar.unpacked/out/main of a packaged build.
  const host = process.env.GB_PI_HOST_PATH ?? path.join(root, 'out', 'main', 'pi-host-bootstrap.js')
  await fs.stat(host).catch(() => { throw new Error('Build first: npx electron-vite build') })
  await fs.mkdir(path.join(root, 'temp'), { recursive: true })
  const directory = await fs.mkdtemp(path.join(root, 'temp', 'pi-runtime-validation-'))
  const live = process.argv.includes('--live')
  const settings = process.env.GB_PI_SETTINGS ?? path.join(process.env.APPDATA ?? '', 'goodbuddy', 'runtime-settings.json')
  const before = await fs.readFile(settings).catch(() => null)
  let child
  try {
    await build({
      entryPoints: [path.join(import.meta.dirname, 'validate-pi-runtime-main.ts')],
      outfile: path.join(directory, 'main.cjs'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      external: ['electron'],
      logLevel: 'silent'
    })
    if (live && process.platform === 'win32') {
      const state = JSON.parse(await fs.readFile(path.join(path.dirname(settings), 'Local State'), 'utf8'))
      await fs.mkdir(path.join(directory, 'electron'), { recursive: true })
      await fs.writeFile(path.join(directory, 'electron', 'Local State'), JSON.stringify({ os_crypt: state.os_crypt }))
    }
    const maxCalls = process.argv.find((arg) => arg.startsWith('--max-calls='))?.split('=')[1] ?? '0'
    if (!/^\d+$/.test(maxCalls) || Number(maxCalls) > 12) throw new Error('Invalid call budget')
    const env = {
      ...process.env,
      GB_PI_DIRECTORY: directory,
      GB_PI_HOST: host,
      GB_PI_LIVE: String(live),
      GB_PI_MAX_CALLS: maxCalls,
      GB_PI_SOURCE: process.argv.includes('--mirror') ? 'mirror' : 'github',
      TEMP: directory,
      TMP: directory
    }
    delete env.ELECTRON_RUN_AS_NODE
    child = spawn(electron, [path.join(directory, 'main.cjs')], { cwd: directory, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let buffer = ''
    child.stdout.on('data', (chunk) => {
      buffer += chunk
      const lines = buffer.split('\n')
      buffer = lines.pop()
      for (const line of lines) if (line.startsWith('PI_REPORT ')) console.log(line.slice(10))
    })
    let errors = ''
    child.stderr.on('data', (chunk) => { if (process.env.GB_PI_DEBUG) errors += chunk })
    const timer = setTimeout(() => process.platform === 'win32'
      ? spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      : child.kill(), 900_000)
    process.exitCode = (await new Promise((resolve) => child.on('exit', resolve))) ?? 1
    clearTimeout(timer)
    if (errors) console.error(errors.slice(-6000))
  } finally {
    if (child && child.exitCode === null) child.kill()
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    const after = await fs.readFile(settings).catch(() => null)
    const unchanged = before === null ? after === null : after !== null && before.equals(after)
    console.log(JSON.stringify({ cleanup: 'removed task directory', userSettingsUnchanged: unchanged }))
    if (!unchanged) process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(`Pi runtime validation failed: ${String(error?.message ?? error).slice(0, 300)}`)
  process.exitCode = 1
})
