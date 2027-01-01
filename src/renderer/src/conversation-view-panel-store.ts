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
  resizeConversationViewLayout,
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
  /** One tab-row portal target per conversation cell. These refs are runtime-only. */
  readonly workbarSlots: Readonly<Record<string, HTMLElement>>;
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
const including = (ids: readonly string[], ...added: string[]): readonly string[] =>
  added.every(id => ids.includes(id)) ? ids : [...new Set([...ids, ...added])];

export function createConversationViewPanelStore(storage: LayoutStorage | undefined = browserStorage()) {
  let state: ConversationViewPanelState = {
    open: false,
    layout: loadLayout(storage),
    removedIds: [],
    detachedIds: [],
    listOpen: false,
    workbars: {},
    workbarTabs: [],
    workbarSlots: {},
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

  /** A cell that became free takes the conversation still waiting for one. */
  const settlePending = (): void => {
    const conversationId = state.pendingConversationId;
    if (!conversationId) return;
    const leaves = conversationViewLeaves(state.layout);
    const empty = leaves.find(item => item.id === state.focusedLeafId && !item.conversationId)
      ?? leaves.find(item => !item.conversationId);
    if (empty) assign(empty.id, conversationId);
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
     * afterwards nothing moves without the user. The conversation the user chose
     * or is working in comes before the others, even if it was taken off the
     * panel earlier; without a free cell it is listed as not placed.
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
      const removedIds = !chosenId ? state.removedIds
        : leaves.some(item => item.conversationId === chosenId) ? without(state.removedIds, chosenId)
          : including(state.removedIds, chosenId);
      update({ open: true, listOpen: false, layout, focusedLeafId: focused?.id, removedIds });
    },
    close(): void {
      update({ open: false, pickerLeafId: undefined, pendingConversationId: undefined, maximizedLeafId: undefined });
    },
    /** Takes the sizes only: a conversation may have moved into or out of a cell while a divider was dragged. */
    resize(sized: ConversationViewNode): void {
      if (sized !== state.layout) update({ layout: resizeConversationViewLayout(state.layout, sized) });
    },
    setListOpen(listOpen: boolean): void {
      update({ listOpen });
    },
    setSize(size: ConversationViewSize): void {
      if (size.width !== state.size?.width || size.height !== state.size.height) update({ size });
    },
    /**
     * Empties cells and closes windows of conversations that are gone. A window
     * may show conversations that have no place in the panel.
     */
    prune(exists: (conversationId: string) => boolean, inWindow = exists): void {
      update({
        layout: pruneConversationViewLeaves(state.layout, exists),
        removedIds: state.removedIds.every(exists) ? state.removedIds : state.removedIds.filter(exists),
        detachedIds: state.detachedIds.every(inWindow) ? state.detachedIds : state.detachedIds.filter(inWindow),
        workbars: Object.keys(state.workbars).every(exists)
          ? state.workbars
          : Object.fromEntries(Object.entries(state.workbars).filter(([id]) => exists(id))),
        workbarSlots: Object.keys(state.workbarSlots).every(exists)
          ? state.workbarSlots
          : Object.fromEntries(Object.entries(state.workbarSlots).filter(([id]) => exists(id))),
        pendingConversationId: state.pendingConversationId && exists(state.pendingConversationId)
          ? state.pendingConversationId : undefined,
      });
      settlePending();
    },
    /** Applies a grid; conversations keep their reading order and the rest are listed as not placed. */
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
        removedIds: including(state.removedIds, ...ids.slice(rows * columns)),
      });
      settlePending();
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
    split(leafId: string, direction: ConversationViewDirection): string | undefined {
      const added = split(leafId, direction);
      settlePending();
      return added;
    },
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
      update({
        pendingConversationId: conversationId,
        focusedLeafId: focused?.id ?? conversationViewLeaves(state.layout)[0]?.id,
      });
      return "full";
    },
    /** Shows a conversation only if it already has a cell; it never takes one. */
    reveal(conversationId: string): void {
      const current = leafOf(conversationId);
      update({ pendingConversationId: undefined, ...(current && { focusedLeafId: current.id }) });
    },
    /** Leaves the panel as it is; the conversation stays within reach in the list of those not placed. */
    cancelPending(): void {
      const conversationId = state.pendingConversationId;
      if (!conversationId) return;
      update({ pendingConversationId: undefined, removedIds: including(state.removedIds, conversationId) });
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
      settlePending();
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
      settlePending();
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
    /** Shows another conversation in place of the one in a window; nothing happens once that window is closed. */
    replaceDetached(conversationId: string, nextId: string): void {
      if (state.detachedIds.includes(conversationId)) {
        update({ detachedIds: state.detachedIds.map(id => id === conversationId ? nextId : id) });
      }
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
    /** Registers the tab row of a particular cell. Unlike the legacy single slot,
     * this never moves when another cell receives keyboard or pointer focus. */
    attachConversationWorkbarSlot(conversationId: string, element: HTMLElement | null): (() => void) | undefined {
      if (!element || state.workbarSlots[conversationId] === element) return undefined;
      update({ workbarSlots: { ...state.workbarSlots, [conversationId]: element } });
      return () => {
        if (state.workbarSlots[conversationId] !== element) return;
        const next = { ...state.workbarSlots };
        delete next[conversationId];
        update({ workbarSlots: next });
      };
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
