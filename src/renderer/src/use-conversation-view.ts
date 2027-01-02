import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { AssistantProject } from "../../shared/assistant-contracts";
import type { Conversation } from "./chat-conversation";
import type { ConversationActivity } from "./conversation-activity";
import type { ConversationListRowHandlers } from "./ConversationSidebar";
import { useConversationStoreSelector, type ConversationStore } from "./conversation-store";
import {
  conversationViewScope,
  orderConversationViewItems,
  type ConversationViewItem,
  type ConversationViewStatuses,
} from "./conversation-view-items";
import { conversationViewBoundIds, conversationViewLeaves } from "./conversation-view-layout";
import {
  useConversationViewPanel,
  type ConversationViewPanelState,
  type ConversationViewPanelStore,
} from "./conversation-view-panel-store";
import { sameArrayItems } from "./stable-derived-value";

/** Conversations the panel or its windows show now; their messages must stay loaded. */
export function shownConversationIds(store: ConversationViewPanelStore): readonly string[] {
  const { open, layout, detachedIds } = store.getState();
  return open ? [...conversationViewBoundIds(layout), ...detachedIds] : detachedIds;
}

/** Whether the active conversation has a place in the main window; with a full panel it may still wait for a cell. */
export function showsActiveConversation(state: ConversationViewPanelState, activeId: string): boolean {
  return !state.detachedIds.includes(activeId) &&
    (!state.open || conversationViewBoundIds(state.layout).includes(activeId));
}

function subscribeWindowFocus(listener: () => void): () => void {
  window.addEventListener("focus", listener);
  window.addEventListener("blur", listener);
  return () => {
    window.removeEventListener("focus", listener);
    window.removeEventListener("blur", listener);
  };
}

/** Whether the user can see the active conversation in the main window. */
export function useActiveConversationShown(store: ConversationViewPanelStore, activeId: string): boolean {
  const shown = useConversationViewPanel(store, state => showsActiveConversation(state, activeId));
  // Conversation windows keep the main one running at full speed, and then it reports itself
  // visible even in the tray. Only its focus tells whether it is in use.
  const inUse = useSyncExternalStore(
    subscribeWindowFocus,
    () => store.getState().detachedIds.length === 0 || document.hasFocus(),
  );
  return shown && inUse;
}

/**
 * Brings a conversation that becomes active into the open panel, or closes the
 * panel for a channel, which only the single view shows. Without `takeCell`
 * the panel follows only when the conversation already has a cell.
 */
export function placeActiveConversation(
  store: ConversationViewPanelStore,
  conversationStore: ConversationStore,
  conversationId: string,
  takeCell = true,
): void {
  if (!store.getState().open) return;
  const conversation = conversationStore.getConversation(conversationId);
  if (!conversationId || conversation?.remote) store.close();
  else if (conversation && takeCell) store.place(conversationId);
  else store.reveal(conversationId);
}

/**
 * The conversation that follows a deleted active one. An open panel keeps its
 * cells as they are, so a conversation shown in one of them is passed over.
 */
export function conversationAfterDeletion(
  store: ConversationViewPanelStore,
  remaining: readonly Conversation[],
): Conversation | undefined {
  const { open, layout } = store.getState();
  const shown = new Set(open ? conversationViewBoundIds(layout) : []);
  return remaining.find(conversation => !shown.has(conversation.id));
}

/** Gives a conversation a window of its own, or brings the one it has to the front. */
export function openConversationWindow(store: ConversationViewPanelStore, conversationId: string): void {
  if (store.getState().detachedIds.includes(conversationId)) {
    void window.goodbuddy.app.showConversationWindow(conversationId);
  } else store.detach(conversationId);
}

/** True when an empty cell has the focus and the unused conversation already fills another one. */
export function awaitsNewConversation(store: ConversationViewPanelStore, unusedConversationId: string): boolean {
  const { open, layout, focusedLeafId } = store.getState();
  if (!open || !conversationViewBoundIds(layout).includes(unusedConversationId)) return false;
  const focused = conversationViewLeaves(layout).find(leaf => leaf.id === focusedLeafId);
  return Boolean(focused && !focused.conversationId);
}

