import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { ConversationActivity } from "./conversation-activity";
import type { ConversationListRowHandlers } from "./ConversationSidebar";
import type { ConversationStore } from "./conversation-store";
import {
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

/** Brings a conversation that becomes active into the open panel. */
export function placeActiveConversation(
  store: ConversationViewPanelStore,
  conversationStore: ConversationStore,
  conversationId: string,
): void {
  if (!store.getState().open || !conversationStore.getConversation(conversationId)) return;
  // A conversation deleted a moment ago must not keep its cell occupied.
  store.prune(id => Boolean(conversationStore.getConversation(id)));
  store.place(conversationId);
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
  store, conversationStore, conversationsReady, defaultTitle, activeId, chatShown,
  activities, queuedIds, completedIds, failedIds, onActivate, onShowChat,
}: {
  store: ConversationViewPanelStore;
  conversationStore: ConversationStore;
  conversationsReady: boolean;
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
}): {
  statuses: ConversationViewStatuses;
  /** Waiting or failed conversations, for the badge on the entry button. */
  alertCount: number;
  listItems: () => ConversationViewItem[];
  toggle: () => void;
  close: () => void;
  /** For the menu of a conversation in the list. */
  listHandlers: Pick<ConversationListRowHandlers, "showInPanel" | "openInWindow">;
} {
  const tracking = useConversationViewPanel(store, state => state.open || state.detachedIds.length > 0);
  const statuses = useMemo((): ConversationViewStatuses => {
    const attention = new Set<string>();
    const running = new Set(queuedIds);
    for (const [id, { status }] of activities) (status === "running" ? running : attention).add(id);
    return { attention, running, failed: failedIds, completed: completedIds };
  }, [activities, completedIds, failedIds, queuedIds]);

  useEffect(() => {
    if (!conversationsReady || !tracking) return undefined;
    const prune = (): void => {
      const ids = new Set(conversationStore.getState().map(conversation => conversation.id));
      store.prune(id => ids.has(id));
    };
    prune();
    return conversationStore.subscribe(prune);
  }, [conversationStore, conversationsReady, store, tracking]);

  const listItems = (): ConversationViewItem[] =>
    orderConversationViewItems(conversationStore.getState(), statuses, defaultTitle);
  const returnFocus = useRef<HTMLElement>(null);
  const close = (): void => {
    store.close();
    requestAnimationFrame(() => returnFocus.current?.focus());
  };
  const open = (chosenId?: string): void => {
    returnFocus.current = document.activeElement as HTMLElement | null;
    const items = listItems();
    const ids = new Set(items.map(item => item.id));
    store.open(
      [...items.filter(item => item.status).map(item => item.id), ...(ids.has(activeId) ? [activeId] : [])],
      id => ids.has(id),
      chosenId,
    );
  };
  const toggle = (): void => {
    if (store.getState().open) {
      if (chatShown) close();
      else onShowChat();
      return;
    }
    open();
    const { layout, focusedLeafId } = store.getState();
    const target = conversationViewBoundIds(layout).includes(activeId)
      ? activeId
      : conversationViewLeaves(layout).find(leaf => leaf.id === focusedLeafId)?.conversationId;
    if (target) onActivate(target, true);
    else if (!chatShown) onShowChat();
  };

  return {
    statuses,
    alertCount: new Set([...statuses.attention, ...statuses.failed]).size,
    listItems,
    toggle,
    close,
    listHandlers: {
      showInPanel: (id) => {
        if (!store.getState().open) open(id);
        onActivate(id, true);
      },
      openInWindow: store.detach,
    },
  };
}
