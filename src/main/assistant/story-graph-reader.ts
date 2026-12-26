import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import type { HeartbeatScope } from '../../shared/assistant-contracts'
import { storyGraphContextSchema, storyGraphSearchSchema, storyGraphSourceSchema, type StoryGraphToolName } from '../../shared/story-graph-tools'
import type { SupervisionEvidence, SupervisionSummaryOutput } from '../../shared/supervision-contracts'
import type { SupervisionExperience } from '../../shared/supervision-story-contracts'
import { hasSearchableMessages, readMessageHit, searchMessages, termList, type MessageHit, type MessageSearchScope } from './message-search'
import { SupervisionExperienceStore } from './supervision-experiences'
import { SupervisionStoryStore } from './supervision-stories'

type Row = Record<string, unknown>
type Fact = {
  object_ref: { type: string; id: string }
  result_id: string | null
  scope: HeartbeatScope
  event_time: string | null
  review_generated_at: string | null
  recorded_at: string | null
  confirmation_state: string
  validity: 'unknown'
  source_reference_ids: string[]
  data: Row
}
/** Upper bound on projected objects per read (PERF-15). Normal scopes are far below it. */
export const STORY_GRAPH_MAX_FACTS = 50_000
const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const cursorSchema = z.object({ key: z.string(), revision: z.string(), index: z.number().int().nonnegative(), offset: z.number().int().nonnegative() }).strict()
const normalizeScope = (scope: HeartbeatScope): HeartbeatScope => scope.kind === 'global' ? scope : { kind: 'projects', projectIds: [...new Set(scope.projectIds)].sort() }
const timestamp = (value: unknown): string | null => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null
const bounded = (output: Row): Row => {
  if (Buffer.byteLength(JSON.stringify(output)) > 100_000) throw new Error('response_too_large: retry with a smaller page_size')
  return output
}

/** Different search words of a query, split exactly like the message index. */
export const queryTerms = (query: string): string[] => [...new Set(termList(query))]

