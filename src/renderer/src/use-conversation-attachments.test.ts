import { act, renderHook } from "@testing-library/react";
import type { TFunction } from "i18next";
import { beforeEach, expect, it, vi } from "vitest";
import type { AssistantArtifact } from "../../shared/assistant-contracts";
import type { ContextAttachment, ContextFileSelectionProgress } from "../../shared/contracts";
import type { Conversation } from "./chat-conversation";
import { createConversationPersistence } from "./conversation-persistence";
import { createConversationStore } from "./conversation-store";
import { createLiveMessageStore } from "./live-message-store";
import { useConversationAttachments } from "./use-conversation-attachments";

const file = (id: string, change: Partial<ContextAttachment> = {}): ContextAttachment =>
  ({ id, name: `${id}.txt`, size: 1, preview: id, kind: "text", ...change });

let progress: (value: ContextFileSelectionProgress) => void;
let changed: (value: ContextAttachment) => void;
const context = {
  getDraft: vi.fn(async (): Promise<ContextAttachment[]> => []),
  saveDraft: vi.fn(async () => []),
  remove: vi.fn(async () => undefined),
  selectFiles: vi.fn(async (): Promise<ContextAttachment[]> => []),
  importFiles: vi.fn(async (): Promise<ContextAttachment[]> => []),
  onDraftChanged: vi.fn(() => () => undefined),
  onAttachmentChanged: vi.fn((listener: typeof changed) => { changed = listener; return () => undefined; }),
  onFileSelectionProgress: vi.fn((listener: typeof progress) => { progress = listener; return () => undefined; }),
};

function setup() {
  const conversations = createConversationStore(
    ["a", "b"].map((id) => ({ id, title: id, updatedAt: 1, messages: [] }) as Conversation), createLiveMessageStore());
  const persistence = createConversationPersistence({
    store: conversations, intervalMs: 500, api: { saveLocal: vi.fn(async () => undefined), get: vi.fn() },
  });
  for (const conversation of conversations.getState()) persistence.acknowledged().set(conversation.id, conversation);
  const onError = vi.fn();
  const tRef = { current: ((key: string) => key) as unknown as TFunction<"app"> };
  const { result } = renderHook(() => useConversationAttachments({ conversations, persistence, onError, tRef }));
  return { onError, result };
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window, "goodbuddy", {
    configurable: true, value: { context, conversations: { saveLocal: vi.fn(async () => undefined) } },
  });
});

it("adds files to the conversation they were added in, also when two add at once", async () => {
  const { result } = setup();
  const { add } = result.current.actions;
  const failed = vi.fn();
  let finish!: (value: ContextAttachment) => void;
  let slow!: Promise<void>;
  await act(async () => {
    slow = add("a", () => new Promise((resolve) => { finish = resolve; }), failed);
    await add("b", async () => file("two"), failed);
  });
  await act(async () => { finish(file("one")); await slow; });
  expect(result.current.view("a").attachments.map((item) => item.id)).toEqual(["one"]);
  expect(result.current.view("b").attachments.map((item) => item.id)).toEqual(["two"]);
  await result.current.actions.saved();
  expect(context.saveDraft).toHaveBeenCalledWith("a", ["one"]);
  expect(context.saveDraft).toHaveBeenCalledWith("b", ["two"]);
  expect(failed).not.toHaveBeenCalled();
});

it("shows an import only in its conversation and refuses a second one", async () => {
  const { result } = setup();
  const { importFiles, pending } = result.current.actions;
  let finish!: (value: ContextAttachment[]) => void;
  context.selectFiles.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  let running!: Promise<void>;
  await act(async () => { running = importFiles("a", undefined, vi.fn()); });
  act(() => progress({ phase: "reading", fileName: "x", fileNumber: 1, fileCount: 1 } as ContextFileSelectionProgress));
  expect(result.current.view("a")).toMatchObject({ selectingContextFiles: true, importBusy: false, fileSelectionProgress: { fileName: "x" } });
  expect(result.current.view("b")).toMatchObject({ selectingContextFiles: false, importBusy: true, fileSelectionProgress: undefined });
  expect([pending("a"), pending("b")]).toEqual([true, false]);

  await act(() => importFiles("b", ["/x"], vi.fn()));
  expect(context.importFiles).not.toHaveBeenCalled();

  await act(async () => { finish([file("one")]); await running; });
  expect(result.current.view("b").importBusy).toBe(false);
  expect(result.current.view("a").attachments).toHaveLength(1);
  await act(() => importFiles("b", ["/x"], vi.fn()));
  expect(context.importFiles).toHaveBeenCalledExactlyOnceWith(["/x"], "b");
});

it("reports a failed import to its caller and lets the next one start", async () => {
  const { onError, result } = setup();
  const failed = vi.fn();
  context.selectFiles.mockRejectedValueOnce(new Error("too large"));
  await act(() => result.current.actions.importFiles("a", undefined, failed));
  expect(failed).toHaveBeenCalledExactlyOnceWith("too large");
  expect(onError).not.toHaveBeenCalled();
  expect(result.current.actions.importing()).toBe(false);
});

it("holds back sending only where an operation or parsing runs", async () => {
  const { result } = setup();
  const { add, pending, setBusy } = result.current.actions;
  act(() => setBusy("a", true));
  expect([pending("a"), pending("b")]).toEqual([true, false]);
  expect(result.current.view("b").attachmentOperations).toBe(0);
  act(() => setBusy("a", false));
  expect(pending("a")).toBe(false);

  await act(() => add("b", async () => file("scan", { parsingState: "parsing" }), vi.fn()));
  expect(pending("b")).toBe(true);
  act(() => changed(file("scan")));
  expect(pending("b")).toBe(false);
});

it("clears files and images of one conversation, and forgets a deleted one without saving it", async () => {
  const { result } = setup();
  const { actions } = result.current;
  await act(async () => {
    await actions.add("a", async () => file("one"), vi.fn());
    await actions.add("b", async () => file("two"), vi.fn());
  });
  act(() => {
    actions.addImage("a", { id: "image" } as AssistantArtifact);
    actions.addImage("b", { id: "image" } as AssistantArtifact);
    actions.clear("a");
  });
  expect(result.current.view("a")).toMatchObject({ attachments: [], imageReferences: [] });
  expect(result.current.view("b").imageReferences).toHaveLength(1);
  await actions.saved();
  context.saveDraft.mockClear();
  act(() => actions.discard("b"));
  await actions.saved();
  expect(context.remove).toHaveBeenCalledExactlyOnceWith("two");
  expect(context.saveDraft).not.toHaveBeenCalled();
  expect(result.current.view("b").attachments).toEqual([]);
});
