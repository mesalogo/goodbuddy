import { useEffect, useState, useSyncExternalStore } from "react";
import type { WorkbarTabInstance } from "../../shared/workbar-contracts";
import {
  adjacentConversationViewLeaf,
  assignConversationViewLeaf,
  clearConversationViewLeaf,
  conversationViewBoundIds,
  conversationViewLeaves,
  createConversationViewLeaf,
  createConversationViewPreset,
  fillConversationViewLeaves,
  parseConversationViewLayout,
  pruneConversationViewLeaves,
  removeConversationViewLeaf,
  splitConversationViewLeaf,
  type ConversationViewDirection,
  type ConversationViewLeaf,
  type ConversationViewNode,
  type ConversationViewSize,
} from "./conversation-view-layout";

/**
 * State of the conversation view panel, kept outside App so dragging a divider
 * or moving between cells never renders the whole window. It holds ids and
 * geometry only; conversations stay in conversation-store.
 */

export const conversationViewLayoutStorageKey = "goodbuddy.conversation-view-layout.v1";
const saveDelayMs = 300;

/** What a cell shows instead of its conversation: one tab of the window's workbar. */
export type ConversationViewWorkbar = { readonly open: boolean; readonly instanceId?: string };

export type ConversationViewPanelState = {
  readonly open: boolean;
  readonly layout: ConversationViewNode;
  readonly focusedLeafId?: string;
  readonly maximizedLeafId?: string;
  /** The empty leaf whose conversation picker is open. */
  readonly pickerLeafId?: string;
  /** Chosen while the panel was full; waits for "replace" or "split". */
  readonly pendingConversationId?: string;
  /** Conversations taken off the panel; they are not filled in again on their own. */
  readonly removedIds: readonly string[];
  /** Conversations shown in a window of their own. They keep their cell. */
  readonly detachedIds: readonly string[];
  /** The conversation list beside the panel; hidden whenever the panel opens. */
  readonly listOpen: boolean;
  /** Visible area in pixels, once measured. */
  readonly size?: ConversationViewSize;
  /** By conversation, so every cell comes back to the tab it had. */
  readonly workbars: Readonly<Record<string, ConversationViewWorkbar>>;
  /** The open workbar tabs, published by the workbar for the headers of the other cells. */
  readonly workbarTabs: readonly WorkbarTabInstance[];
  /** Where the active cell's header takes in the workbar's tab row. */
  readonly workbarSlot?: HTMLElement;
};

export type ConversationViewPanelStore = ReturnType<typeof createConversationViewPanelStore>;

type LayoutStorage = Pick<Storage, "getItem" | "setItem">;

function browserStorage(): LayoutStorage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function loadLayout(storage: LayoutStorage | undefined): ConversationViewNode {
  try {
    const raw = storage?.getItem(conversationViewLayoutStorageKey);
    const layout = raw ? parseConversationViewLayout(JSON.parse(raw)) : undefined;
    if (layout) return layout;
  } catch {
    // An unreadable layout falls back to the default grid.
  }
  return createConversationViewPreset(2, 2);
}

const without = (ids: readonly string[], id: string): readonly string[] =>
  ids.includes(id) ? ids.filter(item => item !== id) : ids;
const including = (ids: readonly string[], id: string): readonly string[] =>
  ids.includes(id) ? ids : [...ids, id];

