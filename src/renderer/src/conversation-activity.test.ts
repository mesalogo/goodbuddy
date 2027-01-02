import { describe, expect, it } from 'vitest'
import { deriveConversationActivity } from './conversation-activity'

const projects = [{ id: 'local', name: 'Local' }, { id: 'remote', name: 'Remote' }]

describe('deriveConversationActivity', () => {
  it('counts each conversation once with question and approval ahead of task fallback', () => {
    const conversations = [
      { id: 'question', title: 'Question', projectId: 'remote', messages: [
        { state: 'streaming', approval: {} }, { pendingQuestions: [{}, {}] }
      ] },
      { id: 'approval', title: 'Approval', projectId: 'local', messages: [{ approval: {} }] },
      { id: 'fallback', title: 'Fallback', projectId: 'remote', messages: [{ state: 'streaming' }] }
    ]
    const tasks = conversations.flatMap((conversation) => [
      { conversationId: conversation.id, title: 'Task', status: 'running' },
      { conversationId: conversation.id, title: 'Task', status: 'waiting_approval' }
    ])
    const summary = deriveConversationActivity(
      conversations, tasks, new Set(conversations.map(({ id }) => id)), projects, 'Unknown'
    )
    expect(summary.activities.map(({ status }) => status)).toEqual(['question', 'approval', 'attention'])
    expect(summary).toMatchObject({
      running: 0, attention: 3,
      byProjectId: { remote: { running: 0, attention: 2 }, local: { running: 0, attention: 1 } }
    })
    expect(deriveConversationActivity(conversations, [...tasks].reverse(), new Set(), projects, 'Unknown'))
      .toEqual(summary)
  })

  it('includes background active IDs, streams, and tasks with unloaded conversation metadata', () => {
    const summary = deriveConversationActivity([
      { id: 'active', title: 'Active', projectId: 'local', messages: [] },
      { id: 'stream', title: 'Stream', projectId: 'remote', messages: [{ state: 'streaming' }] },
      { id: 'known', title: 'Conversation title', messages: [] }
    ], [
      { conversationId: 'unloaded', projectId: 'remote', title: 'Task title', status: 'running' },
      { conversationId: 'unloaded', projectId: 'remote', title: 'Task title', status: 'waiting_approval' },
      { conversationId: 'known', projectId: 'local', title: 'Wrong title', status: 'running' },
      { conversationId: 'missing-project', projectId: 'deleted', title: 'Missing project', status: 'running' }
    ], new Set(['active', 'no-metadata']), projects, 'Unknown')
    expect(summary).toMatchObject({
      running: 4, attention: 1,
      byProjectId: {
        local: { running: 1, attention: 0 },
        remote: { running: 1, attention: 1 },
        deleted: { running: 1, attention: 0 }
      }
    })
    expect(summary.activities).toContainEqual({
      conversationId: 'unloaded', projectId: 'remote', title: 'Task title', projectName: 'Remote', status: 'attention'
    })
    expect(summary.activities).toContainEqual({
      conversationId: 'known', projectId: undefined, title: 'Conversation title', projectName: 'Unknown', status: 'running'
    })
  })

  it('excludes idle, queued and terminal work and tasks without conversation IDs', () => {
    const summary = deriveConversationActivity([
      { id: 'idle', title: 'Idle', messages: [{ state: 'complete', approval: null, pendingQuestions: [] }] }
    ], [
      ...['queued', 'completed', 'failed', 'interrupted', 'cancelled', 'paused'].map((status) => ({
        conversationId: status, title: status, status
      })),
      { title: 'No conversation', status: 'running' }
    ], new Set(), projects, 'Unknown')
    expect(summary).toEqual({ activities: [], byProjectId: {}, running: 0, attention: 0, completed: 0 })
  })

  it('does not let an older streaming message keep a completed conversation running', () => {
    const summary = deriveConversationActivity([
      { id: 'stale', title: 'Stale', projectId: 'local', messages: [
        { state: 'streaming' }, { state: 'complete' }
      ] }
    ], [], new Set(), projects, 'Unknown')
    expect(summary.activities).toEqual([])
  })
  it('retains only unviewed completions and gives live work precedence', () => {
    const summary = deriveConversationActivity([
      { id: 'done', title: 'Done', projectId: 'local', messages: [] },
      { id: 'busy', title: 'Busy', projectId: 'local', messages: [] }
    ], [{ conversationId: 'unloaded', projectId: 'remote', title: 'Remote done', status: 'completed' }],
    new Set(['busy']), projects, 'Unknown', new Set(['done', 'busy', 'unloaded']))
    expect(summary).toMatchObject({ running: 1, attention: 0, completed: 2,
      byProjectId: { local: { running: 1, completed: 1 }, remote: { completed: 1 } } })
    expect(summary.activities.map(row => row.status)).toEqual(['completed', 'running', 'completed'])
  })
})

describe('conversation activity reuse', () => {
  it('finds a current stream from the tail without rescanning a long history', () => {
    const messages = Array.from({ length: 10_000 }, () => ({ state: 'complete' }))
    messages[messages.length - 1] = { state: 'streaming' }
    let indexedReads = 0
    const observed = new Proxy(messages, {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) indexedReads += 1
        return Reflect.get(target, property, receiver)
      }
    })
    const summary = deriveConversationActivity(
      [{ id: 'long', title: 'Long', messages: observed }], [], new Set(), projects, 'Unknown'
    )
    expect(summary.activities[0]?.status).toBe('running')
    expect(indexedReads).toBe(1)
  })

  it('reflects replaced message arrays and compares summaries by content', async () => {
    const { sameActivitySummary } = await import('./conversation-activity')
    const messages = [{ state: 'complete' }]
    const conversation = { id: 'a', title: 'A', projectId: 'local', messages }
    const first = deriveConversationActivity([conversation], [], new Set(), projects, 'Unknown')
    expect(first.activities).toEqual([])
    // A new message array (the immutable update path) is rescanned.
    const streaming = { ...conversation, messages: [...messages, { state: 'streaming' }] }
    const second = deriveConversationActivity([streaming], [], new Set(), projects, 'Unknown')
    expect(second.activities.map(({ status }) => status)).toEqual(['running'])
    const third = deriveConversationActivity([{ ...streaming, messages: [...streaming.messages] }], [], new Set(), projects, 'Unknown')
    expect(sameActivitySummary(second, third)).toBe(true)
    expect(sameActivitySummary(first, second)).toBe(false)
    const renamed = deriveConversationActivity([{ ...streaming, title: 'B' }], [], new Set(), projects, 'Unknown')
    expect(sameActivitySummary(second, renamed)).toBe(false)
  })
})
