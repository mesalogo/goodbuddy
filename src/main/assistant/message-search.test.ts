// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, it } from 'vitest'
import { ASSISTANT_DATABASE_SCHEMA_VERSION, AssistantDatabase } from './assistant-database'
import { searchMessages, termList } from './message-search'
import { queryTerms } from './story-graph-reader'

const cleanups: Array<() => void | Promise<void>> = []
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup() })

type Hit = { message_id: string; excerpt: string; conversation_id: string; project: string; role: string; time: string }
type Result = { status: string; messages?: Hit[]; hint?: string; page: { total: number; has_more: boolean; next_cursor?: string } }

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'message-search-'))
  cleanups.push(() => rm(root, { recursive: true, force: true }))
  const path = join(root, 'assistant.sqlite')
  const db = new AssistantDatabase(path)
  db.initialize(root)
  cleanups.push(() => db.close())
  const sql = new DatabaseSync(path)
  sql.exec('PRAGMA foreign_keys = ON')
  cleanups.push(() => sql.close())
  const project = db.listProjects()[0]!
  const other = db.createProject({ name: 'Other', description: '', rootPath: root })
  const conversation = (contents: string[], projectId = project.id, at = '2026-09-01T00:00:00Z') => {
    const id = randomUUID()
    const messages = contents.map((content, index) => ({ id: randomUUID(), role: index % 2 ? 'assistant' as const : 'user' as const, content,
      createdAt: Date.parse(at) + index * 1000, state: 'complete' as const }))
    db.saveLocalConversations([{ header: { id, projectId, title: `Chat ${contents[0]!.slice(0, 10)}`, updatedAt: 1 }, messages }])
    return { id, messages: messages.map(message => message.id) }
  }
  const search = async (query: string, input: Record<string, unknown> = {}, conversationId?: string) => {
    await db.syncMessageSearch()
    return db.readStoryGraph('story_graph_search', { query, object_types: ['message'], ...input }, project.id, undefined, conversationId) as unknown as Result
  }
  const ids = async (...args: Parameters<typeof search>) => ((await search(...args)).messages ?? []).map(hit => hit.message_id)
  const counts = () => ({ chunks: Number(sql.prepare('SELECT count(*) AS n FROM message_search_chunks').get()!.n),
    text: Number(sql.prepare('SELECT count(*) AS n FROM message_search_docsize').get()!.n) })
  return { root, path, db, sql, project, other, conversation, search, ids, counts }
}

it('keeps word frequency for the index and different words for a query', () => {
  expect(termList('回顾回顾 SQLite_3 a 库')).toEqual(['回顾', '顾回', '回顾', 'sqlite', '3', '库'])
  expect(queryTerms('回顾回顾 "NEAR" a\0b2')).toEqual(['回顾', '顾回', 'near', 'b2'])
})

it('finds exact details in Chinese and English without any review, including text deep in a long message', async () => {
  const f = await fixture()
  const long = f.conversation([`${'padding words here. '.repeat(200)}错误码 ERR_4711 出现在重建索引时😀${' tail'.repeat(300)}`])
  f.conversation(['完全无关的内容'])
  const result = await f.search('重建索引 ERR_4711')
  expect(result).toMatchObject({ status: 'ok', page: { total: 1, has_more: false } })
  expect(result.messages![0]).toMatchObject({ message_id: long.messages[0], conversation_id: long.id, role: 'user', project: f.project.name, time: '2026-09-01 00:00Z' })
  expect(result.messages![0]!.excerpt).toContain('ERR_4711')
  expect(Array.from(result.messages![0]!.excerpt).length).toBeLessThanOrEqual(202)
  // Query syntax and pure punctuation are words, not FTS operators or errors.
  expect(await f.ids('重建索引" OR * NOT (')).toEqual(long.messages)
  expect(await f.search('?!')).toMatchObject({ status: 'no_match', page: { total: 0 } })
})

it('follows edits, streaming and deletion, and leaves nothing behind', async () => {
  const f = await fixture()
  const chat = f.conversation(['alpha original', 'beta answer', ''])
  expect(await f.ids('alpha')).toEqual([chat.messages[0]])
  const first = f.counts()
  expect(first.chunks).toBe(first.text)
  await f.db.syncMessageSearch()
  expect(f.counts()).toEqual(first)
  f.sql.prepare('UPDATE messages SET content = ? WHERE id = ?').run('gamma edited', chat.messages[0]!)
  expect(await f.ids('alpha')).toEqual([])
  expect(await f.ids('gamma')).toEqual([chat.messages[0]])
  f.sql.prepare("UPDATE messages SET state = 'streaming', content = 'delta partial' WHERE id = ?").run(chat.messages[1]!)
  expect(await f.ids('beta delta')).toEqual([])
  f.sql.prepare("UPDATE messages SET state = 'complete' WHERE id = ?").run(chat.messages[1]!)
  expect(await f.ids('delta')).toEqual([chat.messages[1]])
  f.sql.prepare('DELETE FROM messages WHERE id = ?').run(chat.messages[1]!)
  expect(await f.ids('delta')).toEqual([])
  f.db.deleteLocalConversation(chat.id)
  expect(f.counts()).toEqual({ chunks: 0, text: 0 })
})

