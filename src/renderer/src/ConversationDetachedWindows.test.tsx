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
import i18n from "./i18n";
import { createLiveMessageStore } from "./live-message-store";
import { createRuntimeControlChoices } from "./runtime-control-choices";
import { createTaskStore } from "./task-store";
import type { ConversationComposerHost } from "./use-conversation-composer";

// jsdom has no fonts.
vi.mock("./fonts", () => ({ installBundledUiFonts: vi.fn() }));
// The conversation itself has tests of its own; here only its connection to the window matters.
vi.mock("./ConversationHistorySlot", () => ({
  ConversationHistorySlot: ({
    conversationId, onAddToNote, onEditMessage, onOpenImage, onOpenWorkspaceFile, onReselectImageSources, onRetry,
  }: ConversationHistorySlotProps) => (
    <>
      <p>{`History ${conversationId}`}</p>
      <button onClick={() => onRetry("again")} type="button">Retry</button>
      <button onClick={() => { onOpenWorkspaceFile?.("notes.md"); }} type="button">File</button>
      <button onClick={() => onEditMessage?.(conversationId, "message")} type="button">Edit</button>
      {onAddToNote && (
        <button
          onClick={event => void onAddToNote(conversationId, { id: "message" } as Parameters<typeof onAddToNote>[1], event.currentTarget)}
          type="button"
        >Note</button>
      )}
      <button
        onClick={event => onOpenImage({ src: "data:image/png;base64,AA==", title: "Cat" }, event.currentTarget)}
        type="button"
      >Image</button>
      <button
        onClick={() => onReselectImageSources({
          conversationId, modelName: "painter", input: { prompt: "a cat" },
        } as Parameters<typeof onReselectImageSources>[0])}
        type="button"
      >Reselect</button>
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
const branchLocal = vi.fn();
const enqueueUser = vi.fn(async () => ({}));
const magicNotes = {
  onChanged: vi.fn(() => () => undefined), search: vi.fn(async () => []), get: vi.fn(),
  create: vi.fn(async () => ({ id: "note", entries: [], createdEntryId: "entry" })),
};
const importFiles = vi.fn(async () => undefined);
const getStatus = vi.fn();
const openModelSettings = vi.fn();
let composer: ConversationComposerHost;
const inChild = (): ReturnType<typeof within> => within(child.document.body);

beforeEach(() => {
  const frame = document.body.appendChild(document.createElement("iframe"));
  child = frame.contentWindow!;
  child.close = vi.fn();
  open.mockReset().mockReturnValue(child);
  vi.stubGlobal("open", open);
  Object.assign((child as Window & typeof globalThis).HTMLElement.prototype, { showPopover: vi.fn(), hidePopover: vi.fn() });
  vi.stubGlobal("goodbuddy", {
    app,
    agent: { getStatus },
    context: { getFilePath: (file: File) => `C:\\${file.name}`, onAttachmentChanged: () => () => undefined },
    conversations: { branchLocal },
    conversationQueue: { enqueueUser },
    magicNotes,
  });
  vi.clearAllMocks();
  getStatus.mockReset().mockResolvedValue({ id: "model", label: "Text", available: true, supportsToolExecution: false, detail: "" });
  store = createConversationViewPanelStore({ getItem: () => null, setItem: () => undefined });
  conversations = createConversationStore(["a", "b"].map(id =>
    ({
      id, title: `Title ${id}`, updatedAt: 0,
      messages: [{ id: "message", role: "user", content: "old question", state: "complete", createdAt: 0 }],
    }) as Conversation), createLiveMessageStore());
  const slot = {
    store: conversations, taskStore: createTaskStore(), onOpenWorkspaceFile: vi.fn(() => true), onEditMessage, onAddToNote: vi.fn(),
  } as unknown as ConversationHistorySlotProps;
  composer = {
    assistantExpertOptions: [{ value: "", label: "General", description: "" }, { value: "writer", label: "Writer", description: "" }],
    attachments: {
      actions: { importing: () => false, importFiles, setBusy: vi.fn() },
      view: () => ({
        attachments: [], imageReferences: [], selectingContextFiles: false, fileSelectionProgress: undefined,
        importBusy: false, attachmentOperations: 0,
      }),
    } as unknown as ConversationComposerHost["attachments"],
    composerDrafts: createComposerDraftStore(),
    conversationHint: "", conversationStore: conversations, externalInstances: [], keyboardHint: "", knowledgeLibraries: [],
    persistence: {} as ConversationComposerHost["persistence"],
    projectRecoveryBlocked: () => false,
    queueItems: [],
    referenceSources: {}, referenceStore: createExternalReferenceStore(),
    resolveExpert: id => id ?? "",
    runtimeSettings: {
      provider: "model", defaultModelProfileId: "text", modelProfiles: [{ id: "text", name: "Text", modelName: "text", protocol: "openai-chat" }],
    } as unknown as ConversationComposerHost["runtimeSettings"],
    taskStore: createTaskStore(),
    openImageViewer: vi.fn(), openModelSettings, openRuntimeSettings: vi.fn(), openNativeTerminal: vi.fn(),
    resolveReferenceSource: vi.fn(), startVoiceSession: vi.fn(),
  };
  props = {
    store,
    composer,
    choices: createRuntimeControlChoices(),
    uninstalledRuntimes: [],
    projectOf: () => undefined,
    slotProps: (conversationId, active) => ({ ...slot, conversationId, active }),
    unviewed: () => false,
    hasWorkspaceFile: () => true,
    messageEdit: {
      conversations, flush: vi.fn(), unavailable: () => undefined, queueDefaults: () => ({ knowledgeLibraryIds: [] }),
      persistence: {
        idle: async () => undefined,
        acknowledged: () => new Map(conversations.getState().map(item => [item.id, item])),
      } as unknown as Props["messageEdit"]["persistence"],
      openConversation: vi.fn(), setDraft: vi.fn(), branchTitle: () => "Branch", fallbackError: () => "failed",
    },
    busyReason: () => undefined,
    createNoteDraft: vi.fn(async (conversationId: string) => ({
      text: "captured", initialText: "captured", title: "Title", initialTitle: "Title", targetId: "", newNote: true,
      source: {
        kind: "message" as const, conversationId, messageIds: ["message"], capturedAt: "2026-12-30T00:00:00.000Z", conversationTitle: "Title a",
      },
    })),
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
    expect(open).toHaveBeenCalledExactlyOnceWith("about:blank", `${conversationWindowPrefix}a`, "");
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
    expect(composer.composerDrafts.get("a")).toBe("hello");
    await waitFor(() => expect(inChild().getByRole("button", { name: "发送" })).toBeEnabled());
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(onSend).not.toHaveBeenCalled();
    await act(async () => { fireEvent.keyDown(input, { key: "Enter" }); });
    expect(onSend).toHaveBeenCalledExactlyOnceWith("a", { command: undefined, runtimeBlocked: undefined });
    expect(inChild().queryByRole("alert")).toBeNull();
    await act(async () => { fireEvent.click(inChild().getByRole("button", { name: "发送" })); });
    expect(inChild().getByRole("alert")).toHaveTextContent("offline");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says why it cannot send when the Runtime is unavailable, and sends nothing twice", async () => {
    getStatus.mockResolvedValue({ id: "model", label: "Text", available: false, supportsToolExecution: false, detail: "no key" });
    let finish = (): void => {};
    const onSend = vi.fn<Props["onSend"]>(() => new Promise<void>(resolve => { finish = resolve; }));
    await show({ onSend });
    const input = inChild().getByRole("textbox");
    fireEvent.change(input, { target: { value: "hello" } });
    await waitFor(() => expect(inChild().getByRole("alert")).toHaveTextContent("no key"));
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSend).toHaveBeenCalledOnce();
    expect(onSend.mock.lastCall![1].runtimeBlocked).toContain("no key");
    await act(async () => { finish(); });
  });

  it("adds pasted files and chooses images again in this window", async () => {
    await show();
    fireEvent.paste(inChild().getByRole("textbox"), { clipboardData: { files: [new File(["x"], "notes.txt")] } });
    expect(importFiles).toHaveBeenCalledExactlyOnceWith("a", ["C:\\notes.txt"], expect.any(Function));
    fireEvent.click(inChild().getByRole("button", { name: "Reselect" }));
    expect(composer.composerDrafts.get("a")).toContain("a cat");
    expect(importFiles).toHaveBeenLastCalledWith("a", undefined, expect.any(Function));
    expect(store.getState().detachedIds).toEqual(["a"]);
    expect(props.onShowInMain).not.toHaveBeenCalled();
  });

  it("chooses the role of its own conversation", async () => {
    await show();
    fireEvent.click(inChild().getByRole("button", { name: /General/u }));
    fireEvent.click(await inChild().findByRole("menuitemradio", { name: /Writer/u }));
    expect(conversations.getConversation("a")?.selectedExpertId).toBe("writer");
    expect(conversations.getConversation("b")?.selectedExpertId).toBeUndefined();
  });

  it("retries in its own draft and opens files in the main window", async () => {
    await show();
    fireEvent.click(inChild().getByRole("button", { name: "Retry" }));
    expect(composer.composerDrafts.get("a")).toBe("again");
    fireEvent.click(inChild().getByRole("button", { name: "File" }));
    expect(props.onShowInMain).toHaveBeenCalledExactlyOnceWith("a", expect.any(Function));
  });

  it("edits a message in the window and shows the new branch in its place", async () => {
    branchLocal.mockResolvedValue({ ...conversations.getConversation("a")!, id: "branch", title: "Branch", messages: [] });
    Object.defineProperties(child, {
      screenX: { value: 30, configurable: true }, screenY: { value: 40, configurable: true },
      outerWidth: { value: 800, configurable: true }, outerHeight: { value: 600, configurable: true },
    });
    await show();
    fireEvent.click(inChild().getByRole("button", { name: "Edit" }));
    const dialog = within(inChild().getByRole("dialog"));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "new question" } });
    fireEvent.keyDown(dialog.getByRole("textbox"), { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(store.getState().detachedIds).toEqual(["branch"]));
    expect(enqueueUser).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ conversationId: "branch", prompt: "new question" }));
    await waitFor(() => expect(open).toHaveBeenLastCalledWith(
      "about:blank", `${conversationWindowPrefix}branch`, "left=30,top=40,width=800,height=600"));
    expect(app.show).not.toHaveBeenCalled();
    expect(onEditMessage).not.toHaveBeenCalled();
    expect(props.onShowInMain).not.toHaveBeenCalled();
  });

  it("opens no window for the branch once the edited one was closed", async () => {
    let finish = (): void => {};
    branchLocal.mockReturnValue(new Promise(resolve => {
      finish = () => resolve({ ...conversations.getConversation("a")!, id: "branch", messages: [] });
    }));
    await show();
    fireEvent.click(inChild().getByRole("button", { name: "Edit" }));
    fireEvent.keyDown(within(inChild().getByRole("dialog")).getByRole("textbox"), { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(branchLocal).toHaveBeenCalledOnce());
    act(() => { child.dispatchEvent(new Event("pagehide")); });
    await act(async () => { finish(); });
    await waitFor(() => expect(enqueueUser).toHaveBeenCalledOnce());
    expect(store.getState().detachedIds).toEqual([]);
    expect(open).toHaveBeenCalledOnce();
  });

  it("adds a message to a note in the window", async () => {
    await show();
    fireEvent.click(inChild().getByRole("button", { name: "Note" }));
    const dialog = within(await inChild().findByRole("dialog"));
    expect(props.createNoteDraft).toHaveBeenCalledExactlyOnceWith("a", { id: "message" }, expect.anything());
    expect(dialog.getByDisplayValue("captured")).toBeInTheDocument();
    await act(async () => { fireEvent.click(dialog.getByRole("button", { name: "加入笔记" })); });
    expect(magicNotes.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: "Title" }));
    expect(inChild().queryByRole("dialog")).toBeNull();
    expect(inChild().getByText(i18n.t("magicNotes:notifications.entrySaved"))).toBeInTheDocument();
    expect(app.show).not.toHaveBeenCalled();
    expect(props.onShowInMain).not.toHaveBeenCalled();
  });

  it("asks in the window before it drops a changed note", async () => {
    await show();
    fireEvent.click(inChild().getByRole("button", { name: "Note" }));
    const text = await inChild().findByDisplayValue("captured");
    fireEvent.change(text, { target: { value: "changed" } });
    fireEvent.keyDown(text, { key: "Escape" });
    const confirmation = within(await inChild().findByRole("dialog", { name: /\S/u, description: /\S/u }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => { fireEvent.click(confirmation.getAllByRole("button").at(-1)!); });
    expect(inChild().queryByDisplayValue("changed")).toBeNull();
    expect(magicNotes.create).not.toHaveBeenCalled();
  });

  it("shows an image in the window", async () => {
    await show();
    fireEvent.click(inChild().getByRole("button", { name: "Image" }));
    expect(within(inChild().getByRole("dialog")).getByRole("img", { name: "Cat" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(inChild().getByRole("dialog"), { key: "Escape" });
    expect(inChild().queryByRole("dialog")).toBeNull();
    expect(app.show).not.toHaveBeenCalled();
  });

  it("brings up the main window, which shows the voice conversation", async () => {
    Object.assign(window.goodbuddy, { realtimeVoice: {} });
    await show();
    fireEvent.click(inChild().getByRole("button", { name: "开始实时对话" }));
    expect(app.show).toHaveBeenCalledOnce();
    expect(composer.startVoiceSession).toHaveBeenCalledExactlyOnceWith(expect.any(Function));
    expect(store.getState().detachedIds).toEqual(["a"]);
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