/** Connects the panel store to the conversations: their status, opening and clean-up. */
export function useConversationView({
  store, conversationStore, conversationsReady, projects, remoteProjectsEnabled, defaultTitle, activeId, chatShown,
  activities, queuedIds, completedIds, failedIds, onActivate, onShowChat, onFocusComposer,
}: {
  store: ConversationViewPanelStore;
  conversationStore: ConversationStore;
  /** False until the saved conversations are loaded; the panel would empty its cells before that. */
  conversationsReady: boolean;
  projects: readonly AssistantProject[];
  remoteProjectsEnabled: boolean;
  defaultTitle: string;
  activeId: string;
  chatShown: boolean;
  /** Unfinished activity by conversation. */
  activities: ReadonlyMap<string, Pick<ConversationActivity, "status">>;
  queuedIds: ReadonlySet<string>;
  completedIds: ReadonlySet<string>;
  failedIds: ReadonlySet<string>;
  /** Shows the conversation on the chat page, from wherever the user is. */
  onActivate: (conversationId: string, focusComposer: boolean) => void;
  onShowChat: () => void;
  onFocusComposer: () => void;
}): {
  statuses: ConversationViewStatuses;
  /** Waiting or failed conversations, for the badge on the entry button. */
  alertCount: number;
  /** Projects to choose a conversation from. */
  projects: readonly AssistantProject[];
  listItems: () => ConversationViewItem[];
  toggle: () => void;
  close: () => void;
  /** For the menu of a conversation in the list. */
  listHandlers: Pick<ConversationListRowHandlers, "showInPanel" | "openInWindow">;
} {
  const tracking = useConversationViewPanel(store, state => state.open || state.detachedIds.length > 0);
  const scope = useMemo(() => conversationViewScope(projects, remoteProjectsEnabled), [projects, remoteProjectsEnabled]);
  const trackedIds = useMemo(
    () => new Set([...activities.keys(), ...queuedIds, ...completedIds, ...failedIds]),
    [activities, completedIds, failedIds, queuedIds]);
  const selectTracked = useCallback((conversations: readonly Conversation[]): readonly string[] => conversations
    .filter(conversation => trackedIds.has(conversation.id) && scope.inPanel(conversation))
    .map(conversation => conversation.id), [scope, trackedIds]);
  const shownIds = useConversationStoreSelector(conversationStore, selectTracked, sameArrayItems<string>);
  const statuses = useMemo((): ConversationViewStatuses => {
    const shown = new Set(shownIds);
    const only = (ids: Iterable<string>): Set<string> => new Set([...ids].filter(id => shown.has(id)));
    const active = [...activities];
    return {
      attention: only(active.filter(([, { status }]) => status !== "running").map(([id]) => id)),
      running: only(active.filter(([, { status }]) => status === "running").map(([id]) => id)),
      queued: only(queuedIds),
      failed: only(failedIds),
      completed: only(completedIds),
    };
  }, [activities, completedIds, failedIds, queuedIds, shownIds]);

  // The projects are checked on their own changes only: a conversation of a project
  // added a moment ago is in the store before this component knows the project.
  useEffect(() => {
    if (!conversationsReady || !tracking) return;
    const byId = new Map(conversationStore.getState().map(conversation => [conversation.id, conversation]));
    const allowed = (check: (conversation: Conversation) => boolean) => (id: string): boolean => {
      const conversation = byId.get(id);
      return Boolean(conversation && check(conversation));
    };
    store.prune(allowed(scope.inPanel), allowed(scope.inWindow));
  }, [conversationStore, conversationsReady, scope, store, tracking]);
  useEffect(() => {
    if (!conversationsReady || !tracking) return undefined;
    return conversationStore.subscribe(() => {
      const remoteById = new Map(conversationStore.getState().map(({ id, remote }) => [id, Boolean(remote)]));
      store.prune(id => remoteById.get(id) === false, id => remoteById.has(id));
    });
  }, [conversationStore, conversationsReady, store, tracking]);

  const listItems = (): ConversationViewItem[] =>
    orderConversationViewItems(conversationStore.getState().filter(scope.inPanel), statuses, defaultTitle);
  const returnFocus = useRef<HTMLElement>(null);
  const close = (): void => {
    store.close();
    requestAnimationFrame(() => {
      const target = returnFocus.current;
      if (target?.isConnected && target !== document.body) target.focus();
      else onFocusComposer();
    });
  };
  const open = (chosenId: string): void => {
    returnFocus.current = document.activeElement as HTMLElement | null;
    const items = listItems();
    const ids = new Set(items.map(item => item.id));
    store.open(
      items.filter(item => item.status).map(item => item.id),
      id => ids.has(id),
      ids.has(chosenId) && !store.getState().detachedIds.includes(chosenId) ? chosenId : undefined,
    );
  };
  const toggle = (): void => {
    if (store.getState().open) {
      if (chatShown) close();
      else onShowChat();
      return;
    }
    if (!conversationsReady) return;
    open(activeId);
    // Another conversation is activated by the user only: activating marks it as seen.
    if (showsActiveConversation(store.getState(), activeId)) onActivate(activeId, true);
    else if (!chatShown) onShowChat();
  };

  return {
    statuses,
    alertCount: new Set([...statuses.attention, ...statuses.failed]).size,
    projects: scope.projects,
    listItems,
    toggle,
    close,
    listHandlers: {
      showInPanel: (id) => {
        if (!conversationsReady) return;
        if (!store.getState().open) open(id);
        onActivate(id, true);
      },
      openInWindow: (id) => openConversationWindow(store, id),
    },
  };
}
