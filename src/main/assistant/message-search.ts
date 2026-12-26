import type { DatabaseSync } from 'node:sqlite'
import { setImmediate as yieldTurn } from 'node:timers/promises'

const CHUNK_SIZE = 800
const CHUNK_OVERLAP = 100
const EXCERPT_SIZE = 200
const EXCERPT_STEP = 50
const SYNC_BATCH_MS = 50
const MAX_QUERY_TERMS = 64
export const MESSAGE_SEARCH_LIMIT = 200

/** Matches the partial index below and the messages of supervision_review_current. */
const searchable = "m.role IN ('user', 'assistant') AND m.state IN ('complete', 'error')"

/**
 * Full-text index over original messages. It stores no message text and can be rebuilt from
 * `messages` at any time. role and state are index columns so that filtering never reads
 * the row, whose state column is stored after the message body.
 */
export const messageSearchMigration = `
  CREATE VIRTUAL TABLE IF NOT EXISTS message_search USING fts5(content, content='', contentless_delete=1, tokenize='unicode61');
  CREATE TABLE IF NOT EXISTS message_search_chunks (
    id INTEGER PRIMARY KEY, message_id TEXT NOT NULL, revision TEXT NOT NULL, start INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS message_search_chunks_message ON message_search_chunks(message_id, revision);
  CREATE INDEX IF NOT EXISTS messages_search_current ON messages(id, review_revision, conversation_id, created_at, role, state)
    WHERE role IN ('user', 'assistant') AND state IN ('complete', 'error');
  CREATE TRIGGER IF NOT EXISTS messages_search_delete AFTER DELETE ON messages BEGIN
    DELETE FROM message_search WHERE rowid IN (SELECT id FROM message_search_chunks WHERE message_id = OLD.id);
    DELETE FROM message_search_chunks WHERE message_id = OLD.id;
  END;
`

/** Words split on spaces and punctuation; CJK runs become overlapping pairs, so "回顾调度" matches "回顾" and "调度". */
export function termList(text: string): string[] {
  const terms: string[] = []
  for (const word of text.toLowerCase().split(/[\s\p{P}\p{S}\p{Cc}]+/u)) {
    if (!word) continue
    for (const run of word.split(/(\p{Script=Han}+)/u)) {
      if (!run) continue
      if (/^\p{Script=Han}+$/u.test(run)) {
        const chars = Array.from(run)
        if (chars.length === 1) terms.push(run)
        for (let i = 0; i + 1 < chars.length; i++) terms.push(chars[i]! + chars[i + 1]!)
      } else if (run.length >= 2 || /\d/.test(run)) terms.push(run)
    }
  }
  return terms
}

/**
 * Index messages whose current revision is not indexed yet. The first build and later updates
 * take the same path; an interrupted run continues with whatever is still missing.
 */