it('continues an interrupted build with what is still missing', async () => {
  const f = await fixture()
  const contents = Array.from({ length: 600 }, (_, index) => `item${index} ${'索引补建需要分批提交并让出线程 words '.repeat(150)}`)
  f.conversation(contents)
  const abort = new AbortController()
  setImmediate(() => abort.abort())
  await expect(f.db.syncMessageSearch(abort.signal)).rejects.toThrow()
  const partial = Number(f.sql.prepare('SELECT count(DISTINCT message_id) AS n FROM message_search_chunks').get()!.n)
  expect(partial).toBeGreaterThan(0)
  expect(partial).toBeLessThan(contents.length)
  // Two searches at once must not index a message twice.
  await Promise.all([f.db.syncMessageSearch(), f.db.syncMessageSearch()])
  expect(Number(f.sql.prepare('SELECT count(DISTINCT message_id) AS n FROM message_search_chunks').get()!.n)).toBe(contents.length)
  expect(Number(f.sql.prepare('SELECT count(*) AS n FROM (SELECT 1 FROM message_search_chunks GROUP BY message_id, start HAVING count(*) > 1)').get()!.n)).toBe(0)
  expect(f.counts().chunks).toBe(f.counts().text)
})

it('searches the current project by default and omits the calling conversation and archived ones', async () => {
  const f = await fixture()
  const mine = f.conversation(['shared topic here'])
  const second = f.conversation(['shared topic again'])
  const foreign = f.conversation(['shared topic elsewhere'], f.other.id)
  expect((await f.ids('topic')).sort()).toEqual([...mine.messages, ...second.messages].sort())
  expect(await f.ids('topic', {}, mine.id)).toEqual(second.messages)
  expect(await f.ids('topic', { scope: { kind: 'global' } })).toHaveLength(3)
  expect(await f.ids('topic', { scope: { kind: 'projects', projectIds: [f.other.id] } })).toEqual(foreign.messages)
  f.sql.prepare("UPDATE conversations SET status = 'archived' WHERE id = ?").run(second.id)
  expect(await f.search('topic', {}, mine.id)).toMatchObject({ status: 'no_content' })
  f.sql.prepare("UPDATE conversations SET status = 'active' WHERE id = ?").run(second.id)
  expect(await f.ids('topic', {}, mine.id)).toEqual(second.messages)
  expect(await f.search('absentword', {}, mine.id)).toMatchObject({ status: 'no_match' })
})

it('returns one of each message copied into conversation branches', async () => {
  const f = await fixture()
  const original = f.conversation(['branching detail'])
  const copies = [f.conversation(['branching detail']), f.conversation(['branching detail'])]
  for (const copy of copies) f.sql.prepare("UPDATE messages SET metadata_json = json_object('copiedFromMessageId', ?) WHERE id = ?").run(original.messages[0]!, copy.messages[0]!)
  expect(await f.ids('branching')).toEqual(original.messages)
  // The original is in the calling conversation, so one of its copies stands for it.
  const result = await f.search('branching', {}, original.id)
  expect(result.page.total).toBe(1)
  expect(copies.flatMap(copy => copy.messages)).toContain(result.messages![0]!.message_id)
})

it('pages message-only results, filters by message time, and rejects a cursor after the hits changed', async () => {
  const f = await fixture()
  const early = f.conversation(['paged one', 'paged two', 'paged three'], undefined, '2026-09-01T00:00:00Z')
  f.conversation(['paged late'], undefined, '2026-09-20T00:00:00Z')
  const seen: string[] = []
  let cursor: string | undefined
  do {
    const page = await f.search('paged', { page_size: 3, ...(cursor ? { cursor } : {}) })
    expect(page.page.total).toBe(4)
    seen.push(...page.messages!.map(hit => hit.message_id))
    cursor = page.page.next_cursor
  } while (cursor)
  expect(new Set(seen).size).toBe(4)
  const range = { from: '2026-09-01T09:00:00+09:00', to: '2026-09-02T00:00:00Z' }
  expect((await f.ids('paged', { time_range: range })).sort()).toEqual([...early.messages].sort())
  expect((await f.ids('paged', { time_range: range, time_basis: 'recorded_at' }))).toHaveLength(3)
  expect(await f.search('paged', { time_range: range, time_basis: 'review_generated_at' })).toMatchObject({ status: 'no_match', page: { total: 0 } })
  const first = await f.search('paged', { page_size: 1 })
  f.conversation(['paged newest'])
  await expect(f.search('paged', { page_size: 1, cursor: first.page.next_cursor })).rejects.toThrow('stale_cursor')
})

