import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { conversationViewLeaves } from "./conversation-view-layout";
import { createConversationViewPanelStore, type ConversationViewPanelStore } from "./conversation-view-panel-store";
import { useWorkbarOpen } from "./use-workbar-open";

let store: ConversationViewPanelStore;

const setup = () => {
  const activeIdRef = { current: "a" };
  const viewRef = { current: "chat" };
  const hook = renderHook(() =>
    useWorkbarOpen({ store, activeId: activeIdRef.current, activeIdRef, view: viewRef.current, viewRef }));
  return {
    result: hook.result,
    show(change: { activeId?: string; view?: string }): void {
      activeIdRef.current = change.activeId ?? activeIdRef.current;
      viewRef.current = change.view ?? viewRef.current;
      hook.rerender();
    },
  };
};

beforeEach(() => {
  store = createConversationViewPanelStore({ getItem: () => null, setItem: () => undefined });
});
afterEach(cleanup);

describe("useWorkbarOpen", () => {
  it("is one switch beside the chat", () => {
    const { result, show } = setup();
    act(() => result.current.setOpen(true));
    show({ activeId: "b" });
    expect(result.current).toMatchObject({ open: true, inCell: false, panelConversationId: undefined });
  });

  it("is remembered for every conversation of the panel and leaves the switch beside the chat alone", () => {
    const { result, show } = setup();
    act(() => store.open(["a", "b"], () => true));
    act(() => result.current.setOpen(true));
    expect(result.current).toMatchObject({ open: true, inCell: true, panelConversationId: "a" });
    show({ activeId: "b" });
    expect(result.current).toMatchObject({ open: false, inCell: true, panelConversationId: "b" });
    show({ activeId: "a" });
    expect(result.current.open).toBe(true);
    act(() => store.close());
    expect(result.current).toMatchObject({ open: false, inCell: false });
  });

  it("stays closed for a conversation without a cell or with a window of its own", () => {
    const { result, show } = setup();
    act(() => {
      store.open(["a", "b"], () => true);
      store.setWorkbar("a", { open: true });
    });
    show({ activeId: "c" });
    act(() => result.current.setOpen(true));
    expect(result.current).toMatchObject({ open: false, available: false, panelConversationId: undefined });
    expect(store.getState().workbars.c).toBeUndefined();
    show({ activeId: "a" });
    expect(result.current.open).toBe(true);
    act(() => store.detach("a"));
    expect(result.current).toMatchObject({ open: false, inCell: false });
  });

  it("moves beside an enlarged cell", () => {
    const { result } = setup();
    act(() => {
      store.open(["a"], () => true);
      store.setWorkbar("a", { open: true });
      store.toggleMaximized(conversationViewLeaves(store.getState().layout)[0]!.id);
    });
    expect(result.current).toMatchObject({ open: true, inCell: false, panelConversationId: "a" });
  });

  it("uses the switch beside the page while another page covers the panel", () => {
    const { result, show } = setup();
    act(() => store.open(["a"], () => true));
    show({ activeId: "c", view: "notes" });
    act(() => result.current.setOpen(true));
    expect(result.current).toMatchObject({ open: true, available: true, inCell: false });
    expect(store.getState().workbars).toEqual({});
  });

  it("does not cover a cell when an agent starts to use the browser", () => {
    const { result } = setup();
    act(() => store.open(["a"], () => true));
    act(() => result.current.openBrowser());
    expect(result.current).toMatchObject({ open: false, tab: "tasks" });
    act(() => store.close());
    act(() => result.current.openBrowser());
    expect(result.current).toMatchObject({ open: true, tab: "browser" });
  });
});
