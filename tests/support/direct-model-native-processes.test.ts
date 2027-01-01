// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LocalDirectModelProcessService } from '../../src/main/agent/direct-model-process-service'
import { LocalWorkspaceAccess } from '../../src/main/workspace'

const root = resolve('temp/direct-model-native-processes')
let directory: string
const cleanups: Array<() => Promise<void>> = []

beforeEach(async () => {
  directory = join(root, randomUUID())
  await mkdir(directory, { recursive: true })
})

afterEach(async () => {
  await Promise.allSettled(cleanups.splice(0).reverse().map(cleanup => cleanup()))
  await rm(root, { recursive: true, force: true })
})

function service(): LocalDirectModelProcessService {
  const value = new LocalDirectModelProcessService({
    environment: { ...process.env, TEMP: directory, TMP: directory, TMPDIR: directory }
  })
  cleanups.push(() => value.dispose())
  return value
}

function context(conversationId: string, signal = new AbortController().signal) {
  return { conversationId, signal, workspace: new LocalWorkspaceAccess(directory) }
}

async function fixture(code: string): Promise<string> {
  const path = join(directory, `${randomUUID()}.cjs`)
  await writeFile(path, code, 'utf8')
  const quote = (value: string) => `'${value.replaceAll("'", process.platform === 'win32' ? "''" : "'\\''")}'`
  return `${process.platform === 'win32' ? '& ' : ''}${quote(process.execPath)} ${quote(path)}`
}

it('returns complete stdout and stderr without a paging reference', async () => {
  const result = await service().execute(
    { command: await fixture("process.stdout.write('x'.repeat(300000)+'tail'); process.stderr.write('error-tail')") },
    context('complete')
  )
  expect(result.exitCode).toBe(0)
  expect(result.stdout).toBe('x'.repeat(300000) + 'tail')
  expect(result.stderr).toBe('error-tail')
})

it('runs concurrent calls and cancels only the requested call', async () => {
  const processes = service()
  const abort = new AbortController()
  const first = processes.execute({ command: await fixture("setInterval(()=>{},1000)") }, context('same', abort.signal))
  const second = processes.execute({ command: await fixture("setTimeout(()=>console.log('done'),100)") }, context('same'))
  abort.abort()
  await expect(first).rejects.toMatchObject({ name: 'AbortError' })
  expect((await second).stdout).toContain('done')
})

it('releases all active calls for a conversation', async () => {
  const processes = service()
  const pending = processes.execute({ command: await fixture("setInterval(()=>{},1000)") }, context('release'))
  await processes.releaseConversation('release')
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
})

it('supports an explicit absolute cwd even when the project root is not used', async () => {
  const outside = join(root, 'outside')
  await mkdir(outside, { recursive: true })
  const result = await service().execute(
    { command: 'pwd', cwd: outside },
    context('absolute-cwd')
  )
  expect(result.exitCode).toBe(0)
  expect(result.cwd).toBe(outside)
})