it('attaches at most ten messages to a default search outside its paging, and none when other types are requested', async () => {
  const f = await fixture()
  f.conversation(Array.from({ length: 12 }, (_, index) => `mixed result ${index}`))
  const result = await f.search('mixed', { object_types: undefined })
  expect(result).toMatchObject({ status: 'ok', page: { total: 0, has_more: false } })
  expect(result.messages).toHaveLength(10)
  expect(await f.search('mixed', { object_types: ['event', 'message'] })).toMatchObject({ status: 'ok' })
  const events = await f.search('mixed', { object_types: ['event'] })
  expect(events.messages).toBeUndefined()
  expect(events.status).toBe('no_content')
})

it('reads a found message and its neighbours by message ID within the requested scope', async () => {
  const f = await fixture()
  const chat = f.conversation(['question text', 'answer 😀 text', 'follow-up'])
  const read = (input: Record<string, unknown>, projectId = f.project.id) => f.db.readStoryGraph('story_graph_read_source', input, projectId)
  const id = chat.messages[1]!
  const whole = read({ message_id: id })
  expect(whole).toMatchObject({ message_id: id, content: 'answer 😀 text', time: '2026-09-01 00:00Z', length: { original_source: 13 }, location: { conversation_id: chat.id } })
  expect(whole).not.toHaveProperty('source_id')
  expect(whole).not.toHaveProperty('differs_from_reviewed_version')
  const context = read({ message_id: id, before: 1, after: 1 }) as { messages: Array<{ message_id: string; anchor: boolean }> }
  expect(context.messages.map(message => message.message_id)).toEqual(chat.messages)
  expect(context.messages.map(message => message.anchor)).toEqual([false, true, false])
  expect(() => read({ message_id: id }, f.other.id)).toThrow('scope_mismatch')
  expect(() => read({ message_id: id, content_kind: 'snapshot' })).toThrow('message_requires_current')
  expect(() => read({ message_id: id, source_reference_id: id })).toThrow('invalid_source')
  expect(() => read({})).toThrow('invalid_source')
  expect(() => read({ source_reference_id: id })).toThrow('pass it as message_id')
  f.sql.prepare("UPDATE messages SET state = 'streaming' WHERE id = ?").run(id)
  expect(read({ message_id: id })).toMatchObject({ error: 'current_source_unavailable' })
  expect(read({ message_id: randomUUID() })).toMatchObject({ error: 'current_source_unavailable' })
})

it('adds the index to an existing database, keeps it on reopen, and rolls back a failed upgrade', async () => {
  const f = await fixture()
  const chat = f.conversation(['migrated message'])
  f.db.close()
  f.sql.exec(`DROP TRIGGER messages_search_delete; DROP INDEX messages_search_current; DROP TABLE message_search; DROP TABLE message_search_chunks;
    CREATE TABLE messages_search_current (blocker TEXT); PRAGMA user_version = 67;`)
  expect(() => new AssistantDatabase(f.path).initialize(f.root)).toThrow()
  expect(f.sql.prepare('PRAGMA user_version').get()!.user_version).toBe(67)
  expect(f.sql.prepare("SELECT name FROM sqlite_schema WHERE name = 'message_search_chunks'").get()).toBeUndefined()
  f.sql.exec('DROP TABLE messages_search_current')
  for (let open = 0; open < 2; open++) {
    const db = new AssistantDatabase(f.path)
    try {
      db.initialize(f.root)
      // The upgrade itself indexes nothing; the first search does, and reopening keeps it.
      expect(searchMessages(f.sql, ['migrated'], {}).length).toBe(open)
      await db.syncMessageSearch()
      expect(searchMessages(f.sql, ['migrated'], {}).map(hit => hit.id)).toEqual(chat.messages)
    } finally { db.close() }
  }
  expect(f.sql.prepare('PRAGMA user_version').get()!.user_version).toBe(ASSISTANT_DATABASE_SCHEMA_VERSION)
})
