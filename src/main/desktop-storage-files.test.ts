// @vitest-environment node
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, it } from 'vitest'
import { createDesktopStorageFiles, openDesktopStorageFiles, type DesktopFilesCaller, type DesktopStorageFilesOwner } from './desktop-storage-files'
import { defaultDocumentParsingSettings } from './document-parsing-settings-store'

const roots: string[] = []
const owners = new Set<DesktopStorageFilesOwner>()
afterEach(async () => {
  for (const owner of owners) await owner.close()
  owners.clear()
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

async function setup() {
  const parent = resolve('temp/goodbuddy-files-upgrade')
  await mkdir(parent, { recursive: true })
  const root = await mkdtemp(join(parent, 'owner-'))
  roots.push(root)
  const owner = await openDesktopStorageFiles(root, () => true)
  owners.add(owner)
  // Exercise utility-process DTO shapes: Buffer becomes Uint8Array.
  const call: DesktopFilesCaller['call'] = async (domain, method, args, options) =>
    structuredClone(await owner.dispatch(domain, method, structuredClone(args), options?.signal)) as never
  return { root, owner, ...createDesktopStorageFiles({ call }) }
}

const parsed = {
  title: 'Source', sourceFormat: '.pdf', content: 'Complete parsed content',
  sections: [{ locator: 'Page 1', content: 'Complete parsed content' }], warnings: [],
  parsingSettings: defaultDocumentParsingSettings
}

async function saveReleasedOutput(attachments: Awaited<ReturnType<typeof setup>>['attachments'], handle: string, text: string) {
  const id = handle.slice(handle.lastIndexOf(':') + 1)
  const context = { id, name: 'output.txt', kind: 'text' as const, size: Buffer.byteLength(text), preview: '', outputHandle: handle, outputFinished: true }
  await attachments.save(context, JSON.stringify(context), Buffer.from(text))
  return id
}

it('keeps output persisted by released versions readable from history and branches', async () => {
  const { root, owner, attachments } = await setup()
  const conversation = randomUUID(), message = randomUUID(), handle = `subagent:${randomUUID()}`
  const id = await saveReleasedOutput(attachments, handle, 'complete child output')
  await attachments.reference(conversation, 'message', message, [id])
  expect(Buffer.from(await attachments.outputRead(conversation, handle, 0, 21)).toString()).toBe('complete child output')
  await expect(attachments.outputRead('unrelated', handle, 0, 21)).rejects.toThrow('owner')
  // Renderer snapshots that omit the attachment id keep explicitly referenced output.
  await attachments.reference(conversation, 'message', message, [], [handle])
  const branch = randomUUID(), branchMessage = randomUUID()
  await attachments.reference(branch, 'message', branchMessage, [], [handle])
  await attachments.deleteConversation(conversation)
  await owner.close(); owners.delete(owner)
  const reopened = await openDesktopStorageFiles(root, () => true)
  owners.add(reopened)
  reopened.attachments.reconcile(() => true, true)
  expect(Buffer.from(await reopened.attachments.outputRead(branch, handle, 0, 21)).toString()).toBe('complete child output')
  reopened.attachments.release('message', branchMessage)
  reopened.attachments.collect()
  expect(reopened.attachments.has(id)).toBe(false)
})

it('rejects missing and wrong output handles without replacing current references', async () => {
  const { attachments } = await setup()
  const conversation = randomUUID(), message = randomUUID(), id = randomUUID()
  await attachments.save({ id, name: 'source.txt', kind: 'text', size: 4, preview: 'text' }, '{}', Buffer.from('text'))
  await attachments.reference(conversation, 'message', message, [id])
  const handle = `process:${randomUUID()}`
  await saveReleasedOutput(attachments, handle, 'full')
  for (const invalid of [`process:${randomUUID()}`, `process:${id}`, handle.replace('process:', 'rg:')]) {
    await expect(attachments.reference(conversation, 'message', message, [], [invalid])).rejects.toThrow()
  }
  await attachments.collect()
  expect(await attachments.has(id)).toBe(true)
  await attachments.release('message', message)
  await attachments.collect()
  expect(await attachments.has(id)).toBe(false)
})

it('writes only manifest content, copies new results without parsed.md, and reads released layouts', async () => {
  const { root, owner, attachments, results } = await setup()
  const id = await attachments.saveDocument('source.pdf', Buffer.from('original'), parsed)
  const context = { id, name: 'source.pdf', resultId: id, kind: 'text' as const, size: 23, preview: 'Complete parsed content' }
  await attachments.adoptDocument(context, JSON.stringify(context))
  const conversation = randomUUID()
  await attachments.reference(conversation, 'message', 'message', [id])
  const path = join(root, 'conversation-assets', conversation, 'documents', id)
  expect(await readdir(path)).not.toContain('parsed.md')
  expect((await results.get(id)).content).toBe(parsed.content)
  const copyId = randomUUID()
  await attachments.save({ ...context, id: copyId, resultId: undefined }, '{}', Buffer.from('original'))
  expect(await attachments.copyResult(id, copyId)).toBe(true)
  expect((await results.get(copyId)).content).toBe(parsed.content)
  // Old redundant bodies remain readable; the manifest has always been authoritative.
  await writeFile(join(path, 'parsed.md'), parsed.content)
  const database = new DatabaseSync(join(root, 'conversation-attachments.sqlite'))
  database.prepare('UPDATE attachments SET path = ? WHERE id = ?').run(`conversation-assets\\${conversation}\\documents\\${id}`, id)
  database.close()
  expect(readFileSync((await attachments.original(id)).path)).toEqual(Buffer.from('original'))
  expect((await results.get(id)).content).toBe(parsed.content)
  owner.attachments.reconcile(() => true, true, [copyId])
  expect((await results.get(id)).content).toBe(parsed.content)
  await attachments.deleteProject([conversation], [copyId])
  expect(await attachments.has(id)).toBe(false)
  expect(await attachments.has(copyId)).toBe(true)
})

it('failed adoption retains the temporary result for retry and cancelled save removes partial files', async () => {
  const { root, results, attachments } = await setup()
  const result = await results.save('source.pdf', Buffer.from('original'), parsed, defaultDocumentParsingSettings, 1)
  const context = { id: result.id, name: 'source.pdf', resultId: result.id, kind: 'text' as const, size: 1, preview: '' }
  const database = new DatabaseSync(join(root, 'conversation-attachments.sqlite'))
  try {
    database.exec("CREATE TRIGGER reject_adoption BEFORE INSERT ON attachments BEGIN SELECT RAISE(ABORT, 'adoption failed'); END")
    await expect(attachments.adoptDocument(context, '{}')).rejects.toThrow('adoption failed')
    expect(await results.isTemporaryResult(result.id)).toBe(true)
    expect((await results.get(result.id)).content).toBe(parsed.content)
    database.exec('DROP TRIGGER reject_adoption')
    await attachments.adoptDocument(context, '{}')
    expect(await results.isTemporaryResult(result.id)).toBe(false)
    await expect(attachments.adoptDocument(context, '{"changed":true}')).rejects.toThrow('already owned')
    expect(await attachments.request(context.id)).toBe('{}')
  } finally { database.close() }
  const controller = new AbortController()
  const saving = results.save('cancel.pdf', Buffer.alloc(1024 * 1024), parsed, defaultDocumentParsingSettings, 1, undefined, controller.signal)
  controller.abort()
  await expect(saving).rejects.toThrow()
  expect(await readdir(join(root, 'temp', 'document-parsing'))).toEqual([result.id])
})
