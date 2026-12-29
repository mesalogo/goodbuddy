import type { AgentPersonaResult } from '../../shared/contracts'
import type { AgentEventDependencies } from './agent-event-handler'
import type { Conversation } from './chat-conversation'
import type { Message } from './ChatTimeline'
import { DEFAULT_CONVERSATION_TITLE } from './conversation-defaults'
import { toConversationMessage, toLocalConversationHeader, type ConversationPersistence } from './conversation-persistence'
import { displayErrorMessage } from './error-message'
import type { PersonaTarget } from './external-references'

export type PersonaReplyDependencies = Pick<AgentEventDependencies,
  'activeRuns' | 'setConversations' | 'updateMessage' | 'requestPersistenceFlush' | 'markConversationCompleted' |
  'setConversationActivity' | 'releaseConversationQueueAfterRun' | 'notify' | 'tRef'> & {
  conversationPersistence: Pick<ConversationPersistence, 'enqueue' | 'acknowledged'>
}

export type PersonaReplyInput = {
  requestId: string
  queueItemId: string
  conversation: Conversation
  projectId?: string
  /** The stored user content: body plus the persona footer. */
  prompt: string
  persona: PersonaTarget
  question: string
  releaseQueuedItem: (reason?: string) => Promise<void>
}

/**
 * Dispatches a queued persona message instead of a Runtime run: stores the user
 * message and a streaming persona reply first, asks ShareServer through Main,
 * then settles the reply and lets the conversation queue continue.
 */
export async function dispatchPersonaReply(deps: PersonaReplyDependencies, input: PersonaReplyInput): Promise<void> {
  const { conversation, requestId, persona } = input
  const conversationId = conversation.id
  const t = deps.tRef.current
  const title = conversation.title === DEFAULT_CONVERSATION_TITLE ? input.prompt.slice(0, 24) : conversation.title
  const userMessage: Message = {
    id: crypto.randomUUID(), queueItemId: input.queueItemId, role: 'user', content: input.prompt, createdAt: Date.now(), state: 'complete'
  }
  const assistantMessage: Message = {
    id: crypto.randomUUID(), role: 'assistant', content: '', createdAt: Date.now(), state: 'streaming',
    status: t('chat.persona.waiting'), expert: { kind: 'persona', id: persona.id, name: persona.name }
  }
  deps.activeRuns.current.set(requestId, {
    conversationId, messageId: assistantMessage.id, projectId: input.projectId, runtimeSelectionKey: ''
  })
  deps.setConversations(current => current.map(item => item.id === conversationId
    ? { ...item, title: item.title === DEFAULT_CONVERSATION_TITLE ? title : item.title, updatedAt: Date.now(), messages: [...item.messages, userMessage, assistantMessage] }
    : item))
  let result: AgentPersonaResult
  try {
    await deps.conversationPersistence.enqueue(async () => {
      const origin = { ...conversation, title, updatedAt: assistantMessage.createdAt, messages: [...conversation.messages, userMessage, assistantMessage] }
      await window.goodbuddy.conversations.saveLocal([{
        header: toLocalConversationHeader(origin),
        messages: [toConversationMessage(userMessage), toConversationMessage(assistantMessage)]
      }])
      deps.conversationPersistence.acknowledged().set(conversationId, origin)
    })
    result = await window.goodbuddy.agent.runPersona({
      requestId, conversationId, queueItemId: input.queueItemId, personaId: persona.id, message: input.question
    })
  } catch (error) {
    deps.activeRuns.current.delete(requestId)
    deps.setConversationActivity(conversationId, false)
    deps.setConversations(current => current.map(item => item.id === conversationId
      ? {
          ...item,
          title: conversation.title === DEFAULT_CONVERSATION_TITLE && item.title === title ? conversation.title : item.title,
          updatedAt: Date.now(),
          messages: item.messages.filter(message => message.id !== userMessage.id && message.id !== assistantMessage.id)
        }
      : item))
    const reason = displayErrorMessage(error, t('notices.sendFailed'))
    deps.notify({ tone: 'error', message: reason })
    await input.releaseQueuedItem(reason)
    return
  }
  const sources = result.status === 'completed' ? [
    ...result.answer.sources.map(source => source.name === source.filename ? source.name : `${source.name}（${source.filename}）`),
    ...result.answer.citations.map(item => `${item.knowledgeBase}（${item.document}）`),
    ...result.answer.knowledge.filter(item => item.status === 'failed').map(item => t('sharing.personas.baseFailed', { name: item.name, reason: item.reason }))
  ] : []
  deps.updateMessage(conversationId, assistantMessage.id, message => result.status === 'completed'
    ? {
        ...message, content: result.answer.answer, state: 'complete', status: undefined,
        ...(sources.length ? { sources } : {})
      }
    : {
        ...message, state: 'error', terminalStatus: result.status,
        status: result.status === 'cancelled' ? t('chat.status.taskCancelled') : result.message
      })
  deps.activeRuns.current.delete(requestId)
  if (result.status === 'completed') deps.markConversationCompleted(conversationId)
  deps.setConversationActivity(conversationId, false)
  deps.releaseConversationQueueAfterRun({ conversationId, projectId: input.projectId })
  deps.requestPersistenceFlush()
}
