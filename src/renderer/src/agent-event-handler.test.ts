import { expect, it, vi } from 'vitest'
import { applyManualCompaction, fillPendingCompressionAfter, handleAgentEvent, type AgentEventDependencies } from './agent-event-handler'
import type { Conversation } from './chat-conversation'
import { createConversationStore } from './conversation-store'
import { createLiveMessageStore } from './live-message-store'
import { createTaskStore } from './task-store'
import { createActivityStore } from './activity-store'
import { toConversationMessage, createLocalConversationSaveBatch } from './conversation-persistence'
import { conversationMessageSchema } from '../../shared/assistant-contracts'
import { conversationMessageResourceIds } from '../../shared/conversation-output'

it.each(['pending', 'running', 'completed', 'failed', 'cancelled'] as const)('retains output references in renderer %s events, blocks and local save metadata', state => {
  const conversationId = crypto.randomUUID(), messageId = crypto.randomUUID(), requestId = crypto.randomUUID()
  const liveMessages = createLiveMessageStore()
  const store = createConversationStore([{ id: conversationId, title: 'Output', updatedAt: 0, messages: [
    { id: messageId, role: 'assistant', content: '', state: 'streaming', createdAt: 0, blocks: [] }
  ] }], liveMessages)
  const deps: AgentEventDependencies = {
    activeRuns: { current: new Map([[requestId, { conversationId, messageId, runtimeSelectionKey: 'model' }]]) },
    activeConversationIdRef: { current: conversationId }, activeProjectIdRef: { current: '' },
    hydratingArtifactIds: { current: new Set() }, requestPersistenceFlush: vi.fn(),
    tRef: { current: ((key: string) => key) as AgentEventDependencies['tRef']['current'] },
    conversationStore: store, liveMessages, setConversations: store.set,
    taskStore: createTaskStore(), activityStore: createActivityStore(), setUnreadConversationIds: vi.fn(),
    notify: vi.fn(), updateMessage: (id, mid, update) => store.set(current => current.map(conversation =>
      conversation.id === id ? { ...conversation, messages: conversation.messages.map(message => message.id === mid ? update(message) : message) } : conversation)),
    recordActivity: vi.fn(), loadWorkspaceChanges: vi.fn(), markConversationCompleted: vi.fn(),
    setConversationActivity: vi.fn(), releaseConversationQueueAfterRun: vi.fn()
  }
  const reference = { handle: `process:${crypto.randomUUID()}`, nextCursor: 5, totalBytes: 100000 }
  const childReference = { ...reference, handle: `subagent:${crypto.randomUUID()}` }
  const output = 'x'.repeat(200000)
  handleAgentEvent({ requestId, type: 'tool', callId: 'process', name: 'Process',
    state: state === 'cancelled' ? 'completed' : state, summary: 'Output', output, outputReferences: [reference] }, deps)
  handleAgentEvent({ requestId, type: 'subagent', childTaskId: crypto.randomUUID(),
     actor: { kind: 'direct-model', label: '编程 Subagent' }, routingMode: 'native', state: state === 'pending' ? 'queued' : state,
    output: 'child preview', outputReference: childReference }, deps)
  const conversation = store.getState()[0]!
  const message = conversationMessageSchema.parse(toConversationMessage(conversation.messages[0]!))
  expect(message.tools?.[0]?.outputReferences).toEqual([reference])
  expect(message.blocks?.[0]).toMatchObject({ type: 'tool', tool: { outputReferences: [reference], output } })
  expect(message.subagents?.[0]?.outputReference).toEqual(childReference)
  const batch = createLocalConversationSaveBatch([conversation], new Map(), new Set()).batch
  expect(JSON.parse(JSON.stringify(batch))[0].messages[0]).toMatchObject({
    tools: [{ outputReferences: [reference], output }], subagents: [{ outputReference: childReference }]
  })
  expect(conversationMessageResourceIds(message)).toEqual([reference.handle.split(':')[1], childReference.handle.split(':')[1]])
  vi.stubGlobal('window', { goodbuddy: { artifacts: { list: vi.fn(async () => []) } } })
  try {
    handleAgentEvent({ requestId, type: 'done' }, deps)
    const finished = conversationMessageSchema.parse(toConversationMessage(store.getState()[0]!.messages[0]!))
    const expectedState = state === 'pending' || state === 'running' ? 'interrupted' : state === 'cancelled' ? 'completed' : state
    expect(finished.state).toBe('complete')
    expect(finished.terminalStatus).toBeUndefined()
    expect(finished.tools?.[0]).toMatchObject({ state: expectedState, output, outputReferences: [reference] })
    expect(finished.blocks?.[0]).toMatchObject({ type: 'tool', tool: { state: expectedState, output } })
    expect(deps.releaseConversationQueueAfterRun).toHaveBeenCalledOnce()
    expect(deps.notify).not.toHaveBeenCalled()
  } finally { vi.unstubAllGlobals() }
})

