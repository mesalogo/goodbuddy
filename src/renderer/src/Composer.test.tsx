import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef, Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Conversation } from "./chat-conversation";
import { Composer, type ComposerProps } from "./Composer";
import { createComposerDraftStore } from "./composer-draft-store";
import { createComposerMenuStore } from "./composer-menu-store";
import { createConversationStores } from "./conversation-store";
import { changeUiLocale } from "./i18n";
import type { ComposerActions } from "./use-composer-actions";

function conversation(id: string, overrides: Partial<Conversation> = {}): Conversation {
  return { id, title: id, updatedAt: 1, messages: [], ...overrides } as Conversation;
}

const noop = (): void => undefined;
const actions = new Proxy({}, {
  get: () => noop,
}) as ComposerActions;

function setup() {
  const stores = createConversationStores(
    [conversation("a"), conversation("b")],
    { flushIntervalMs: 0 },
  );
  const drafts = createComposerDraftStore();
  const props: ComposerProps = {
    actions,
    activeProjectId: "",
    activeRuntimeSelection: undefined,
    assistantExpertOptions: [],
    attachmentButtonRef: createRef(),
    attachmentOperations: 0,
    attachments: [],
    composerDrafts: drafts,
    contextError: undefined,
    conversationHint: "",
    conversationId: "a",
    conversationStore: stores.conversations,
    executionRunning: false,
    externalInstances: [],
    fileSelectionProgress: undefined,
    imageReferences: [],
    inputRef: createRef(),
    keyboardHint: "",
    knowledgeLibraries: [],
    menuStore: createComposerMenuStore(),
    nativeClientAvailable: false,
    nativeClientContextKey: "",
    projectRecoveryBlocked: false,
    projectRuntimeSelection: undefined,
    projectUsesManagedSsh: false,
    queueItems: [],
    runtime: undefined,
    runtimeActionOptions: [],
    runtimeAgentOptions: [],
    runtimeContextCompactAvailable: false,
    runtimeContextCompacting: false,
    runtimeLabel: "Model",
    runtimeMenuButtonRef: createRef(),
    runtimeModelDetail: undefined,
    runtimeNativeSnapshot: undefined,
    runtimePresetOptions: [],
    runtimeSettings: undefined,
    runtimeStatusKey: "",
    runtimeSwitching: false,
    selectedContinuePreset: "",
    selectedExpertId: "",
    selectedRuntimeAgent: "",
    selectedRuntimeCommand: "",
    selectingContextFiles: false,
    importBusy: false,
    updateAttachmentBusy: noop,
    voiceListening: false,
    voiceRecording: false,
    workspaceView: "chat",
  };
  const renders = vi.fn();
  const view = render(
    <Profiler id="composer" onRender={renders}>
      <Composer {...props} />
    </Profiler>,
  );
  renders.mockClear();
  return { drafts, props, renders, rerender: view.rerender, store: stores.conversations };
}

