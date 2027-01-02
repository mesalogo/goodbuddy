import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantProject } from "../../shared/assistant-contracts";
import type { Conversation } from "./chat-conversation";
import type { ConversationActivity } from "./conversation-activity";
import { createConversationStore, type ConversationStore } from "./conversation-store";
import { conversationViewScope, orderConversationViewItems, unplacedConversationIds } from "./conversation-view-items";
import { conversationViewBoundIds, conversationViewLeaves } from "./conversation-view-layout";
import { createConversationViewPanelStore, type ConversationViewPanelStore } from "./conversation-view-panel-store";
import { createLiveMessageStore } from "./live-message-store";
import {
  awaitsNewConversation,
  conversationAfterDeletion,
  placeActiveConversation,
  shownConversationIds,
  useActiveConversationShown,
  useConversationView,
} from "./use-conversation-view";

const always = (): boolean => true;
const conversation = (id: string, updatedAt = 0, extra: Partial<Conversation> = {}): Conversation =>
  ({ id, title: id, updatedAt, messages: [], ...extra }) as Conversation;
const project = (id: string, extra: { kind?: string; status?: string; ssh?: boolean } = {}): AssistantProject =>
  ({
    id, name: id, kind: extra.kind ?? "user", status: extra.status ?? "active",
    executionSpace: { kind: extra.ssh ? "ssh" : "local" },
  }) as unknown as AssistantProject;
const channelConversation = { remote: { channel: "dingtalk" } } as unknown as Partial<Conversation>;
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
    attention: new Set(["a"]), running: new Set(["a", "b"]), queued: new Set(["a", "b", "c"]), failed: new Set(["d"]), completed: new Set(["e"]),
  };

  it("puts waiting, running, failed and finished work first, the most recent first within each", () => {
    const items = orderConversationViewItems(conversations.getState(), statuses, "New");
    expect(items.map(item => [item.id, item.status])).toEqual([
      ["a", "attention"], ["c", "queued"], ["b", "running"], ["d", "failed"], ["e", "completed"], ["f", undefined],
    ]);
  });

  it("lists as unplaced what matters or was taken off, unless a cell or window has it", () => {
    store.open(["a", "f"], always);
    store.detach("b");
    store.minimize(conversationViewLeaves(store.getState().layout)[1]!.id);
    expect([...unplacedConversationIds(store.getState(), statuses)].sort()).toEqual(["c", "d", "e", "f"]);
  });
});