it('keeps the System One role selection on the message through completion and persistence', () => {
  const conversationId = crypto.randomUUID(), messageId = crypto.randomUUID(), requestId = crypto.randomUUID()
  const expertId = crypto.randomUUID()
  const liveMessages = createLiveMessageStore()
  const store = createConversationStore([{ id: conversationId, title: 'Role', updatedAt: 0, messages: [
    { id: messageId, role: 'assistant', content: '', state: 'streaming', createdAt: 0, blocks: [] }
  ] }], liveMessages)
  const deps: AgentEventDependencies = {
    activeRuns: { current: new Map([[requestId, { conversationId, messageId, runtimeSelectionKey: 'model' }]]) },
    activeConversationIdRef: { current: conversationId }, activeProjectIdRef: { current: '' },
    hydratingArtifactIds: { current: new Set() }, requestPersistenceFlush: vi.fn(),
    tRef: { current: ((key: string) => key) as AgentEventDependencies['tRef']['current'] },
    conversationStore: store, liveMessages, setConversations: store.set,
    taskStore: createTaskStore(), activityStore: createActivityStore(), setUnreadConversationIds: vi.fn(),
    notify: vi.fn(), updateMessage: (id, mid, update) => store.set(current => current.map(conversation =>
      conversation.id === id ? { ...conversation, messages: conversation.messages.map(message => message.id === mid ? update(message) : message) } : conversation)),
    recordActivity: vi.fn(), loadWorkspaceChanges: vi.fn(), markConversationCompleted: vi.fn(),
    setConversationActivity: vi.fn(), releaseConversationQueueAfterRun: vi.fn()
  }
  vi.stubGlobal('window', { goodbuddy: { artifacts: { list: vi.fn(async () => []) } } })
  handleAgentEvent({ requestId, type: 'attachment-upload', percent: 42 }, deps)
  const uploading = store.getState()[0]!.messages[0]!
  expect(uploading).toMatchObject({ status: 'chat.status.uploadingAttachments', uploadPercent: 42 })
  expect(toConversationMessage(uploading)).not.toHaveProperty('uploadPercent')
  handleAgentEvent({ requestId, type: 'attachment-upload', percent: 100 }, deps)
  expect(store.getState()[0]!.messages[0]).toMatchObject({ status: 'chat.status.preparingRequest', uploadPercent: undefined })
  handleAgentEvent({ requestId, type: 'role-selecting', modelName: 'd3' }, deps)
  expect(store.getState()[0]!.messages[0]!.expert).toEqual({ kind: 'general', selection: { mode: 'system-one', modelName: 'd3', outcome: 'selecting' } })
  handleAgentEvent({ requestId, type: 'role-selected', expertId, expertName: '文档专家', modelName: 'd3' }, deps)
  const selected = store.getState()[0]!.messages[0]!
  expect(selected.expert).toEqual({ kind: 'expert', id: expertId, name: '文档专家', selection: { mode: 'system-one', modelName: 'd3' } })
  handleAgentEvent({ requestId, type: 'done' }, deps)
  const finished = store.getState()[0]!.messages[0]!
  expect(finished.state).toBe('complete')
  expect(finished.expert).toEqual(selected.expert)
  const saved = conversationMessageSchema.parse(toConversationMessage(finished))
  expect(saved.expert).toEqual(selected.expert)
  vi.unstubAllGlobals()
})