export function createConversationViewPanelStore(storage: LayoutStorage | undefined = browserStorage()) {
  let state: ConversationViewPanelState = {
    open: false,
    layout: loadLayout(storage),
    removedIds: [],
    detachedIds: [],
    listOpen: false,
    workbars: {},
    workbarTabs: [],
  };
  const listeners = new Set<() => void>();
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  const flush = (): void => {
    if (saveTimer === undefined) return;
    clearTimeout(saveTimer);
    saveTimer = undefined;
    try {
      storage?.setItem(conversationViewLayoutStorageKey, JSON.stringify(state.layout));
    } catch {
      // The layout is a preference; full or blocked storage must not break the panel.
    }
  };

  const update = (change: Partial<ConversationViewPanelState>): void => {
    const next = { ...state, ...change };
    const layoutChanged = next.layout !== state.layout;
    if (layoutChanged) {
      // Ids of leaves that are gone must not linger as focus or as a maximized cell.
      const leaves = new Map(conversationViewLeaves(next.layout).map(leaf => [leaf.id, leaf]));
      if (next.focusedLeafId && !leaves.has(next.focusedLeafId)) next.focusedLeafId = undefined;
      if (next.maximizedLeafId && !leaves.get(next.maximizedLeafId)?.conversationId) next.maximizedLeafId = undefined;
      if (next.pickerLeafId && !leaves.has(next.pickerLeafId)) next.pickerLeafId = undefined;
    }
    const keys = Object.keys(next) as (keyof ConversationViewPanelState)[];
    if (keys.every(key => next[key] === state[key])) return;
    state = next;
    if (layoutChanged) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(flush, saveDelayMs);
    }
    for (const listener of [...listeners]) listener();
  };

  const leaf = (leafId: string | undefined): ConversationViewLeaf | undefined =>
    conversationViewLeaves(state.layout).find(item => item.id === leafId);
  const leafOf = (conversationId: string): ConversationViewLeaf | undefined =>
    conversationViewLeaves(state.layout).find(item => item.conversationId === conversationId);

  const assign = (leafId: string, conversationId: string): void => {
    const target = leaf(leafId);
    if (!target) return;
    const replaced = target.conversationId !== conversationId ? target.conversationId : undefined;
    const removedIds = without(state.removedIds, conversationId);
    update({
      layout: assignConversationViewLeaf(state.layout, leafId, conversationId),
      focusedLeafId: leafId,
      pickerLeafId: undefined,
      pendingConversationId: undefined,
      removedIds: replaced ? including(removedIds, replaced) : removedIds,
    });
  };

  const split = (leafId: string, direction: ConversationViewDirection): string | undefined => {
    if (!leaf(leafId)) return undefined;
    const added = createConversationViewLeaf();
    update({
      layout: splitConversationViewLeaf(state.layout, leafId, direction, added),
      focusedLeafId: added.id,
      maximizedLeafId: undefined,
    });
    return added.id;
  };

  return {
    getState: (): ConversationViewPanelState => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** Writes a pending layout change now, e.g. before the page goes away. */
    flush,

    /**
     * Opens the panel. This is the only moment empty cells fill themselves;
     * afterwards nothing moves without the user. A conversation the user chose
     * comes before the others, even if it was taken off the panel earlier.
     */
    open(candidateIds: readonly string[], exists: (conversationId: string) => boolean, chosenId?: string): void {
      const blocked = new Set([...state.removedIds, ...state.detachedIds]);
      const layout = fillConversationViewLeaves(
        pruneConversationViewLeaves(state.layout, exists),
        [...(chosenId ? [chosenId] : []), ...candidateIds.filter(id => id !== chosenId && !blocked.has(id))],
      );
      const leaves = conversationViewLeaves(layout);
      const focused = leaves.find(item => item.id === state.focusedLeafId && item.conversationId)
        ?? leaves.find(item => item.conversationId) ?? leaves[0];
      const removedIds = chosenId ? without(state.removedIds, chosenId) : state.removedIds;
      update({ open: true, listOpen: false, layout, focusedLeafId: focused?.id, removedIds });
    },
    close(): void {
      update({ open: false, pickerLeafId: undefined, pendingConversationId: undefined, maximizedLeafId: undefined });
    },
    setLayout(layout: ConversationViewNode): void {
      update({ layout });
    },
    setListOpen(listOpen: boolean): void {
      update({ listOpen });
    },
    setSize(size: ConversationViewSize): void {
      if (size.width !== state.size?.width || size.height !== state.size.height) update({ size });
    },
    /** Empties cells and windows whose conversation was deleted. */
    prune(exists: (conversationId: string) => boolean): void {
      const keep = (ids: readonly string[]): readonly string[] => ids.every(exists) ? ids : ids.filter(exists);
      update({
        layout: pruneConversationViewLeaves(state.layout, exists),
        removedIds: keep(state.removedIds),
        detachedIds: keep(state.detachedIds),
        workbars: Object.keys(state.workbars).every(exists)
          ? state.workbars
          : Object.fromEntries(Object.entries(state.workbars).filter(([id]) => exists(id))),
        pendingConversationId: state.pendingConversationId && exists(state.pendingConversationId)
          ? state.pendingConversationId : undefined,
      });
    },
    /** Applies a grid; conversations keep their reading order and the rest leave the panel. */
    applyPreset(rows: number, columns: number): void {
      const ids = conversationViewBoundIds(state.layout);
      const focusedId = leaf(state.focusedLeafId)?.conversationId;
      const layout = createConversationViewPreset(rows, columns, ids);
      const leaves = conversationViewLeaves(layout);
      update({
        layout,
        focusedLeafId: (leaves.find(item => focusedId && item.conversationId === focusedId) ?? leaves[0])?.id,
        maximizedLeafId: undefined,
        pickerLeafId: undefined,
      });
    },
    focus(leafId: string): void {
      if (leaf(leafId)) update({ focusedLeafId: leafId });
    },
    focusAdjacent(key: Parameters<typeof adjacentConversationViewLeaf>[2]): string | undefined {
      if (state.maximizedLeafId || !state.focusedLeafId) return undefined;
      const next = adjacentConversationViewLeaf(state.layout, state.focusedLeafId, key);
      if (next) update({ focusedLeafId: next });
      return next;
    },
    toggleMaximized(leafId: string): void {
      if (!leaf(leafId)?.conversationId) return;
      update({ maximizedLeafId: state.maximizedLeafId === leafId ? undefined : leafId, focusedLeafId: leafId });
    },
    setPicker(leafId: string | undefined): void {
      update({ pickerLeafId: leafId });
    },
    assign,
    split,
    /**
     * Shows a conversation: where it already is, else in an empty cell. When
     * the panel is full the layout stays and the user decides.
     */
    place(conversationId: string): "placed" | "full" {
      const current = leafOf(conversationId);
      if (current) {
        update({
          focusedLeafId: current.id,
          pendingConversationId: undefined,
          maximizedLeafId: state.maximizedLeafId ? current.id : undefined,
        });
        return "placed";
      }
      const focused = leaf(state.focusedLeafId);
      const empty = focused && !focused.conversationId
        ? focused
        : conversationViewLeaves(state.layout).find(item => !item.conversationId);
      if (empty) {
        update({ maximizedLeafId: undefined });
        assign(empty.id, conversationId);
        return "placed";
      }
      update({ pendingConversationId: conversationId });
      return "full";
    },
    cancelPending(): void {
      update({ pendingConversationId: undefined });
    },
    replaceWithPending(): void {
      if (state.pendingConversationId && state.focusedLeafId) assign(state.focusedLeafId, state.pendingConversationId);
    },
    splitForPending(direction: ConversationViewDirection): void {
      const conversationId = state.pendingConversationId;
      const added = conversationId && state.focusedLeafId ? split(state.focusedLeafId, direction) : undefined;
      if (conversationId && added) assign(added, conversationId);
    },
    /** Takes a conversation off the panel and leaves its cell empty; the task keeps running. */
    minimize(leafId: string): void {
      const conversationId = leaf(leafId)?.conversationId;
      if (!conversationId) return;
      update({
        layout: clearConversationViewLeaf(state.layout, leafId),
        removedIds: including(state.removedIds, conversationId),
      });
    },
    /** Closes a cell and gives its space to the neighbours. */
    removeCell(leafId: string): void {
      const target = leaf(leafId);
      if (!target) return;
      const layout = removeConversationViewLeaf(state.layout, leafId);
      const focusedLeafId = state.focusedLeafId === leafId
        ? conversationViewLeaves(layout)[0]?.id
        : state.focusedLeafId;
      update({
        layout,
        focusedLeafId,
        removedIds: target.conversationId ? including(state.removedIds, target.conversationId) : state.removedIds,
      });
    },
    detach(conversationId: string): void {
      update({
        detachedIds: including(state.detachedIds, conversationId),
        maximizedLeafId: leafOf(conversationId)?.id === state.maximizedLeafId ? undefined : state.maximizedLeafId,
      });
    },
    attach(conversationId: string): void {
      update({ detachedIds: without(state.detachedIds, conversationId) });
    },
    setWorkbar(conversationId: string, change: Partial<ConversationViewWorkbar>): void {
      const current = state.workbars[conversationId];
      const next = { open: false, ...current, ...change };
      if (next.open === Boolean(current?.open) && next.instanceId === current?.instanceId) return;
      update({ workbars: { ...state.workbars, [conversationId]: next } });
    },
    /**
     * Takes the open tabs; a cell whose tab is gone returns to its conversation.
     * The workbar itself picks the next tab for the conversation it is showing.
     */
    setWorkbarTabs(tabs: readonly WorkbarTabInstance[], shownConversationId?: string): void {
      if (tabs.length === state.workbarTabs.length && tabs.every((tab, index) => {
        const current = state.workbarTabs[index]!;
        return tab.id === current.id && tab.title === current.title && tab.targetRef === current.targetRef;
      })) return;
      const ids = new Set(tabs.map(tab => tab.id));
      const lost = Object.entries(state.workbars).filter(([id, { instanceId }]) =>
        id !== shownConversationId && instanceId && !ids.has(instanceId));
      update({
        workbarTabs: tabs,
        workbars: lost.length === 0
          ? state.workbars
          : { ...state.workbars, ...Object.fromEntries(lost.map(([id]) => [id, { open: false }])) },
      });
    },
    /** A ref callback for the slot in the active cell's header. */
    attachWorkbarSlot(element: HTMLElement | null): (() => void) | undefined {
      if (!element) return undefined;
      update({ workbarSlot: element });
      return () => { if (state.workbarSlot === element) update({ workbarSlot: undefined }); };
    },
  };
}

/** The window's panel store; a layout change still waiting to be saved is written before the page goes away. */
export function useConversationViewPanelStore(): ConversationViewPanelStore {
  const [store] = useState(() => createConversationViewPanelStore());
  useEffect(() => {
    window.addEventListener("pagehide", store.flush);
    return () => {
      window.removeEventListener("pagehide", store.flush);
      store.flush();
    };
  }, [store]);
  return store;
}

/** `select` must return a primitive or a value held by the state itself. */
export function useConversationViewPanel<T>(
  store: ConversationViewPanelStore,
  select: (state: ConversationViewPanelState) => T,
): T {
  return useSyncExternalStore(store.subscribe, () => select(store.getState()));
}
