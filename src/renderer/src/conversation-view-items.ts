import { getConversationDisplayTitle, type Conversation } from "./chat-conversation";
import { conversationViewBoundIds } from "./conversation-view-layout";
import type { ConversationViewPanelState } from "./conversation-view-panel-store";

export type ConversationViewStatus = "attention" | "running" | "failed" | "completed";

export type ConversationViewStatuses = Readonly<Record<ConversationViewStatus, ReadonlySet<string>>>;

export type ConversationViewItem = {
  id: string;
  title: string;
  projectId?: string;
  status?: ConversationViewStatus;
};

/** Waiting for the user, then running, then finished work nobody has looked at. */
const statusOrder: readonly ConversationViewStatus[] = ["attention", "running", "failed", "completed"];

export function conversationViewStatus(
  statuses: ConversationViewStatuses,
  conversationId: string,
): ConversationViewStatus | undefined {
  return statusOrder.find(status => statuses[status].has(conversationId));
}

/** Every conversation, the ones that matter now first and the most recent first within a status. */
export function orderConversationViewItems(
  conversations: readonly Conversation[],
  statuses: ConversationViewStatuses,
  defaultTitle: string,
): ConversationViewItem[] {
  return conversations
    .map(conversation => {
      const status = conversationViewStatus(statuses, conversation.id);
      return {
        rank: status ? statusOrder.indexOf(status) : statusOrder.length,
        updatedAt: conversation.updatedAt,
        item: {
          id: conversation.id,
          title: getConversationDisplayTitle(conversation, defaultTitle),
          projectId: conversation.projectId,
          status,
        },
      };
    })
    .sort((left, right) => left.rank - right.rank || right.updatedAt - left.updatedAt)
    .map(entry => entry.item);
}

/** Conversations with something to show, or taken off the panel, that no cell or window holds. */
export function unplacedConversationIds(
  panel: Pick<ConversationViewPanelState, "layout" | "removedIds" | "detachedIds">,
  statuses: ConversationViewStatuses,
): Set<string> {
  const unplaced = new Set([...statusOrder.flatMap(status => [...statuses[status]]), ...panel.removedIds]);
  for (const id of [...conversationViewBoundIds(panel.layout), ...panel.detachedIds]) unplaced.delete(id);
  return unplaced;
}