it('records a skipped System One selection on the message and keeps it through persistence', () => {
  const conversationId = crypto.randomUUID(), messageId = crypto.randomUUID(), requestId = crypto.randomUUID()
  const liveMessages = createLiveMessageStore()
  const store = createConversationStore([{ id: conversationId, title: 'Skipped', updatedAt: 0, messages: [
    { id: messageId, role: 'assistant', content: '', state: 'streaming', createdAt: 0, blocks: [] }
  ] }], liveMessages)
  const deps: AgentEventDependencies = {
    activeRuns: { current: new Map([[requestId, { conversationId, messageId, runtimeSelectionKey: 'model' }]]) },
    activeConversationIdRef: { current: conversationId }, activeProjectIdRef: { current: '' },
    hydratingArtifactIds: { current: new Set() }, requestPersistenceFlush: vi.fn(),
    tRef: { current: ((key: string) => key) as AgentEventDependencies['tRef']['current'] },
    conversationStore: store, liveMessages, setConversations: store.set,
    taskStore: createTaskStore(), activityStore: createActivityStore(), setUnreadConversationIds: vi.fn(),
    notify: vi.fn(), updateMessage: (id, mid, update) => store.set(current => current.map(conversation =>
      conversation.id === id ? { ...conversation, messages: conversation.messages.map(message => message.id === mid ? update(message) : message) } : conversation)),
    recordActivity: vi.fn(), loadWorkspaceChanges: vi.fn(), markConversationCompleted: vi.fn(),
    setConversationActivity: vi.fn(), releaseConversationQueueAfterRun: vi.fn()
  }
  vi.stubGlobal('window', { goodbuddy: { artifacts: { list: vi.fn(async () => []) } } })
  handleAgentEvent({ requestId, type: 'role-selection-skipped', reason: 'uncertain', modelName: 'd3' }, deps)
  handleAgentEvent({ requestId, type: 'done' }, deps)
  const finished = store.getState()[0]!.messages[0]!
  const expected = { kind: 'general', selection: { mode: 'system-one', modelName: 'd3', outcome: 'uncertain' } }
  expect(finished.expert).toEqual(expected)
  expect(conversationMessageSchema.parse(toConversationMessage(finished)).expert).toEqual(expected)
  vi.unstubAllGlobals()
})

it('adds a divider for native manual compaction without touching GoodBuddy summary state', () => {
  const conversation: Conversation = { id: 'conversation', title: 'Native', updatedAt: 0, messages: [
    { id: 'user', role: 'user', content: 'Question', state: 'complete', createdAt: 0 },
    { id: 'reply', role: 'assistant', content: 'Answer', state: 'complete', createdAt: 1 }
  ] }
  const next = applyManualCompaction(conversation, {
    history: [{ role: 'user', content: 'Question' }, { role: 'assistant', content: 'Answer' }],
    result: { provider: 'opencode', strategy: 'native', compacted: true, detail: 'Done', contextTokensBefore: 134 },
    runtimeSelectionKey: 'opencode'
  })
  expect(next.messages[1]!.contextCompressions).toEqual([
    { state: 'completed', scope: 'conversation', estimatedBeforeTokens: 134 }
  ])
  expect(next.contextCompressionState).toBeUndefined()
  expect(next.contextMetrics).toBeUndefined()
  expect(applyManualCompaction(conversation, {
    history: [], runtimeSelectionKey: 'opencode',
    result: { provider: 'opencode', strategy: 'native', compacted: false, detail: 'Nothing' }
  })).toBe(conversation)
})

