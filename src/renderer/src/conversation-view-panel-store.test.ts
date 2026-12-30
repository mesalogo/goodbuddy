import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { conversationViewBoundIds, conversationViewLeaves } from "./conversation-view-layout";
import {
  conversationViewLayoutStorageKey,
  createConversationViewPanelStore,
  type ConversationViewPanelStore,
} from "./conversation-view-panel-store";

const always = (): boolean => true;
const setItem = vi.fn<(key: string, value: string) => void>();
let stored: string | null;
let store: ConversationViewPanelStore;

const bound = (): string[] => conversationViewBoundIds(store.getState().layout);
const leafId = (index: number): string => conversationViewLeaves(store.getState().layout)[index]!.id;
const create = (): ConversationViewPanelStore =>
  createConversationViewPanelStore({ getItem: () => stored, setItem });

beforeEach(() => {
  vi.useFakeTimers();
  stored = null;
  setItem.mockReset();
  store = create();
});
afterEach(() => { vi.useRealTimers(); });

describe("conversation view panel store", () => {
  it("fills empty cells once on open and focuses the first conversation", () => {
    store.open(["a", "b"], always);
    expect(bound()).toEqual(["a", "b"]);
    expect(store.getState()).toMatchObject({ open: true, focusedLeafId: leafId(0) });
    store.close();
    store.open(["b", "c"], always);
    expect(bound()).toEqual(["a", "b", "c"]);
  });

  it("does not bring back a conversation the user removed until it is chosen again", () => {
    store.open(["a", "b"], always);
    store.minimize(leafId(0));
    store.close();
    store.open(["a", "b"], always);
    expect(bound()).toEqual(["b"]);
    expect(store.place("a")).toBe("placed");
    expect(store.getState().removedIds).toEqual([]);
  });

  it("empties cells of conversations that no longer exist", () => {
    store.open(["a", "b"], always);
    store.close();
    store.open([], id => id === "b");
    expect(bound()).toEqual(["b"]);
    store.prune(id => id !== "b");
    expect(bound()).toEqual([]);
  });

  it("keeps the layout when full and lets the user replace or split", () => {
    store.applyPreset(1, 2);
    store.open(["a", "b"], always);
    const before = store.getState().layout;
    expect(store.place("c")).toBe("full");
    expect(store.getState()).toMatchObject({ layout: before, pendingConversationId: "c" });
    store.replaceWithPending();
    expect(bound()).toEqual(["c", "b"]);
    expect(store.getState().removedIds).toEqual(["a"]);
    expect(store.getState().pendingConversationId).toBeUndefined();

    store.place("d");
    store.splitForPending("vertical");
    expect(bound()).toEqual(["c", "d", "b"]);
    expect(store.getState().focusedLeafId).toBe(leafId(1));
  });

  it("focuses a conversation that is already placed instead of placing it twice", () => {
    store.open(["a", "b"], always);
    const { layout } = store.getState();
    store.place("b");
    expect(store.getState()).toMatchObject({ layout, focusedLeafId: leafId(1) });
  });

  it("leaves a new split cell empty and focused", () => {
    store.open(["a", "b", "c", "d", "e"], always);
    const added = store.split(leafId(0), "horizontal");
    expect(store.getState().focusedLeafId).toBe(added);
    expect(bound()).toEqual(["a", "b", "c", "d"]);
  });

  it("drops focus and maximized state together with their cell", () => {
    store.open(["a", "b"], always);
    store.toggleMaximized(leafId(0));
    expect(store.getState().maximizedLeafId).toBe(leafId(0));
    const removed = leafId(0);
    store.removeCell(removed);
    expect(store.getState().maximizedLeafId).toBeUndefined();
    expect(store.getState().focusedLeafId).not.toBe(removed);
  });

  it("keeps the cell of a detached conversation for its return", () => {
    store.open(["a", "b"], always);
    store.detach("a");
    expect(bound()).toEqual(["a", "b"]);
    expect(store.getState().detachedIds).toEqual(["a"]);
    store.attach("a");
    expect(store.getState().detachedIds).toEqual([]);
  });

  it("shows another conversation in the place of a detached one, unless its window was closed", () => {
    store.detach("a");
    store.detach("b");
    store.replaceDetached("a", "branch");
    expect(store.getState().detachedIds).toEqual(["branch", "b"]);
    store.replaceDetached("a", "other");
    expect(store.getState().detachedIds).toEqual(["branch", "b"]);
  });

  it("carries conversations through presets and reports the ones without a cell", () => {
    store.open(["a", "b", "c"], always);
    store.applyPreset(1, 2);
    expect(bound()).toEqual(["a", "b"]);
    expect(store.getState().removedIds).toEqual(["c"]);
    store.applyPreset(3, 3);
    expect(bound()).toEqual(["a", "b"]);
  });

  it("lists the current conversation as not placed when the panel opens without room for it", () => {
    store.applyPreset(1, 2);
    store.open(["a", "b"], always);
    store.close();
    store.open([], always, "c");
    expect(bound()).toEqual(["a", "b"]);
    expect(store.getState().removedIds).toEqual(["c"]);
  });

  it("gives a cell that becomes free to the conversation waiting for one", () => {
    store.applyPreset(1, 2);
    const freeings: (() => void)[] = [
      () => store.minimize(leafId(1)),
      () => store.prune(id => id !== "b"),
      () => store.applyPreset(2, 2),
      () => store.split(leafId(0), "vertical"),
    ];
    for (const free of freeings) {
      store = create();
      store.applyPreset(1, 2);
      store.open(["a", "b"], always);
      store.place("c");
      free();
      expect(bound()).toContain("c");
      expect(store.getState().pendingConversationId).toBeUndefined();
    }
  });

  it("keeps a conversation within reach when the user cancels the question of a full panel", () => {
    store.applyPreset(1, 2);
    store.open(["a", "b"], always);
    store.place("c");
    store.cancelPending();
    expect(bound()).toEqual(["a", "b"]);
    expect(store.getState()).toMatchObject({ pendingConversationId: undefined, removedIds: ["c"] });
  });

  it("reveals a conversation without giving it a cell", () => {
    store.open(["a", "b"], always);
    store.reveal("c");
    expect(bound()).toEqual(["a", "b"]);
    store.reveal("b");
    expect(store.getState().focusedLeafId).toBe(leafId(1));
  });

  it("closes a window only when its conversation may have none", () => {
    store.open(["a"], always);
    store.detach("ding");
    store.prune(id => id === "a", id => id === "ding");
    expect(store.getState().detachedIds).toEqual(["ding"]);
    store.prune(id => id === "a");
    expect(store.getState().detachedIds).toEqual([]);
  });

  it("remembers the workbar tab of every conversation until the tab or the conversation is gone", () => {
    const tab = (id: string) => ({ id, appId: "browser" as const, title: id });
    store.open(["a", "b"], always);
    store.setWorkbarTabs([tab("one"), tab("two")]);
    store.setWorkbar("a", { open: true, instanceId: "one" });
    store.setWorkbar("b", { open: true, instanceId: "two" });
    store.setWorkbar("a", { open: false });
    expect(store.getState().workbars).toEqual({
      a: { open: false, instanceId: "one" },
      b: { open: true, instanceId: "two" },
    });
    store.setWorkbarTabs([tab("one")]);
    expect(store.getState().workbars).toEqual({ a: { open: false, instanceId: "one" }, b: { open: false } });
    store.prune(id => id === "b");
    expect(store.getState().workbars).toEqual({ b: { open: false } });
  });

  it("leaves the choice of the next tab to the workbar in the cell it is showing", () => {
    const tab = { id: "one", appId: "browser" as const, title: "one" };
    store.setWorkbarTabs([tab]);
    store.setWorkbar("a", { open: true, instanceId: "one" });
    const listener = vi.fn();
    store.subscribe(listener);
    store.setWorkbarTabs([{ ...tab }], "a");
    expect(listener).not.toHaveBeenCalled();
    store.setWorkbarTabs([], "a");
    expect(store.getState().workbars).toEqual({ a: { open: true, instanceId: "one" } });
  });

  it("does not notify about an unchanged workbar", () => {
    store.setWorkbar("a", { open: true, instanceId: "one" });
    const listener = vi.fn();
    store.subscribe(listener);
    store.setWorkbar("a", { open: true });
    store.setWorkbar("b", { open: false });
    expect(listener).not.toHaveBeenCalled();
  });

  it("keeps the newest tab slot when the previous cell lets go of its own late", () => {
    const [first, second] = [{} as HTMLElement, {} as HTMLElement];
    const releaseFirst = store.attachWorkbarSlot(first);
    const releaseSecond = store.attachWorkbarSlot(second);
    releaseFirst?.();
    expect(store.getState().workbarSlot).toBe(second);
    releaseSecond?.();
    expect(store.getState().workbarSlot).toBeUndefined();
  });

  it("saves a burst of layout changes once and restores it", () => {
    store.applyPreset(1, 2);
    store.applyPreset(3, 3);
    store.applyPreset(1, 2);
    expect(setItem).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(setItem).toHaveBeenCalledOnce();
    expect(setItem.mock.calls[0]![0]).toBe(conversationViewLayoutStorageKey);
    stored = setItem.mock.calls[0]![1];
    expect(create().getState().layout).toEqual(store.getState().layout);
    store.flush();
    expect(setItem).toHaveBeenCalledOnce();
  });

  it("does not notify when nothing changed, and survives unusable storage", () => {
    const listener = vi.fn();
    store.subscribe(listener);
    store.focus("missing");
    store.close();
    expect(listener).not.toHaveBeenCalled();
    setItem.mockImplementation(() => { throw new Error("full"); });
    store.applyPreset(1, 2);
    expect(() => store.flush()).not.toThrow();
    stored = "{";
    expect(conversationViewLeaves(create().getState().layout)).toHaveLength(4);
  });
});
