import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { conversationWindowPrefix } from "../../shared/conversation-window-contract";
import type { Conversation } from "./chat-conversation";
import { createComposerDraftStore } from "./composer-draft-store";
import { createConversationStore } from "./conversation-store";
import { createConversationViewPanelStore, type ConversationViewPanelStore } from "./conversation-view-panel-store";
import { ConversationDetachedNotice, ConversationDetachedWindows } from "./ConversationDetachedWindows";
import type { ConversationHistorySlotProps } from "./ConversationHistorySlot";
import { createExternalReferenceStore } from "./external-references";
import { installBundledUiFonts } from "./fonts";
import { createLiveMessageStore } from "./live-message-store";
import { createTaskStore } from "./task-store";

// jsdom has no fonts.
vi.mock("./fonts", () => ({ installBundledUiFonts: vi.fn() }));
// The conversation itself has tests of its own; here only its connection to the window matters.
vi.mock("./ConversationHistorySlot", () => ({
  ConversationHistorySlot: ({ conversationId, onEditMessage, onOpenWorkspaceFile, onRetry }: ConversationHistorySlotProps) => (
    <>
      <p>{`History ${conversationId}`}</p>
      <button onClick={() => onRetry("again")} type="button">Retry</button>
      <button onClick={() => { onOpenWorkspaceFile?.("notes.md"); }} type="button">File</button>
      <button onClick={() => onEditMessage?.(conversationId, "message")} type="button">Edit</button>
    </>
  ),
}));

type Props = ComponentProps<typeof ConversationDetachedWindows>;
let store: ConversationViewPanelStore;
let conversations: ReturnType<typeof createConversationStore>;
let child: Window;
let props: Props;
const open = vi.fn<typeof window.open>();
const app = { show: vi.fn(async () => undefined), showConversationWindow: vi.fn(async () => undefined) };
const onEditMessage = vi.fn();
const inChild = (): ReturnType<typeof within> => within(child.document.body);