it('measures native manual compaction from the current context and fills the size after from the next call', () => {
  const conversation: Conversation = {
    id: 'conversation', title: 'Native', updatedAt: 0,
    contextMetrics: { runtimeSelectionKey: 'opencode', contextTokens: 31_000, source: 'provider', basis: 'model-call' },
    messages: [{ id: 'reply', role: 'assistant', content: 'Answer', state: 'complete', createdAt: 1 }]
  }
  const compacted = applyManualCompaction(conversation, {
    history: [], runtimeSelectionKey: 'opencode',
    result: { provider: 'opencode', strategy: 'native', compacted: true, detail: 'Done', contextTokensBefore: 17_500, summaryTokens: 5_200 }
  })
  expect(compacted.messages[0]!.contextCompressions).toEqual([
    { state: 'completed', scope: 'conversation', estimatedBeforeTokens: 31_000, summaryTokens: 5_200 }
  ])
  // The pre-compaction size is stale until the next call reports the real one.
  expect(compacted.contextMetrics).toBeUndefined()
  const next = { ...compacted, messages: [...compacted.messages,
    { id: 'next', role: 'assistant' as const, content: '', state: 'streaming' as const, createdAt: 2 }] }
  expect(fillPendingCompressionAfter(next, { contextTokens: 12_000, source: 'estimated' })).toBe(next)
  const filled = fillPendingCompressionAfter(next, { contextTokens: 12_000, source: 'provider' })
  expect(filled.messages[0]!.contextCompressions).toEqual([
    { state: 'completed', scope: 'conversation', estimatedBeforeTokens: 31_000, estimatedAfterTokens: 12_000 }
  ])
  expect(fillPendingCompressionAfter(filled, { contextTokens: 15_000, source: 'provider' })).toBe(filled)
})

it('places the compression divider between the output before and after it, and keeps it there when it completes', () => {
  const conversationId = crypto.randomUUID(), messageId = crypto.randomUUID(), requestId = crypto.randomUUID()
  const liveMessages = createLiveMessageStore()
  const store = createConversationStore([{ id: conversationId, title: 'Compression', updatedAt: 0, messages: [
    { id: messageId, role: 'assistant', content: '', state: 'streaming', createdAt: 0, blocks: [] }
  ] }], liveMessages)
  const deps: AgentEventDependencies = {
    activeRuns: { current: new Map([[requestId, { conversationId, messageId, runtimeSelectionKey: 'model' }]]) },
    activeConversationIdRef: { current: conversationId }, activeProjectIdRef: { current: '' },
    hydratingArtifactIds: { current: new Set() }, requestPersistenceFlush: vi.fn(),
    tRef: { current: ((key: string) => key) as AgentEventDependencies['tRef']['current'] },
    conversationStore: store, liveMessages, setConversations: store.set,
    taskStore: createTaskStore(), activityStore: createActivityStore(), setUnreadConversationIds: vi.fn(),
    notify: vi.fn(), updateMessage: (id, mid, update) => store.set(current => current.map(conversation =>
      conversation.id === id ? { ...conversation, messages: conversation.messages.map(message => message.id === mid ? update(message) : message) } : conversation)),
    recordActivity: vi.fn(), loadWorkspaceChanges: vi.fn(), markConversationCompleted: vi.fn(),
    setConversationActivity: vi.fn(), releaseConversationQueueAfterRun: vi.fn()
  }
  const compression = (state: 'started' | 'completed') => handleAgentEvent({
    requestId, type: 'context-compression', scope: 'agent-run', state, estimatedBeforeTokens: 24_000,
    effectiveTriggerTokens: 20_000, recentRawTokens: 4_000,
    ...(state === 'completed' ? { estimatedAfterTokens: 11_000 } : {})
  }, deps)
  handleAgentEvent({ requestId, type: 'text', delta: 'Before.' }, deps)
  compression('started')
  handleAgentEvent({ requestId, type: 'text', delta: 'After.' }, deps)
  compression('completed')
  const message = liveMessages.resolve(store.getState()[0]!.messages[0]!)
  expect(message.blocks?.map(block => block.type === 'text' ? block.content : block.type))
    .toEqual(['Before.', 'compression', 'After.'])
  expect(conversationMessageSchema.parse(toConversationMessage(message)).blocks?.[1])
    .toMatchObject({ type: 'compression', scope: 'agent-run' })
})

it('places a manual compaction divider after the whole reply', () => {
  const conversation: Conversation = { id: 'conversation', title: 'Manual', updatedAt: 0, messages: [
    { id: 'reply', role: 'assistant', content: 'Answer', state: 'complete', createdAt: 1,
      blocks: [{ id: 'text', type: 'text', content: 'Answer' }] }
  ] }
  const next = applyManualCompaction(conversation, {
    history: [], runtimeSelectionKey: 'opencode',
    result: { provider: 'opencode', strategy: 'native', compacted: true, detail: 'Done', contextTokensBefore: 134 }
  })
  expect(next.messages[0]!.blocks?.map(block => block.type)).toEqual(['text', 'compression'])
})