export async function syncMessageSearch(db: DatabaseSync, signal?: AbortSignal): Promise<void> {
  const pending = db.prepare(`SELECT m.id FROM messages m INDEXED BY messages_search_current WHERE ${searchable}
    AND NOT EXISTS (SELECT 1 FROM message_search_chunks c WHERE c.message_id = m.id AND c.revision = m.review_revision)`).all()
  if (!pending.length) return
  // Messages can change between batches, so each one is read again inside its transaction.
  const read = db.prepare(`SELECT m.content, m.review_revision AS revision FROM messages m WHERE m.id = ? AND ${searchable}
    AND NOT EXISTS (SELECT 1 FROM message_search_chunks c WHERE c.message_id = m.id AND c.revision = m.review_revision)`)
  const removeText = db.prepare('DELETE FROM message_search WHERE rowid IN (SELECT id FROM message_search_chunks WHERE message_id = ?)')
  const removeChunks = db.prepare('DELETE FROM message_search_chunks WHERE message_id = ?')
  const insertChunk = db.prepare('INSERT INTO message_search_chunks (message_id, revision, start) VALUES (?, ?, ?)')
  const insertText = db.prepare('INSERT INTO message_search (rowid, content) VALUES (?, ?)')
  for (let index = 0; index < pending.length;) {
    signal?.throwIfAborted()
    const deadline = performance.now() + SYNC_BATCH_MS
    db.exec('BEGIN IMMEDIATE')
    try {
      do {
        const id = String(pending[index++]!.id)
        const message = read.get(id)
        if (!message) continue
        removeText.run(id)
        removeChunks.run(id)
        const text = Array.from(String(message.content))
        // An empty message still gets one row, so it does not stay pending.
        let start = 0
        do {
          const chunk = insertChunk.run(id, String(message.revision), start)
          insertText.run(chunk.lastInsertRowid, termList(text.slice(start, start + CHUNK_SIZE).join('')).join(' '))
          start += CHUNK_SIZE - CHUNK_OVERLAP
        } while (start + CHUNK_OVERLAP < text.length)
      } while (index < pending.length && performance.now() < deadline)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    await yieldTurn()
  }
}

export type MessageSearchScope = {
  /** Undefined searches every active project. */
  projectIds?: string[]
  excludeConversationId?: string
  /** Inclusive UTC ISO bounds on the message time. */
  from?: string
  to?: string
}
export type MessageHit = { id: string; start: number }

const inScope = `${searchable} AND v.status = 'active' AND p.status = 'active'
  AND (? IS NULL OR p.id IN (SELECT value FROM json_each(?))) AND (? IS NULL OR v.id <> ?)`
const scopeValues = (scope: MessageSearchScope): Array<string | null> => {
  const projects = scope.projectIds ? JSON.stringify(scope.projectIds) : null
  const conversation = scope.excludeConversationId ?? null
  return [projects, projects ?? '[]', conversation, conversation]
}

/** Whether the scope holds any message, matching or not. */
export function hasSearchableMessages(db: DatabaseSync, scope: MessageSearchScope): boolean {
  return Boolean(db.prepare(`SELECT 1 FROM projects p JOIN conversations v ON v.project_id = p.id JOIN messages m ON m.conversation_id = v.id
    WHERE ${inScope} LIMIT 1`).get(...scopeValues(scope)))
}

/** Best matching messages, most relevant first. Each message is ranked by its best chunk. */
export function searchMessages(db: DatabaseSync, terms: string[], scope: MessageSearchScope): MessageHit[] {
  const match = terms.filter(term => /[\p{L}\p{N}]/u.test(term)).slice(0, MAX_QUERY_TERMS).map(term => `"${term}"`).join(' OR ')
  if (!match) return []
  // SQLite returns c.start from the row that holds MIN(score); bm25 is lower for better matches.
  const rows = db.prepare(`WITH matched AS MATERIALIZED (
      SELECT rowid AS id, bm25(message_search) AS score FROM message_search WHERE message_search MATCH ?)
    SELECT c.message_id AS id, c.start, MIN(h.score) AS score FROM matched h
      CROSS JOIN message_search_chunks c ON c.id = h.id
      CROSS JOIN messages m INDEXED BY messages_search_current ON m.id = c.message_id AND m.review_revision = c.revision
      JOIN conversations v ON v.id = m.conversation_id JOIN projects p ON p.id = v.project_id
    WHERE ${inScope} AND (? IS NULL OR m.created_at >= ?) AND (? IS NULL OR m.created_at <= ?)
    GROUP BY c.message_id ORDER BY score, c.message_id LIMIT ${MESSAGE_SEARCH_LIMIT}`)
    .all(match, ...scopeValues(scope), scope.from ?? null, scope.from ?? null, scope.to ?? null, scope.to ?? null)
  // Editing a message branches the conversation and copies earlier messages; keep one of each.
  const copiedFrom = db.prepare("SELECT json_extract(metadata_json, '$.copiedFromMessageId') AS id FROM messages WHERE id = ?")
  const ids = new Set(rows.map(row => String(row.id)))
  const seen = new Set<string>()
  return rows.filter(row => {
    const original = copiedFrom.get(String(row.id))?.id
    if (typeof original !== 'string') return true
    if (ids.has(original) || seen.has(original)) return false
    seen.add(original)
    return true
  }).map(row => ({ id: String(row.id), start: Number(row.start) }))
}

/** Details of one hit, or undefined when the message was deleted meanwhile. */
export function readMessageHit(db: DatabaseSync, hit: MessageHit, terms: string[]) {
  const row = db.prepare(`SELECT m.role, m.created_at, v.id AS conversation_id, v.title AS conversation, p.name AS project,
      substr(m.content, ?, ${CHUNK_SIZE}) AS chunk, length(m.content) AS length
    FROM messages m JOIN conversations v ON v.id = m.conversation_id JOIN projects p ON p.id = v.project_id WHERE m.id = ?`)
    .get(hit.start + 1, hit.id)
  if (!row) return undefined
  const chunk = Array.from(String(row.chunk))
  // Show the window that contains the most different query words.
  let best = 0
  let most = -1
  for (let start = 0; start === 0 || start + EXCERPT_SIZE - EXCERPT_STEP < chunk.length; start += EXCERPT_STEP) {
    const text = chunk.slice(start, start + EXCERPT_SIZE).join('').toLowerCase()
    const count = terms.filter(term => text.includes(term)).length
    if (count > most) { best = start; most = count }
  }
  const from = hit.start + best
  const excerpt = chunk.slice(best, best + EXCERPT_SIZE).join('')
  return {
    role: String(row.role), createdAt: String(row.created_at), conversationId: String(row.conversation_id),
    conversation: String(row.conversation), project: String(row.project),
    excerpt: `${from > 0 ? '…' : ''}${excerpt}${from + EXCERPT_SIZE < Number(row.length) ? '…' : ''}`
  }
}