// This is a projection of existing storage, not a second graph or a historical state store.
export function readStoryGraph(db: DatabaseSync, name: StoryGraphToolName, input: unknown, projectId?: string, signal?: AbortSignal,
  conversationId?: string, maxFacts = STORY_GRAPH_MAX_FACTS): Record<string, unknown> {
  signal?.throwIfAborted()
  if (input && typeof input === 'object' && ('as_of' in input || ('mode' in input && input.mode === 'as_of'))) throw new Error('unsupported_mode: as_of is not supported')
  const args = name === 'story_graph_search' ? storyGraphSearchSchema.parse(input)
    : name === 'story_graph_get_context' ? storyGraphContextSchema.parse(input) : storyGraphSourceSchema.parse(input)
  const requested = args.scope ?? (projectId ? { kind: 'projects' as const, projectIds: [projectId] } : undefined)
  if (!requested) throw new Error('scope_required: no current project; specify scope explicitly')
  const scope = normalizeScope(requested)
  if (scope.kind === 'projects') for (const id of scope.projectIds) {
    if (!db.prepare("SELECT id FROM projects WHERE id = ? AND status = 'active'").get(id)) throw new Error('scope_unavailable: project does not exist or is inactive')
  }
  const base = { scope: args.scope ? scope : { current_project: true, ...scope } }
  const key = digest({ name, ...args, scope, cursor: undefined })
  let cursor: z.infer<typeof cursorSchema> | undefined
  if (args.cursor) {
    try { cursor = cursorSchema.parse(JSON.parse(Buffer.from(args.cursor, 'base64url').toString('utf8'))) }
    catch { throw new Error('invalid_cursor') }
    if (cursor.key !== key) throw new Error('invalid_cursor: repeat the original filters and page sizes')
  }
  const page = (revision: string, index: number, offset: number, more: boolean, _count: number, total: number) => ({
    total, has_more: more,
    ...(more ? { next_cursor: Buffer.from(JSON.stringify({ key, revision, index, offset })).toString('base64url') } : {})
  })
  const checkRevision = (revision: string): void => { if (cursor && cursor.revision !== revision) throw new Error('stale_cursor: stored evidence changed; restart the query') }
  const sameScope = (value: unknown): boolean => JSON.stringify(normalizeScope(JSON.parse(String(value)))) === JSON.stringify(scope)
  if (name === 'story_graph_read_source') {
    const sourceArgs = storyGraphSourceSchema.parse(input)
    const withContext = sourceArgs.before > 0 || sourceArgs.after > 0
    if (withContext && sourceArgs.content_kind !== 'current') throw new Error('context_requires_current: before/after require content_kind=current')
    const { source_reference_id: sourceId, message_id: messageId } = sourceArgs
    if ((sourceId === undefined) === (messageId === undefined)) throw new Error('invalid_source: pass exactly one of source_reference_id and message_id')
    if (messageId !== undefined && sourceArgs.content_kind !== 'current') throw new Error('message_requires_current: message_id supports only content_kind=current')
    // A message has no saved fragment: describe the live record in the shape of a stored source.
    const source = messageId !== undefined
      ? db.prepare(`SELECT 'conversation' AS source_type, occurred AS occurred_at, locator AS locator_json, 'available' AS availability
        FROM supervision_review_current WHERE type = 'conversation' AND record_id = ?`).get(messageId)
      : db.prepare(`SELECT s.*, sr.scope_json, r.created_at AS generated_at FROM supervision_sources s
      JOIN supervision_results r ON r.id = s.result_id JOIN supervision_runs sr ON sr.id = r.run_id WHERE s.id = ?`).get(sourceId!)
    if (!source && messageId !== undefined) return { ...base, error: 'current_source_unavailable', original_source_availability: 'unavailable' }
    if (!source) {
      const id = sourceId!
      if (db.prepare('SELECT id FROM messages WHERE id = ?').get(id)) throw new Error(`source_not_found: ${id} is a message; pass it as message_id`)
      const kind = db.prepare('SELECT id FROM supervision_events WHERE id = ?').get(id) ? 'an event'
        : db.prepare('SELECT id FROM supervision_stories WHERE id = ?').get(id) ? 'a story'
          : db.prepare('SELECT id FROM supervision_experiences WHERE id = ?').get(id) ? 'an experience' : undefined
      throw new Error(kind ? `source_not_found: ${id} is ${kind}; pass one of the source_ids listed on an event`
        : 'source_not_found: pass a source id from an event\'s source_ids')
    }
    const locator = source.locator_json ? JSON.parse(String(source.locator_json)) as Row : {}
    // Sources belong to the shared timeline: readable from the run's scope, from global,
    // or from a project scope containing the source's own project.
    const inScope = scope.kind === 'global' || (messageId === undefined && sameScope(source.scope_json))
      || (typeof locator.projectId === 'string' && scope.projectIds.includes(locator.projectId))
    if (!inScope) throw new Error('scope_mismatch')
    if (withContext && source.source_type !== 'conversation') throw new Error('context_requires_conversation: before/after apply only to conversation messages')
    const version = typeof locator.revision === 'string' ? locator.revision : 'unknown'
    if (sourceArgs.content_kind === 'version' && !sourceArgs.source_version) throw new Error('source_version_required')
    let body = String(source.content)
    let returnedVersion = version
    let location = locator
    let originalLength: unknown = source.source_type === 'knowledge' ? 'unknown' : locator.length ?? 'unknown'
    if (sourceArgs.content_kind !== 'snapshot') {
      // Resolve only an exact saved locator. Never replace a missing historical original with a snapshot.
      const sourceKey = typeof locator.source === 'string' ? locator.source
        : source.source_type === 'conversation' && typeof locator.messageId === 'string' ? `message:${locator.messageId}`
          : source.source_type === 'task' ? `task:${source.source_id}` : ''
      const kind = sourceKey.slice(0, sourceKey.indexOf(':'))
      const key = sourceKey.slice(sourceKey.indexOf(':') + 1)
      const separator = key.lastIndexOf(':')
      const current = sourceKey ? db.prepare(`SELECT body, locator, project_id, context
        FROM supervision_review_current WHERE record_id = ? AND reference_index = ? AND type = ?`).get(
          kind === 'knowledge' ? key.slice(0, separator) : key,
          kind === 'knowledge' ? Number(key.slice(separator + 1)) : 0,
          kind === 'message' ? 'conversation' : kind) : undefined
      if (current && scope.kind === 'projects' && !scope.projectIds.includes(String(current.project_id))) throw new Error('scope_mismatch: source moved out of the requested scope')
      const currentRevision = current ? createHash('sha256').update(String(current.context)).digest('hex') : undefined
      if (!current || (sourceArgs.content_kind === 'version' && currentRevision !== sourceArgs.source_version)) {
        return { ...base, error: sourceArgs.content_kind === 'version' ? 'historical_version_unavailable' : 'current_source_unavailable',
          original_source_availability: current ? 'available' : 'unavailable', available_content_kinds: current ? ['snapshot', 'current'] : ['snapshot'] }
      }
      body = String(current.body)
      returnedVersion = currentRevision!
      location = JSON.parse(String(current.locator)) as Row
      originalLength = source.source_type === 'knowledge' ? 'unknown' : Array.from(body).length
    }
    if (withContext) {
      const columns = 'record_id, body, locator, occurred, context, title, sequence'
      const previous = db.prepare(`SELECT ${columns} FROM supervision_review_current
        WHERE type = 'conversation' AND conversation_id = ? AND sequence < ? ORDER BY sequence DESC LIMIT ?`)
        .all(location.conversationId as string, location.sequence as number, sourceArgs.before).reverse()
      const following = db.prepare(`SELECT ${columns} FROM supervision_review_current
        WHERE type = 'conversation' AND conversation_id = ? AND sequence > ? ORDER BY sequence ASC LIMIT ?`)
        .all(location.conversationId as string, location.sequence as number, sourceArgs.after)
      const anchor = db.prepare(`SELECT ${columns} FROM supervision_review_current WHERE type = 'conversation' AND record_id = ?`)
        .get(location.messageId as string)!
      const messages = [...previous, anchor, ...following]
      const revision = digest(messages)
      checkRevision(revision)
      let index = cursor?.index ?? 0
      let offset = cursor?.offset ?? 0
      if (index >= messages.length) throw new Error('invalid_cursor')
      let budget = sourceArgs.page_size
      const output: Row[] = []
      while (index < messages.length && budget > 0) {
        signal?.throwIfAborted()
        const message = messages[index]!
        const text = Array.from(String(message.body))
        if (offset > text.length) throw new Error('invalid_cursor')
        const end = Math.min(text.length, offset + budget)
        const messageLocation = JSON.parse(String(message.locator)) as Row
        output.push({ message_id: message.record_id, role: messageLocation.role, time: shortTime(message.occurred),
          anchor: message.record_id === location.messageId, content: text.slice(offset, end).join(''),
          position: { start: offset, end, total: text.length } })
        budget -= end - offset
        if (end < text.length) { offset = end; break }
        index++; offset = 0
      }
      return bounded({ ...base, ...(messageId === undefined ? { source_id: source.id } : { message_id: messageId }), content_kind: 'current',
        conversation: { id: location.conversationId, title: anchor.title, project_id: location.projectId },
        ...(version !== 'unknown' && returnedVersion !== version ? { differs_from_reviewed_version: true } : {}),
        messages: output, page: page(revision, index, offset, index < messages.length, output.length, messages.length) })
    }
    const content = Array.from(body)
    const revision = digest({ source, body, returnedVersion, location })
    checkRevision(revision)
    const start = cursor?.offset ?? 0
    if (start > content.length) throw new Error('invalid_cursor')
    const end = Math.min(content.length, start + sourceArgs.page_size)
    signal?.throwIfAborted()
    const where: Row = {}
    for (const [from, to] of [['conversationId', 'conversation_id'], ['messageId', 'message_id'], ['projectId', 'project_id'], ['role', 'role'],
      ['sequence', 'sequence'], ['libraryId', 'library_id'], ['documentId', 'document_id'], ['chunkId', 'chunk_id'], ['title', 'title']] as const) {
      if (location[from] !== undefined && location[from] !== null) where[to] = location[from]
    }
    const more = end < content.length
    return bounded({ ...base, ...(messageId === undefined ? { source_id: source.id } : { message_id: messageId }), source_type: source.source_type, content_kind: sourceArgs.content_kind,
      time: shortTime(source.occurred_at), location: where, availability: source.availability,
      ...(sourceArgs.content_kind === 'snapshot' ? { note: 'Saved fragment as reviewed; use content_kind=current for the live record.' } : {}),
      source_version: returnedVersion,
      ...(version !== 'unknown' && returnedVersion !== version ? { differs_from_reviewed_version: true } : {}),
      length: { ...(messageId === undefined ? { saved_fragment: Array.from(String(source.content)).length, reviewed_source: locator.length ?? 'unknown' } : {}),
        original_source: originalLength,
        ...(typeof locator.start === 'number' ? { fragment_start: locator.start, fragment_end: locator.end } : {}) },
      content: content.slice(start, end).join(''), position: { start, end, total: content.length },
      ...(more ? { page: page(revision, 0, end, more, end - start, content.length) } : {}) })
  }
  const search = name === 'story_graph_search' ? storyGraphSearchSchema.parse(input) : undefined
  // Messages have no review time, so filtering by it leaves none.
  const messageScope: MessageSearchScope | undefined = search && (!search.object_types || search.object_types.includes('message'))
    && !(search.time_range && search.time_basis === 'review_generated_at')
    ? { projectIds: scope.kind === 'projects' ? scope.projectIds : undefined, excludeConversationId: conversationId,
        from: timestamp(search.time_range?.from) ?? undefined, to: timestamp(search.time_range?.to) ?? undefined } : undefined
  const messageCards = (hits: MessageHit[], words: string[]): Row[] => hits.flatMap(hit => {
    const message = readMessageHit(db, hit, words)
    return message ? [{ message_id: hit.id, role: message.role, time: shortTime(message.createdAt), conversation: message.conversation,
      conversation_id: message.conversationId, project: message.project, excerpt: message.excerpt }] : []
  })
  const noContentHint = 'Nothing to search in this scope yet. Do not search again; continue from the current conversation.'
  const noMatchHint = 'Nothing matched. Try one or two different keywords at most, then continue from the current conversation.'
  if (search?.object_types?.every(type => type === 'message')) {
    // Original messages alone need none of the graph projection below.
    const words = queryTerms(search.query)
    const hits = messageScope ? searchMessages(db, words, messageScope) : []
    const revision = digest(hits.map(hit => hit.id))
    checkRevision(revision)
    const from = cursor?.index ?? 0
    if (from > hits.length) throw new Error('invalid_cursor')
    const next = Math.min(hits.length, from + search.page_size)
    const messages = messageCards(hits.slice(from, next), words)
    const status = hits.length ? 'ok' : messageScope && !hasSearchableMessages(db, messageScope) ? 'no_content' : 'no_match'
    return bounded({ status, ...base,
      ...(search.time_range ? { time_range: { from: timestamp(search.time_range.from), to: timestamp(search.time_range.to), basis: search.time_basis } } : {}),
      ...(status === 'ok' ? {} : { hint: status === 'no_content' ? noContentHint : noMatchHint }),
      ...(messages.length ? { messages } : {}), page: page(revision, next, 0, next < hits.length, messages.length, hits.length) })
  }
  const facts: Fact[] = []
  const results = new Map<string, Row>()
  // SQL prefilter on the scope kind and project membership (a superset of exact
  // matches); the exact normalized comparison still runs in JS.
  const stories = db.prepare(`SELECT * FROM story_lines
    WHERE json_extract(scope_json, '$.kind') = ?
      AND (? IS NULL OR NOT EXISTS (SELECT 1 FROM json_each(?) requested
        WHERE requested.value NOT IN (SELECT value FROM json_each(story_lines.scope_json, '$.projectIds'))))
    ORDER BY id`).all(scope.kind, scope.kind === 'projects' ? 1 : null, scope.kind === 'projects' ? JSON.stringify(scope.projectIds) : '[]')
    .filter(row => sameScope(row.scope_json))
  const add = (type: string, data: Row, result?: Row, sources?: string[]): void => {
    // Bound the in-memory projection; a scope this large must be narrowed rather than truncated,
    // since a partial projection would yield misleading revisions and cursors.
    if (facts.length >= maxFacts) throw new Error(`scan_limit_exceeded: more than ${maxFacts} stored objects in scope; narrow the scope`)
    facts.push({ object_ref: { type, id: String(data.id) }, result_id: result ? String(result.id) : null, scope,
      event_time: type === 'event' ? timestamp(data.occurred_at) : null,
      review_generated_at: result ? timestamp(result.created_at) : null,
      recorded_at: result ? timestamp(result.created_at) : type === 'story_line' ? timestamp(data.created_at) : null,
      confirmation_state: String(data.confirmation_state ?? 'automatic'), validity: 'unknown',
      source_reference_ids: sources ?? (data.source_reference_ids_json ? JSON.parse(String(data.source_reference_ids_json)) : []), data })
  }
  for (const story of stories) {
    signal?.throwIfAborted()
    add('story_line', story)
    for (const row of db.prepare(`SELECT r.*, sr.time_range_json FROM supervision_results r JOIN supervision_runs sr ON sr.id = r.run_id WHERE sr.scope_json = ? ORDER BY r.id`).all(String(story.scope_json))) {
      if (results.has(String(row.id))) continue
      results.set(String(row.id), row)
      const { graph_snapshot_json, ...summary } = row
      add('summary', summary, row)
      const snapshot = JSON.parse(String(graph_snapshot_json)) as { entities: Row[]; relations: Row[] }
      for (const entity of snapshot.entities) add('entity', entity, row)
      for (const relation of snapshot.relations) add('relation', relation, row)
      const sources = db.prepare('SELECT * FROM supervision_sources WHERE result_id = ? ORDER BY id').all(String(row.id))
      for (const source of sources) add('source_reference', source, row, [String(source.id)])
      for (const change of db.prepare('SELECT * FROM supervision_entity_changes WHERE result_id = ? ORDER BY id').all(String(row.id))) add('entity_change', change, row)
      // Look sources up by identity: comparing every leaf's evidence with every source is quadratic.
      const sourceKey = (type: unknown, id: unknown, locator: unknown) => JSON.stringify([type, id, locator])
      const sourcesByKey = new Map<string, Row[]>()
      for (const source of sources) {
        const key = sourceKey(source.source_type, source.source_id, source.locator_json)
        const same = sourcesByKey.get(key)
        if (same) same.push(source)
        else sourcesByKey.set(key, [source])
      }
      // Full successful leaves retain descriptions that the navigation summary and identity projection can omit.
      for (const leaf of db.prepare('SELECT id, output_json, evidence_json FROM supervision_review_batches WHERE run_id = ? ORDER BY id').all(String(row.run_id))) {
        const output = JSON.parse(String(leaf.output_json)) as SupervisionSummaryOutput
        const evidence = JSON.parse(String(leaf.evidence_json)) as SupervisionEvidence[]
        const refs = new Map(evidence.map(item => [item.id, (sourcesByKey.get(sourceKey(item.sourceType, item.sourceId, item.locator ? JSON.stringify(item.locator) : null)) ?? [])
          .filter(source => source.content === item.content).map(source => String(source.id))]))
        const references = (ids: string[]) => [...new Set(ids.flatMap(id => refs.get(id) ?? []))]
        add('summary', { id: `leaf:${leaf.id}`, summary: output.summary, change_digest: output.changeDigest,
          open_items: output.openItems, content_kind: 'successful_leaf' }, row, references(evidence.map(item => item.id)))
        // Persisted IDs are explicit identity evidence; local model IDs are namespaced to the saved leaf.
        for (const entity of output.entities) add('entity', { id: `leaf:${leaf.id}:${entity.id}`,
          canonical_label: entity.label, description: entity.description, persisted_entity_id: entity.persistedId ?? null,
          content_kind: 'successful_leaf', leaf_id: leaf.id }, row, references(entity.sourceReferenceIds))
        for (const relation of output.relations) add('relation', { id: `leaf:${leaf.id}:${digest(relation)}`,
          from_entity_id: `leaf:${leaf.id}:${relation.fromEntityId}`, to_entity_id: `leaf:${leaf.id}:${relation.toEntityId}`,
          relation_type: relation.relationType, reason: relation.reason, content_kind: 'successful_leaf' }, row, references(relation.sourceReferenceIds))
      }
    }
    for (const entity of db.prepare('SELECT * FROM supervision_entities WHERE story_line_id = ? ORDER BY id').all(String(story.id))) add('entity', entity)
    for (const relation of db.prepare('SELECT * FROM supervision_relations WHERE story_line_id = ? ORDER BY id').all(String(story.id))) add('relation', relation)
  }
  // Events come from the one shared timeline: current events of the requested projects,
  // whichever scope's review extracted them. Re-extracted, superseded events are omitted.
  const projects = scope.kind === 'projects' ? JSON.stringify(scope.projectIds) : null
  const storyIds = JSON.stringify(stories.map(story => String(story.id)))
  const eventSources = db.prepare('SELECT source_id FROM supervision_event_sources WHERE event_id = ? ORDER BY source_id')
  const eventEntities = db.prepare('SELECT entity_id FROM supervision_event_entities WHERE event_id = ? ORDER BY entity_id')
  // Other scopes' results, once each and without their large snapshots: thousands of events share a few results.
  const resultTimes = new Map(db.prepare('SELECT id, created_at FROM supervision_results').all().map(row => [String(row.id), row]))
  for (const event of db.prepare(`SELECT * FROM supervision_events WHERE superseded_by IS NULL
      AND (? IS NULL OR project_id IN (SELECT value FROM json_each(?))
        OR (COALESCE(project_id, '') = '' AND story_line_id IN (SELECT value FROM json_each(?)))) ORDER BY id`).all(projects, projects, storyIds)) {
    signal?.throwIfAborted()
    const sources = eventSources.all(String(event.id)).map(row => String(row.source_id))
    const entities = eventEntities.all(String(event.id)).map(row => String(row.entity_id))
    const result = results.get(String(event.result_id)) ?? resultTimes.get(String(event.result_id))
    add('event', { ...event, entity_ids: entities }, result, sources)
  }
  // Long-lived stories and experiences of the shared timeline (storyline model). Stories follow the
  // requested projects; experiences are global and kept when formed or applied in a requested project.
  const storyList = new SupervisionStoryStore(db).list(scope)
  for (const story of storyList) {
    signal?.throwIfAborted()
    const { events, ...rest } = story
    // A feature's own events plus those of its threads; a cross story's linked events.
    const own = events.filter(event => event.primary || story.level === 'cross').map(event => event.id)
    const threads = storyList.filter(child => child.parentId === story.id).flatMap(child => child.events.filter(event => event.primary).map(event => event.id))
    add('story', { ...rest, event_ids: [...new Set([...own, ...threads])], thread_ids: storyList.filter(child => child.parentId === story.id).map(child => child.id), event_count: own.length + threads.length },
      undefined, [])
    const fact = facts[facts.length - 1]!
    fact.event_time = timestamp(story.startedAt)
    fact.confirmation_state = story.userEdited ? 'user_edited' : 'automatic'
  }
  for (const experience of new SupervisionExperienceStore(db).list(scope.kind === 'projects' ? scope.projectIds : undefined)) {
    signal?.throwIfAborted()
    add('experience', { ...experience, event_ids: experience.events.map(event => event.id) }, undefined, [])
    const fact = facts[facts.length - 1]!
    fact.event_time = timestamp(experience.events.find(event => event.role === 'formed')?.at)
    fact.confirmation_state = experience.userEdited ? 'user_edited' : 'automatic'
  }
  const revision = digest(facts)
  checkRevision(revision)
  const timed = args as z.infer<typeof storyGraphSearchSchema>
  const matchesTime = (fact: Fact): boolean => !timed.time_range || Boolean(fact[timed.time_basis] &&
    Date.parse(fact[timed.time_basis]!) >= Date.parse(timed.time_range.from) && Date.parse(fact[timed.time_basis]!) <= Date.parse(timed.time_range.to))
  const query = 'query' in args ? args.query.toLowerCase() : ''
  // Agents phrase queries as several words ("监督者回顾调度", "review pause 300s"), so match terms, not the whole string.
  const terms = queryTerms(query)
  const textOf = new Map<Fact, string>()
  const lower = (fact: Fact) => { let text = textOf.get(fact); if (text === undefined) { text = JSON.stringify(fact.data).toLowerCase(); textOf.set(fact, text) } return text }
  const hits = (text: string) => terms.filter(term => text.includes(term)).length
  // A fact matches the whole query, or at least half its terms (and at least one).
  const matches = (fact: Fact) => { const text = lower(fact); return text.includes(query) || hits(text) >= Math.max(1, Math.ceil(terms.length / 2)) }

  // Readable projection: what an Agent needs to understand an object, not its storage record.
  const eventStory = new Map<string, { id: string; name: string }>()
  for (const story of storyList) for (const event of story.events) if (event.primary && story.level !== 'cross') eventStory.set(event.id, { id: story.id, name: story.name })
  const storyName = new Map(storyList.map(story => [story.id, story.name]))
  const decisions = new Map<string, Array<{ id: string; time: string; title: string }>>()
  for (const fact of facts) {
    if (fact.object_ref.type !== 'event' || !['decision', 'milestone'].includes(String(fact.data.event_type)) || !fact.event_time) continue
    const story = eventStory.get(fact.object_ref.id)
    if (!story) continue
    decisions.set(story.id, [...(decisions.get(story.id) ?? []), { id: fact.object_ref.id, time: fact.event_time, title: String(fact.data.title) }])
  }
  const fieldLimit = 'content_page_size' in args ? args.content_page_size : 280
  const clip = (value: unknown, limit = fieldLimit): string | undefined => {
    if (typeof value !== 'string' || !value) return undefined
    const chars = Array.from(value)
    return chars.length <= limit ? value : `${chars.slice(0, limit).join('')}… [${chars.length - limit} more characters${name === 'story_graph_search' ? '; read with story_graph_get_context' : '; read the sources for the full text'}]`
  }
  const compact = (row: Row): Row => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined && value !== null && value !== ''
    && !(Array.isArray(value) && value.length === 0) && value !== false))
  const card = (fact: Fact): Row => {
    const d = fact.data
    const edited = fact.confirmation_state === 'user_edited' || fact.confirmation_state === 'confirmed' ? true : undefined
    switch (fact.object_ref.type) {
      case 'story': return compact({ type: 'story', id: d.id, name: d.name, level: d.level, project: d.projectName, parent: storyName.get(String(d.parentId)),
        state: d.state, from: shortTime(d.startedAt), to: shortTime(d.endedAt), events: d.event_count, description: clip(d.description), user_edited: edited })
      case 'experience': {
        const events = (d.events as SupervisionExperience['events'])
        const stories = (role: string) => [...new Set(events.filter(event => event.role === role).map(event => event.storyName).filter(Boolean))]
        return compact({ type: 'experience', id: d.id, statement: d.statement, when: clip(d.conditions), not_when: clip(d.boundaries),
          formed_in: stories('formed'), applied_in: stories('applied'), formed_at: shortTime(fact.event_time), user_edited: edited })
      }
      case 'event': {
        const story = eventStory.get(String(d.id))
        return compact({ type: 'event', id: d.id, kind: d.event_type, time: shortTime(d.occurred_at), title: d.title, description: clip(d.description),
          story: story?.name, story_id: story?.id, source_ids: fact.source_reference_ids, user_edited: edited })
      }
      case 'entity': return compact({ type: 'entity', id: d.id, label: d.canonical_label, description: clip(d.description), user_edited: edited })
      case 'relation': return compact({ type: 'relation', id: d.id, from: d.from_entity_id, to: d.to_entity_id, relation: d.relation_type, reason: clip(d.reason) })
      case 'entity_change': return compact({ type: 'entity_change', id: d.id, entity_id: d.entity_id, change: d.change_type, description: clip(d.description) })
      case 'summary': return compact({ type: 'summary', id: d.id, generated: shortTime(fact.review_generated_at), summary: clip(d.summary),
        changes: clip(d.change_digest), open_items: Array.isArray(d.open_items) ? d.open_items : typeof d.open_items_json === 'string' ? JSON.parse(d.open_items_json) : undefined,
        source_ids: fact.source_reference_ids })
      case 'story_line': return compact({ type: 'story_line', id: d.id, title: d.title })
      default: return compact({ type: 'source', id: d.id, source_type: d.source_type, title: d.title, time: shortTime(d.occurred_at), excerpt: clip(d.content, 200) })
    }
  }
  const group = (cards: Row[]): Row => {
    const out: Record<string, Row[]> = {}
    const keys: Record<string, string> = { story: 'stories', experience: 'experiences', event: 'events', entity: 'entities', relation: 'relations',
      entity_change: 'entity_changes', summary: 'summaries', story_line: 'story_lines', source: 'sources' }
    const key = (type: unknown) => keys[String(type)] ?? 'other'
    for (const item of cards) (out[key(item.type)] ??= []).push(item)
    return out
  }
  const timeOrder = (descending: boolean) => (a: Fact, b: Fact) => {
    if (!a.event_time || !b.event_time) return a.event_time ? -1 : b.event_time ? 1 : 0
    return descending ? b.event_time.localeCompare(a.event_time) : a.event_time.localeCompare(b.event_time)
  }
  const stable = (a: Fact, b: Fact) => a.object_ref.type.localeCompare(b.object_ref.type) || a.object_ref.id.localeCompare(b.object_ref.id) || (a.result_id ?? '').localeCompare(b.result_id ?? '')
  // One card per object: snapshot copies of the same entity in several results collapse to the first.
  const unique = (list: Fact[]) => { const seen = new Set<string>(); return list.filter(fact => { const id = `${fact.object_ref.type}:${fact.object_ref.id}`; if (seen.has(id)) return false; seen.add(id); return true }) }
  const index = cursor?.index ?? 0
  const take = (list: Fact[], size: number) => {
    if (index > list.length) throw new Error('invalid_cursor')
    const slice = list.slice(index, index + size)
    signal?.throwIfAborted()
    return { cards: slice.map(card), more: index + slice.length < list.length, next: index + slice.length }
  }
  const timeNote = timed.time_range ? { time_range: { from: timestamp(timed.time_range.from), to: timestamp(timed.time_range.to), basis: timed.time_basis } } : {}

  if (search) {
    // Default: the objects an Agent works with. Review summaries and per-batch copies stay available on request.
    const types: string[] = search.object_types ?? ['story', 'experience', 'event', 'entity']
    const typeRank = (type: string) => type === 'story' ? 0 : type === 'experience' ? 1 : 2
    const score = (fact: Fact): number => Object.entries(fact.data).reduce((sum, [field, value]) => {
      const text = JSON.stringify(value).toLowerCase()
      const weight = ['title', 'canonical_label', 'summary', 'name', 'statement'].includes(field) ? 3 : 1
      return sum + (text.includes(query) ? weight * (terms.length + 1) : 0) + hits(text) * weight
    }, 0)
    let selected = facts.filter(fact => types.includes(fact.object_ref.type)
      && (search.object_types || fact.data.content_kind !== 'successful_leaf') && matches(fact))
    const unknownExcluded = timed.time_range ? selected.filter(fact => !fact[timed.time_basis]).length : 0
    selected = unique(selected.filter(matchesTime).map(fact => ({ fact, score: score(fact) }))
      .sort((a, b) => typeRank(a.fact.object_ref.type) - typeRank(b.fact.object_ref.type) || b.score - a.score || stable(a.fact, b.fact)).map(item => item.fact))
    const { cards, more, next } = take(selected, args.page_size)
    // Original messages accompany the first page and are not part of its paging.
    const messages = messageScope && !cursor ? messageCards(searchMessages(db, terms, messageScope).slice(0, 10), terms) : []
    const status = cards.length || messages.length ? 'ok'
      : facts.some(fact => ['story', 'experience', 'event'].includes(fact.object_ref.type)) || (messageScope && hasSearchableMessages(db, messageScope)) ? 'no_match' : 'no_content'
    return bounded(compact({ status, ...base, ...timeNote,
      ...(status === 'no_content' ? { hint: noContentHint } : {}),
      ...(status === 'no_match' ? { hint: noMatchHint } : {}),
      ...(unknownExcluded ? { excluded_without_time: unknownExcluded } : {}),
      ...group(cards), messages, page: page(revision, next, 0, more, cards.length, selected.length) }))
  }

  const context = storyGraphContextSchema.parse(input)
  const targets = facts.filter(fact => fact.object_ref.type === context.object_ref.type && fact.object_ref.id === context.object_ref.id)
  if (!targets.length) {
    const tables = { story_line: 'story_lines', story: 'supervision_stories', experience: 'supervision_experiences', event: 'supervision_events', entity: 'supervision_entities',
      entity_change: 'supervision_entity_changes', relation: 'supervision_relations', summary: 'supervision_results', source_reference: 'supervision_sources' }
    const leafId = context.object_ref.id.startsWith('leaf:') ? context.object_ref.id.split(':')[1] : undefined
    const exists = leafId ? db.prepare('SELECT id FROM supervision_review_batches WHERE id = ?').get(leafId)
      : db.prepare(`SELECT id FROM ${tables[context.object_ref.type]} WHERE id = ?`).get(context.object_ref.id)
    throw new Error(exists ? 'scope_mismatch: object is outside the requested scope' : 'object_not_found: use the type and id returned by story_graph_search')
  }
  const target = targets[0]!
  const related = (() => {
    if (context.object_ref.type === 'story_line') return facts.filter(fact => fact !== target)
    if (context.object_ref.type === 'story' || context.object_ref.type === 'experience') {
      const ids = new Set(Array.isArray(target.data.event_ids) ? target.data.event_ids as string[] : [])
      return facts.filter(fact => fact.object_ref.type === 'event' && ids.has(fact.object_ref.id))
    }
    const id = context.object_ref.id
    const linked = facts.filter(fact => targets.includes(fact) || (context.object_ref.type === 'entity' &&
      (fact.data.entity_id === id || fact.data.persisted_entity_id === id || fact.data.from_entity_id === id || fact.data.to_entity_id === id
        || (Array.isArray(fact.data.entity_ids) && fact.data.entity_ids.includes(id)))))
    const sources = new Set(linked.flatMap(fact => fact.source_reference_ids))
    const entityIds = new Set(linked.flatMap(fact => [fact.data.entity_id, fact.data.from_entity_id, fact.data.to_entity_id, ...(Array.isArray(fact.data.entity_ids) ? fact.data.entity_ids : [])])
      .filter((value): value is string => typeof value === 'string'))
    const results = new Set(targets.flatMap(fact => fact.result_id ? [fact.result_id] : []))
    return facts.filter(fact => !targets.includes(fact) && (linked.includes(fact) || (fact.object_ref.type === 'entity' && entityIds.has(fact.object_ref.id))
      || (context.object_ref.type === 'summary' ? fact.result_id !== null && results.has(fact.result_id) : fact.source_reference_ids.some(source => sources.has(source)))))
  })()
  const unknownExcluded = timed.time_range ? related.filter(fact => !fact[timed.time_basis]).length : 0
  // current: newest first, so the latest state leads; timeline: oldest first, to follow how it developed.
  const ordered = unique(related.filter(matchesTime)).sort((a, b) => timeOrder(context.mode === 'current')(a, b) || stable(a, b))
  const { cards, more, next } = take(ordered, args.page_size)
  const first = !cursor
  const extra: Row = {}
  if (first && context.object_ref.type === 'story') {
    const own = decisions.get(context.object_ref.id) ?? []
    if (own.length) extra.latest_decisions = [...own].sort((a, b) => b.time.localeCompare(a.time)).slice(0, 5).map(item => ({ id: item.id, time: shortTime(item.time), title: item.title }))
    const threads = storyList.filter(story => story.parentId === context.object_ref.id).map(story => ({ id: story.id, name: story.name, events: story.events.filter(event => event.primary).length }))
    if (threads.length) extra.threads = threads
  }
  if (first && context.object_ref.type === 'experience') {
    extra.evidence = (target.data.events as SupervisionExperience['events']).map(event => compact({ role: event.role, event_id: event.id, time: shortTime(event.at),
      title: event.title, story: event.storyName, note: event.note }))
  }
  return bounded(compact({ ...base, mode: context.mode, ...timeNote, ...(first ? { object: card(target) } : {}), ...extra,
    ...(unknownExcluded ? { excluded_without_time: unknownExcluded } : {}),
    related: cards, page: page(revision, next, 0, more, cards.length, ordered.length) }))
}

/** Minute precision in UTC, e.g. "2026-09-26 07:11Z": unambiguous and short. */
function shortTime(value: unknown): string | undefined {
  const iso = timestamp(value)
  return iso ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}Z` : undefined
}