describe("conversation view scope", () => {
  const projects = [
    project("local"), project("ssh", { ssh: true }), project("dingtalk", { kind: "channel" }),
    project("old", { status: "archived" }),
  ];
  const allowed = (remoteProjectsEnabled: boolean, place: "inPanel" | "inWindow"): string[] => {
    const scope = conversationViewScope(projects, remoteProjectsEnabled);
    return ["local", "ssh", "dingtalk", "old", "unknown"].filter(projectId => scope[place]({ projectId }));
  };

  it("offers no channel, no archived project and no remote one while those are off", () => {
    expect(conversationViewScope(projects, true).projects.map(({ id }) => id)).toEqual(["local", "ssh"]);
    expect(conversationViewScope(projects, false).projects.map(({ id }) => id)).toEqual(["local"]);
    expect(allowed(true, "inPanel")).toEqual(["local", "ssh"]);
    expect(allowed(false, "inPanel")).toEqual(["local"]);
  });

  it("lets a channel conversation have a window but never a cell", () => {
    expect(allowed(false, "inWindow")).toEqual(["local", "dingtalk"]);
    const scope = conversationViewScope(projects, true);
    const fromChannel = conversation("x", 0, { ...channelConversation, projectId: "local" });
    expect(scope.inPanel(fromChannel)).toBe(false);
    expect(scope.inWindow(fromChannel)).toBe(true);
  });

  it("filters by project only once the projects are known", () => {
    expect(conversationViewScope([], false).inPanel({ projectId: "local" })).toBe(true);
    expect(conversationViewScope(projects, false).inPanel({})).toBe(true);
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
    expect(store.getState().pendingConversationId).toBe("a");
    store.prune(id => id !== "gone");
    expect(bound()).toEqual(["a", "b"]);
    expect(store.getState().pendingConversationId).toBeUndefined();
  });

  it("follows without taking a cell when the user did not choose the conversation", () => {
    store.open(["a", "b"], always);
    placeActiveConversation(store, conversations, "c", false);
    expect(bound()).toEqual(["a", "b"]);
    placeActiveConversation(store, conversations, "b", false);
    expect(store.getState().focusedLeafId).toBe(conversationViewLeaves(store.getState().layout)[1]!.id);
    expect(store.getState().open).toBe(true);
  });

  it("gives way to the single view for a channel conversation", () => {
    conversations.set(current => [...current, conversation("ding", 9, channelConversation)]);
    store.open(["a"], always);
    placeActiveConversation(store, conversations, "ding");
    expect(store.getState().open).toBe(false);
    expect(bound()).toEqual(["a"]);
  });

  it("follows a deleted conversation with one that has no cell yet", () => {
    const remaining = conversations.getState();
    expect(conversationAfterDeletion(store, remaining)?.id).toBe("a");
    store.open(["a", "b"], always);
    expect(conversationAfterDeletion(store, remaining)?.id).toBe("c");
    expect(conversationAfterDeletion(store, remaining.slice(0, 2))).toBeUndefined();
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
  const setup = (change: {
    activeId?: string; chatShown?: boolean; conversationsReady?: boolean; projects?: AssistantProject[];
    remoteProjectsEnabled?: boolean;
  } = {}) => {
    const onActivate = vi.fn();
    const onShowChat = vi.fn();
    const onFocusComposer = vi.fn();
    const props = {
      activeId: "f", chatShown: true, conversationsReady: true, projects: [] as AssistantProject[],
      remoteProjectsEnabled: true, ...change,
      activities: new Map<string, Pick<ConversationActivity, "status">>([["a", { status: "approval" }], ["b", { status: "running" }]]),
      queuedIds: new Set(["c"]), completedIds: new Set<string>(), failedIds: new Set(["a", "d"]),
    };
    const hook = renderHook((current: typeof props) => useConversationView({
      ...current, store, conversationStore: conversations, defaultTitle: "New", onActivate, onShowChat, onFocusComposer,
    }), { initialProps: props });
    return { ...hook, props, onActivate, onShowChat, onFocusComposer };
  };

  it("counts waiting and failed conversations once each", () => {
    const { result } = setup();
    expect(result.current.alertCount).toBe(2);
    expect([...result.current.statuses.running]).toEqual(["b"]);
    expect([...result.current.statuses.queued]).toEqual(["c"]);
  });

  it("opens with the current conversation, then those that matter", () => {
    const { result, onActivate } = setup();
    act(() => result.current.toggle());
    expect(bound()).toEqual(["f", "a", "c", "b"]);
    expect(onActivate).toHaveBeenCalledExactlyOnceWith("f", true);
  });

  it("activates no other conversation when a full panel has no cell for the current one", () => {
    const { result, onActivate } = setup({ activeId: "e" });
    store.open(["a", "b", "c", "d"], always);
    store.close();
    act(() => result.current.toggle());
    expect(bound()).toEqual(["a", "b", "c", "d"]);
    expect(onActivate).not.toHaveBeenCalled();
    expect(store.getState().removedIds).toEqual(["e"]);
  });

  it("does nothing before the conversations are loaded", () => {
    const { result, onActivate } = setup({ conversationsReady: false });
    act(() => result.current.toggle());
    act(() => result.current.listHandlers.showInPanel("a"));
    expect(store.getState().open).toBe(false);
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("neither fills in, lists nor counts conversations of channels", () => {
    conversations.set(current => current.map(item => item.id === "a" ? { ...item, projectId: "ding" } : item));
    const { result } = setup({ projects: [project("local"), project("ding", { kind: "channel" })] });
    expect(result.current.alertCount).toBe(1);
    expect(result.current.projects.map(({ id }) => id)).toEqual(["local"]);
    expect(result.current.listItems().map(({ id }) => id)).not.toContain("a");
    act(() => result.current.toggle());
    expect(bound()).toEqual(["f", "c", "b", "d"]);
  });

  it("empties the cells and closes the windows of a project that is archived or turned off", () => {
    conversations.set(current => current.map(item => ({ ...item, projectId: item.id === "a" ? "ssh" : item.id === "b" ? "old" : "local" })));
    const projects = [project("local"), project("ssh", { ssh: true }), project("old")];
    const { rerender, props } = setup({ projects });
    act(() => {
      store.open(["a", "b", "c"], always);
      store.detach("b");
    });
    expect(bound()).toEqual(["a", "b", "c"]);
    rerender({ ...props, projects: [projects[0]!, projects[1]!, project("old", { status: "archived" })] });
    expect(bound()).toEqual(["a", "c"]);
    expect(store.getState().detachedIds).toEqual([]);
    rerender({ ...props, projects, remoteProjectsEnabled: false });
    expect(bound()).toEqual(["c"]);
  });

  it("keeps a conversation whose project is not known yet", () => {
    setup({ projects: [project("local")] });
    act(() => store.open(["a"], always));
    act(() => conversations.set(current => [...current, conversation("new", 9, { projectId: "added" })]));
    act(() => { store.place("new"); });
    act(() => conversations.set(current => current.filter(item => item.id !== "f")));
    expect(bound()).toEqual(["a", "new"]);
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

  it("puts the focus in the composer when the button that opened the panel is gone", async () => {
    const button = document.body.appendChild(document.createElement("button"));
    button.focus();
    const { result, onFocusComposer } = setup();
    act(() => result.current.toggle());
    button.remove();
    act(() => result.current.close());
    await waitFor(() => expect(onFocusComposer).toHaveBeenCalledOnce());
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
