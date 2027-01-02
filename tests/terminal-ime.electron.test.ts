// @vitest-environment node
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { it } from 'vitest'

it('keeps the xterm grid stationary during Chinese composition near the right edge', async () => {
  const root = resolve('temp')
  await mkdir(root, { recursive: true })
  const directory = await mkdtemp(join(root, 'terminal-ime-'))
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, TEMP: directory, TMP: directory, TMPDIR: directory }
    delete env.ELECTRON_RUN_AS_NODE
    await promisify(execFile)(createRequire(import.meta.url)('electron'), [
      `--user-data-dir=${directory}`, resolve('tests/support/terminal-ime.mjs')
    ], { env, timeout: 15000 })
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
}, 20000)
