import { DEFAULT_CONVERSATION_TITLE } from './conversation-defaults'
import type { ConversationListSnapshot } from "../../shared/assistant-contracts";
import type { Message } from "./ChatTimeline";

export type Conversation = Omit<ConversationListSnapshot, "messages"> & {
  messages: Message[];
};

// Message arrays are replaced, never mutated, so a conversation whose messages
// did not change (every conversation except the streaming one) reuses its scan.
const latestMessageTimes = new WeakMap<readonly Message[], number | undefined>();

function latestMessageTime(messages: readonly Message[]): number | undefined {
  if (latestMessageTimes.has(messages)) {
    return latestMessageTimes.get(messages);
  }
  const latest = messages.reduce<number | undefined>(
    (current, message) => Math.max(current ?? message.createdAt, message.createdAt),
    undefined,
  );
  latestMessageTimes.set(messages, latest);
  return latest;
}

export function conversationActivityTime(conversation: Conversation): number {
  const summaryTime = conversation.messageSummary?.latestMessageAt;
  const messageTime = latestMessageTime(conversation.messages);
  return (summaryTime === undefined ? messageTime : messageTime === undefined
    ? summaryTime : Math.max(summaryTime, messageTime)) ?? conversation.updatedAt;
}

export function sortConversationsForDisplay(conversations: readonly Conversation[]): Conversation[] {
  // updatedAt tracks snapshot freshness, including every streaming delta.
  // Compute stable message times once per conversation, not per comparison.
  return conversations.map(conversation => {
    return { conversation, time: conversationActivityTime(conversation) };
  }).sort((left, right) =>
    Number(Boolean(right.conversation.pinned)) - Number(Boolean(left.conversation.pinned)) ||
    // Within a pin group, a conversation the user placed manually (manualOrder > 0)
    // keeps that spot; the rest follow recency.
    (Number(Boolean(right.conversation.manualOrder)) - Number(Boolean(left.conversation.manualOrder))) ||
    (left.conversation.manualOrder ?? 0) - (right.conversation.manualOrder ?? 0) ||
    right.time - left.time || left.conversation.id.localeCompare(right.conversation.id),
  ).map(item => item.conversation);
}

export type ConversationOrderChange = {
  conversation: Conversation;
  order: number;
};

/**
 * Reorders one conversation before another within the same project and pin group.
 * Returns undefined for unknown targets, cross-project/cross-pin drops, or no-ops.
 */
export function planConversationMove(
  conversations: readonly Conversation[],
  conversationId: string,
  beforeConversationId: string | null,
): { next: Conversation[]; changed: ConversationOrderChange[] } | undefined {
  const moved = conversations.find((item) => item.id === conversationId);
  if (!moved) return undefined;
  const target = beforeConversationId
    ? conversations.find((item) => item.id === beforeConversationId)
    : undefined;
  if (target && (
    (target.projectId ?? "") !== (moved.projectId ?? "") ||
    Boolean(target.pinned) !== Boolean(moved.pinned)
  )) {
    return undefined;
  }
  const group = conversations.filter((item) =>
    (item.projectId ?? "") === (moved.projectId ?? "") &&
    Boolean(item.pinned) === Boolean(moved.pinned),
  );
  const reordered = sortConversationsForDisplay(group).filter((item) => item.id !== conversationId);
  const beforeIndex = beforeConversationId ? reordered.findIndex((item) => item.id === beforeConversationId) : reordered.length;
  reordered.splice(beforeIndex < 0 ? reordered.length : beforeIndex, 0, moved);
  const updates = new Map(reordered.map((item, index): [string, number] => [item.id, index + 1]));
  const changed = reordered
    .filter((item) => (item.manualOrder ?? 0) !== updates.get(item.id))
    .map((conversation) => ({ conversation, order: updates.get(conversation.id)! }));
  if (changed.length === 0) return undefined;
  const next = conversations.map((item) => updates.has(item.id) ? { ...item, manualOrder: updates.get(item.id) } : item);
  return { next, changed };
}

export async function persistConversationOrderChanges(options: {
  orderedUpdates: readonly ConversationOrderChange[];
  acknowledged: Map<string, Conversation>;
  waitForIdle: () => Promise<void>;
  getConversations: () => readonly Conversation[];
  saveLocal: (drafts: readonly Conversation[]) => Promise<void>;
  setOrder: (conversationId: string, order: number) => Promise<void>;
  onError: () => void;
}): Promise<void> {
  if (options.orderedUpdates.length === 0) return;
  try {
    const unsavedIds = options.orderedUpdates
      .filter(({ conversation }) => !conversation.remote && !options.acknowledged.has(conversation.id))
      .map(({ conversation }) => conversation.id);
    if (unsavedIds.length > 0) {
      await options.waitForIdle();
      const drafts = unsavedIds
        .filter((id) => !options.acknowledged.has(id))
        .map((id) => options.getConversations().find((item) => item.id === id))
        .filter((draft): draft is Conversation => draft !== undefined);
      if (drafts.length > 0) {
        await options.saveLocal(drafts);
        drafts.forEach((draft) => options.acknowledged.set(draft.id, draft));
      }
    }
    for (const { conversation, order } of options.orderedUpdates) {
      await options.setOrder(conversation.id, order);
    }
  } catch {
    options.onError();
  }
}

export function isUnusedConversation(conversation: Conversation): boolean {
  return (
    conversation.title === DEFAULT_CONVERSATION_TITLE &&
    (conversation.messageSummary?.count ?? conversation.messages.length) === 1 &&
    (conversation.messageSummary?.firstRole ?? conversation.messages[0]?.role) === "assistant"
  );
}

export function getConversationDisplayTitle(
  conversation: Conversation,
  defaultTitle: string,
): string {
  return isUnusedConversation(conversation) ? defaultTitle : conversation.title;
}