beforeEach(() => {
  const frame = document.body.appendChild(document.createElement("iframe"));
  child = frame.contentWindow!;
  child.close = vi.fn();
  open.mockReset().mockReturnValue(child);
  vi.stubGlobal("open", open);
  vi.stubGlobal("goodbuddy", { app });
  vi.clearAllMocks();
  store = createConversationViewPanelStore({ getItem: () => null, setItem: () => undefined });
  conversations = createConversationStore(["a", "b"].map(id =>
    ({ id, title: `Title ${id}`, updatedAt: 0, messages: [] }) as Conversation), createLiveMessageStore());
  const slot = {
    store: conversations, taskStore: createTaskStore(), onOpenWorkspaceFile: vi.fn(() => true), onEditMessage,
  } as unknown as ConversationHistorySlotProps;
  props = {
    store,
    drafts: createComposerDraftStore(),
    references: createExternalReferenceStore(),
    slotProps: (conversationId, active) => ({ ...slot, conversationId, active }),
    queueItems: [],
    queueActions: { onInterruptAndRun: vi.fn(), onRemove: vi.fn() },
    attachmentCount: () => 0,
    unviewed: () => false,
    hasWorkspaceFile: () => true,
    onLoadAttachments: vi.fn(),
    onAddImage: vi.fn(),
    onSend: vi.fn(async () => undefined),
    onStop: vi.fn(),
    onViewed: vi.fn(),
    onShowInMain: vi.fn(),
    onOpenFailed: vi.fn(),
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const show = async (change: Partial<Props> = {}): Promise<void> => {
  store.detach("a");
  render(<StrictMode><ConversationDetachedWindows {...props} {...change} /></StrictMode>);
  await waitFor(() => expect(inChild().getByText("History a")).toBeInTheDocument());
};

describe("conversation windows", () => {
  it("opens one window with the theme, language and title of the conversation", async () => {
    document.documentElement.dataset.theme = "dark";
    await show();
    expect(open).toHaveBeenCalledExactlyOnceWith("about:blank", `${conversationWindowPrefix}a`);
    expect(child.document.title).toBe("Title a");
    expect(child.document.documentElement).toHaveAttribute("lang", "zh-CN");
    expect(child.document.documentElement).toHaveAttribute("data-theme", "dark");
    expect(props.onLoadAttachments).toHaveBeenCalledWith("a");
    expect(installBundledUiFonts).toHaveBeenCalledWith(child.document);
    delete document.documentElement.dataset.theme;
    await waitFor(() => expect(child.document.documentElement).not.toHaveAttribute("data-theme"));
    act(() => conversations.set(current => current.map(item => item.id === "a" ? { ...item, title: "Renamed" } : item)));
    expect(child.document.title).toBe("Renamed");
  });

  it("gives the conversation back when the user closes the window, without stopping it", async () => {
    await show();
    act(() => { child.dispatchEvent(new Event("pagehide")); });
    expect(store.getState().detachedIds).toEqual([]);
    expect(props.onStop).not.toHaveBeenCalled();
  });

  it("closes the window when the conversation returns", async () => {
    await show();
    act(() => store.attach("a"));
    expect(child.close).toHaveBeenCalledOnce();
  });

  it("puts the conversation back and reports it when no window can be opened", async () => {
    open.mockReturnValue(null);
    store.detach("a");
    render(<ConversationDetachedWindows {...props} />);
    await waitFor(() => expect(props.onOpenFailed).toHaveBeenCalledExactlyOnceWith("无法打开独立窗口"));
    expect(store.getState().detachedIds).toEqual([]);
  });

  it("sends with Enter from its own draft and shows a failure in the window", async () => {
    const onSend = vi.fn<Props["onSend"]>().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("offline"));
    await show({ onSend });
    const input = inChild().getByRole("textbox");
    expect(inChild().getByRole("button", { name: "发送" })).toBeDisabled();
    fireEvent.change(input, { target: { value: "hello" } });
    expect(props.drafts.get("a")).toBe("hello");
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(onSend).not.toHaveBeenCalled();
    await act(async () => { fireEvent.keyDown(input, { key: "Enter" }); });
    expect(onSend).toHaveBeenCalledExactlyOnceWith("a");
    expect(inChild().queryByRole("alert")).toBeNull();
    await act(async () => { fireEvent.click(inChild().getByRole("button", { name: "发送" })); });
    expect(inChild().getByRole("alert")).toHaveTextContent("offline");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("retries in its own draft and opens files in the main window", async () => {
    await show();
    fireEvent.click(inChild().getByRole("button", { name: "Retry" }));
    expect(props.drafts.get("a")).toBe("again");
    fireEvent.click(inChild().getByRole("button", { name: "File" }));
    expect(props.onShowInMain).toHaveBeenCalledExactlyOnceWith("a", expect.any(Function));
  });

  it("edits a message in the main window without changing what that shows", async () => {
    await show();
    fireEvent.click(inChild().getByRole("button", { name: "Edit" }));
    expect(app.show).toHaveBeenCalledOnce();
    expect(onEditMessage).toHaveBeenCalledExactlyOnceWith("a", "message");
    expect(props.onShowInMain).not.toHaveBeenCalled();
  });

  it("says in the window that the task could not be stopped", async () => {
    conversations.set(current => current.map(item => item.id === "a"
      ? { ...item, messages: [{ id: "m", role: "assistant", content: "", state: "streaming", createdAt: 0 }] } : item));
    await show({ onStop: (_id, onError) => onError("cannot stop") });
    fireEvent.click(inChild().getByRole("button", { name: "停止生成" }));
    expect(inChild().getByRole("alert")).toHaveTextContent("cannot stop");
  });

  it("can be brought to the front from the main window", () => {
    store.detach("a");
    render(<ConversationDetachedNotice conversationId="a" store={store} />);
    fireEvent.click(screen.getByRole("button", { name: "显示窗口" }));
    expect(app.showConversationWindow).toHaveBeenCalledExactlyOnceWith("a");
    expect(store.getState().detachedIds).toEqual(["a"]);
  });

  it("counts as viewed only once the user is in the window", async () => {
    let focused = false;
    vi.spyOn(child.document, "hasFocus").mockImplementation(() => focused);
    await show({ unviewed: () => true });
    expect(props.onViewed).not.toHaveBeenCalled();
    focused = true;
    act(() => { child.dispatchEvent(new Event("focus")); });
    expect(props.onViewed).toHaveBeenCalledWith("a");
  });
});
