import { expect, it } from 'vitest'
import type { Conversation } from './chat-conversation'
import { selectComposerConversationView } from './conversation-selectors'

it('shows the latest call context plus an estimate of the messages sent after it', () => {
  const conversation = {
    id: 'conversation-1',
    title: 'Context',
    updatedAt: 1,
    messages: [
      { id: 'reply-1', role: 'assistant', content: 'answer', createdAt: 1, state: 'complete' },
      { id: 'user-2', role: 'user', content: 'a follow-up question', createdAt: 2, state: 'complete' }
    ],
    contextMetrics: {
      runtimeSelectionKey: 'opencode',
      contextTokens: 10_000,
      source: 'provider',
      basis: 'model-call',
      anchorMessageId: 'reply-1'
    }
  } as unknown as Conversation
  const view = selectComposerConversationView(conversation)!
  expect(view.contextMetrics).toMatchObject({ source: 'estimated', basis: 'model-call' })
  expect(view.contextMetrics!.contextTokens).toBeGreaterThan(10_000)
  // The stored, provider-reported value is not changed.
  expect(conversation.contextMetrics).toMatchObject({ contextTokens: 10_000, source: 'provider' })
})
