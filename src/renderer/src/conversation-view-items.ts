import { getConversationDisplayTitle, type Conversation } from "./chat-conversation";
import { conversationViewBoundIds } from "./conversation-view-layout";
import type { ConversationViewPanelState } from "./conversation-view-panel-store";
import type { AssistantProject } from "../../shared/assistant-contracts";

export type ConversationViewStatus = "attention" | "running" | "queued" | "failed" | "completed";

export type ConversationViewStatuses = Readonly<Record<ConversationViewStatus, ReadonlySet<string>>>;

export type ConversationViewItem = {
  id: string;
  title: string;
  projectId?: string;
  status?: ConversationViewStatus;
};

type ScopedConversation = Pick<Conversation, "projectId" | "remote">;

/** Where a conversation may be shown. */
export type ConversationViewScope<Project> = {
  /** Projects whose conversations can be put in the panel. */
  projects: readonly Project[];
  /** Conversations of a channel are answered in its client, so they have no place in the panel. */
  inPanel: (conversation: ScopedConversation) => boolean;
  inWindow: (conversation: ScopedConversation) => boolean;
};

/** Leaves out archived projects and, like the sidebar, remote ones while they are turned off. */
export function conversationViewScope<Project extends Pick<AssistantProject, "id" | "kind" | "status" | "executionSpace">>(
  projects: readonly Project[],
  remoteProjectsEnabled: boolean,
): ConversationViewScope<Project> {
  const visible = projects.filter(project => project.status !== "archived" &&
    (project.kind === "channel" || project.executionSpace.kind !== "ssh" || remoteProjectsEnabled));
  const kinds = new Map(visible.map(project => [project.id, project.kind]));
  // Without any project the list has not arrived yet.
  const inWindow = ({ projectId }: ScopedConversation): boolean =>
    !projectId || projects.length === 0 || kinds.has(projectId);
  return {
    projects: visible.filter(project => project.kind !== "channel"),
    inWindow,
    inPanel: conversation => !conversation.remote && inWindow(conversation) &&
      kinds.get(conversation.projectId ?? "") !== "channel",
  };
}

/** Waiting for the user, then running, then finished work nobody has looked at. */
const statusOrder: readonly ConversationViewStatus[] = ["attention", "running", "queued", "failed", "completed"];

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
        // Queued and running share one recency group, but only running pulses.
        rank: status ? statusOrder.indexOf(status === "queued" ? "running" : status) : statusOrder.length,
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