beforeEach(async () => {
  await changeUiLocale("en-US");
  vi.stubGlobal("goodbuddy", {
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Compact composer", () => {
  it("keeps the text and sending on the line and puts the other controls in the menu of \"+\"", () => {
    const { props, rerender } = setup();
    rerender(<Composer {...props} compact />);
    const more = screen.getByRole("button", { name: "Add content and options" });
    const menu = document.getElementById(more.getAttribute("popovertarget")!)!;
    expect(menu).toHaveAttribute("popover", "auto");
    for (const name of ["Add attachment", /Expert role/u]) {
      expect(menu).toContainElement(screen.getByRole("button", { name, hidden: true }));
    }
    expect(menu).toContainElement(props.runtimeMenuButtonRef.current);
    expect(menu).not.toContainElement(screen.getByRole("textbox"));
    expect(menu).not.toContainElement(screen.getByRole("button", { name: "Send" }));
    expect(more).not.toHaveAttribute("data-marked");

    rerender(<Composer {...props} assistantExpertOptions={[{ value: "e", label: "Editor", description: "" }]} compact selectedExpertId="e" />);
    expect(more).toHaveAttribute("data-marked");
    expect(more.title).toContain("Editor");
  });

  it("can stop a recording without opening the menu", () => {
    const { props, rerender } = setup();
    rerender(<Composer {...props} compact voiceRecording />);
    const menu = document.querySelector(".composer__controls");
    expect(menu).not.toContainElement(screen.getByRole("button", { name: "Stop recording" }));
  });

  it("closes the menu when the composer moves to another conversation", () => {
    const hidePopover = vi.fn();
    HTMLElement.prototype.hidePopover = hidePopover;
    try {
      const { props, rerender } = setup();
      rerender(<Composer {...props} compact />);
      hidePopover.mockClear();
      rerender(<Composer {...props} compact conversationId="b" />);
      expect(hidePopover).toHaveBeenCalledOnce();
    } finally {
      delete (HTMLElement.prototype as Partial<HTMLElement>).hidePopover;
    }
  });
});

describe("Composer render boundary", () => {
  it("hides the story graph switch with Supervisor off and keeps conversation state while saving or failing", async () => {
    const { props, rerender, store } = setup();
    expect(screen.queryByRole("button", { name: "Story graph and knowledge" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Use story graph", hidden: true })).toBeNull();
    let finish!: () => void;
    const save = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    const notify = vi.fn();
    const next = { ...props, supervisorEnabled: true, actions: { ...actions, setStoryGraphEnabled: save, notify } };
    rerender(<Composer {...next} />);
    fireEvent.click(screen.getByRole("button", { name: "Story graph and knowledge" }));
    const toggle = screen.getByRole("switch", { name: "Use story graph" });
    expect(toggle).toBeChecked();
    expect(toggle.closest("label")).toHaveClass("toggle-row");
    fireEvent.click(toggle);
    expect(save).toHaveBeenCalledWith("a", false);
    expect(toggle).toBeChecked();
    expect(toggle).toBeDisabled();
    await act(async () => {
      store.set(current => current.map(item => item.id === "a" ? { ...item, storyGraphEnabled: false } : item));
      finish();
    });
    await waitFor(() => { expect(toggle).not.toBeChecked(); expect(toggle).toBeEnabled(); });
    save.mockRejectedValueOnce(new Error("Save failed"));
    fireEvent.click(toggle);
    await waitFor(() => { expect(toggle).toBeEnabled(); expect(toggle).not.toBeChecked(); expect(notify).toHaveBeenCalledWith({ tone: "error", message: "Save failed" }); });
    rerender(<Composer {...next} conversationId="b" />);
    fireEvent.click(screen.getByRole("button", { name: "Story graph and knowledge" }));
    expect(screen.getByRole("switch", { name: "Use story graph" })).toBeChecked();
    rerender(<Composer {...next} supervisorEnabled={false} />);
    expect(screen.queryByRole("switch", { name: "Use story graph", hidden: true })).toBeNull();
  });

  it("does not re-render when another conversation changes", () => {
    const { renders, store } = setup();
    act(() => store.set((current) => current.map((item) =>
      item.id === "b" ? { ...item, title: "B", updatedAt: 2 } : item)));
    expect(renders).not.toHaveBeenCalled();
  });

  it("does not re-render when its own conversation only gains a message", () => {
    const { renders, store } = setup();
    act(() => store.set((current) => current.map((item) =>
      item.id === "a"
        ? {
            ...item,
            updatedAt: 2,
            messages: [{ id: "m1", role: "user", content: "hi", createdAt: 1, state: "done", blocks: [] } as unknown as Conversation["messages"][number]],
          }
        : item)));
    expect(renders).not.toHaveBeenCalled();
  });

  it("re-renders when its conversation starts running and shows the stop button", () => {
    const { renders, store } = setup();
    act(() => store.set((current) => current.map((item) =>
      item.id === "a"
        ? {
            ...item,
            messages: [{ id: "m1", role: "assistant", content: "", createdAt: 1, state: "streaming", blocks: [] } as unknown as Conversation["messages"][number]],
          }
        : item)));
    expect(renders).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Stop generating" })).toBeTruthy();
  });

  it("typing in another conversation's draft does not re-render the composer", () => {
    const { drafts, renders } = setup();
    act(() => drafts.set("b", "hello"));
    expect(renders).not.toHaveBeenCalled();
  });

  it("shows when a System One role selector is active", () => {
    const { props, rerender } = setup();
    props.roleSelectionModelLabel = "d3";
    rerender(<Composer {...props} />);
    expect(screen.getByText("Auto · d3")).toBeInTheDocument();
  });

  it("keeps the picker marker static and leaves the per-reply result to the message header", () => {
    const { props, rerender, store } = setup();
    props.roleSelectionModelLabel = "d3";
    act(() => store.set((current) => current.map((item) =>
      item.id === "a"
        ? {
            ...item,
            messages: [{
              id: "m1", role: "assistant", content: "ok", createdAt: 1, state: "complete",
              expert: { kind: "expert", id: "00000000-0000-4000-8000-000000000001", name: "文档专家",
                selection: { mode: "system-one", modelName: "d3" } },
            } as unknown as Conversation["messages"][number]],
          }
        : item)));
    rerender(<Composer {...props} />);
    expect(screen.getByText("Auto · d3")).toBeInTheDocument();
    expect(screen.queryByText(/自动选择：/u)).not.toBeInTheDocument();
    expect(screen.queryByText(/文档专家/u)).not.toBeInTheDocument();
  });
});
