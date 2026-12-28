import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Conversation } from "./chat-conversation";
import type { ConversationActivity } from "./conversation-activity";
import { createConversationStore, type ConversationStore } from "./conversation-store";
import { orderConversationViewItems, unplacedConversationIds } from "./conversation-view-items";
import { conversationViewBoundIds, conversationViewLeaves } from "./conversation-view-layout";
import { createConversationViewPanelStore, type ConversationViewPanelStore } from "./conversation-view-panel-store";
import { createLiveMessageStore } from "./live-message-store";
import {
  awaitsNewConversation,
  placeActiveConversation,
  shownConversationIds,
  useActiveConversationShown,
  useConversationView,
} from "./use-conversation-view";

const always = (): boolean => true;
const conversation = (id: string, updatedAt = 0): Conversation =>
  ({ id, title: id, updatedAt, messages: [] }) as Conversation;
let store: ConversationViewPanelStore;
let conversations: ConversationStore;

const bound = (): string[] => conversationViewBoundIds(store.getState().layout);

beforeEach(() => {
  store = createConversationViewPanelStore({ getItem: () => null, setItem: () => undefined });
  conversations = createConversationStore(
    ["a", "b", "c", "d", "e", "f"].map((id, index) => conversation(id, index)), createLiveMessageStore());
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("conversation view items", () => {
  const statuses = {
    attention: new Set(["a"]), running: new Set(["a", "b", "c"]), failed: new Set(["d"]), completed: new Set(["e"]),
  };

  it("puts waiting, running, failed and finished work first, the most recent first within each", () => {
    const items = orderConversationViewItems(conversations.getState(), statuses, "New");
    expect(items.map(item => [item.id, item.status])).toEqual([
      ["a", "attention"], ["c", "running"], ["b", "running"], ["d", "failed"], ["e", "completed"], ["f", undefined],
    ]);
  });

  it("lists as unplaced what matters or was taken off, unless a cell or window has it", () => {
    store.open(["a", "f"], always);
    store.detach("b");
    store.minimize(conversationViewLeaves(store.getState().layout)[1]!.id);
    expect([...unplacedConversationIds(store.getState(), statuses)].sort()).toEqual(["c", "d", "e", "f"]);
  });
});

describe("conversations in the panel", () => {
  it("keeps the conversations of cells and windows loaded", () => {
    store.open(["a"], always);
    store.detach("b");
    expect(shownConversationIds(store)).toEqual(["a", "b"]);
    store.close();
    expect(shownConversationIds(store)).toEqual(["b"]);
  });

  it("places an activated conversation only in the open panel, in a cell a deleted one left", () => {
    store.applyPreset(1, 2);
    placeActiveConversation(store, conversations, "a");
    expect(bound()).toEqual([]);
    store.open(["gone", "b"], always);
    placeActiveConversation(store, conversations, "a");
    expect(bound()).toEqual(["a", "b"]);
    expect(store.getState().pendingConversationId).toBeUndefined();
  });

  it("creates another conversation only for an empty cell when the unused one has a cell", () => {
    store.open(["a"], always);
    expect(awaitsNewConversation(store, "a")).toBe(false);
    store.focus(conversationViewLeaves(store.getState().layout)[1]!.id);
    expect(awaitsNewConversation(store, "a")).toBe(true);
    expect(awaitsNewConversation(store, "b")).toBe(false);
  });
});

describe("useActiveConversationShown", () => {
  it("needs a cell in the open panel", () => {
    const { result, rerender } = renderHook(({ id }) => useActiveConversationShown(store, id), { initialProps: { id: "c" } });
    expect(result.current).toBe(true);
    act(() => store.open(["a"], always));
    expect(result.current).toBe(false);
    rerender({ id: "a" });
    expect(result.current).toBe(true);
    act(() => store.detach("a"));
    expect(result.current).toBe(false);
  });

  it("also needs the focus while a conversation has a window of its own", () => {
    const focused = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const { result } = renderHook(() => useActiveConversationShown(store, "a"));
    expect(result.current).toBe(true);
    act(() => store.detach("b"));
    // The store of windows is read again when the focus moves to the new one.
    act(() => { window.dispatchEvent(new Event("blur")); });
    expect(result.current).toBe(false);
    focused.mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(result.current).toBe(true);
  });
});

describe("useConversationView", () => {
  const setup = (change: { activeId?: string; chatShown?: boolean } = {}) => {
    const onActivate = vi.fn();
    const onShowChat = vi.fn();
    const props = {
      activeId: "f", chatShown: true, ...change,
      activities: new Map<string, Pick<ConversationActivity, "status">>([["a", { status: "approval" }], ["b", { status: "running" }]]),
      queuedIds: new Set(["c"]), completedIds: new Set<string>(), failedIds: new Set(["a", "d"]),
    };
    const hook = renderHook((current: typeof props) => useConversationView({
      ...current, store, conversationStore: conversations, conversationsReady: true, defaultTitle: "New", onActivate, onShowChat,
    }), { initialProps: props });
    return { ...hook, props, onActivate, onShowChat };
  };

  it("counts waiting and failed conversations once each", () => {
    const { result } = setup();
    expect(result.current.alertCount).toBe(2);
    expect([...result.current.statuses.running].sort()).toEqual(["b", "c"]);
  });

  it("opens with the conversations that matter and activates the focused cell when the current one has none", () => {
    const { result, onActivate } = setup();
    act(() => result.current.toggle());
    expect(bound()).toEqual(["a", "c", "b", "d"]);
    expect(onActivate).toHaveBeenCalledExactlyOnceWith("a", true);
  });

  it("returns the focus when it closes, and comes back from another page instead of closing", async () => {
    const button = document.body.appendChild(document.createElement("button"));
    button.focus();
    const { result, rerender, props, onShowChat } = setup();
    act(() => result.current.toggle());
    button.blur();
    rerender({ ...props, chatShown: false });
    act(() => result.current.toggle());
    expect(onShowChat).toHaveBeenCalledOnce();
    expect(store.getState().open).toBe(true);
    rerender(props);
    act(() => result.current.toggle());
    expect(store.getState().open).toBe(false);
    await waitFor(() => expect(button).toHaveFocus());
  });

  it("gives a conversation chosen in the list a cell before all others", () => {
    const { result, onActivate } = setup();
    store.open(["e"], always);
    store.minimize(conversationViewLeaves(store.getState().layout)[0]!.id);
    store.close();
    act(() => result.current.listHandlers.showInPanel("e"));
    expect(bound()[0]).toBe("e");
    expect(store.getState().removedIds).toEqual([]);
    expect(onActivate).toHaveBeenCalledExactlyOnceWith("e", true);
  });

  it("empties the cell and closes the window of a deleted conversation", () => {
    setup();
    act(() => {
      store.open(["a", "b"], always);
      store.detach("b");
    });
    act(() => conversations.set(current => current.filter(item => item.id === "a")));
    expect(bound()).toEqual(["a"]);
    expect(store.getState().detachedIds).toEqual([]);
  });
});
