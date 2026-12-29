import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentRuntimeStatus, RuntimeSettings } from "../../shared/contracts";
import { createConversationStore } from "./conversation-store";
import { useActiveConversationView } from "./conversation-selectors";
import type { Conversation } from "./chat-conversation";
import { createLiveMessageStore } from "./live-message-store";
import { createRuntimeControlChoices } from "./runtime-control-choices";
import { useConversationRuntime } from "./use-conversation-runtime";

const one = "00000000-0000-4000-8000-000000000001";
const two = "00000000-0000-4000-8000-000000000002";
const settings = {
  provider: "model", defaultModelProfileId: one,
  modelProfiles: [one, two].map(id => ({ id, name: id, modelName: id, protocol: "openai-chat" })),
} as unknown as RuntimeSettings;
const status = (change: Partial<AgentRuntimeStatus> = {}): AgentRuntimeStatus =>
  ({ id: "model", label: "Model", available: true, supportsToolExecution: false, detail: "", ...change }) as AgentRuntimeStatus;
const getStatus = vi.fn<() => Promise<AgentRuntimeStatus>>();
const notify = vi.fn();
const onUnavailable = vi.fn();

const setup = () => {
  const store = createConversationStore(["a", "b"].map(id =>
    ({ id, title: id, updatedAt: 0, messages: [] }) as Conversation), createLiveMessageStore());
  const shared = {
    project: undefined, projectId: "", settings, uninstalled: [], choices: createRuntimeControlChoices(), setInput: vi.fn(),
    inputRef: { current: null }, menuButtonRef: { current: null }, closeRuntimeMenu: vi.fn(),
    setConversations: store.set, notify, onUnavailable,
  };
  const hook = renderHook(() => useConversationRuntime({
    ...shared, conversationId: "a", conversation: useActiveConversationView(store, "a"),
  }));
  return { ...hook, store };
};

beforeEach(() => {
  vi.clearAllMocks();
  getStatus.mockReset().mockResolvedValue(status());
  vi.stubGlobal("goodbuddy", { agent: { getStatus } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("blocks sending until the status of the Runtime in effect is known", async () => {
  const { result } = setup();
  expect(result.current.blockedReason).toBe("Agent Runtime 正在加载，请稍后重试");
  await waitFor(() => expect(result.current.blockedReason).toBeUndefined());
  expect(notify).not.toHaveBeenCalled();
});

it("reports an unavailable Runtime and says why nothing can be sent", async () => {
  getStatus.mockResolvedValue(status({ available: false, detail: "no key" }));
  const { result } = setup();
  await waitFor(() => expect(result.current.blockedReason).toContain("no key"));
  expect(notify).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tone: "error" }));
  expect(onUnavailable).toHaveBeenCalledOnce();
});

it("switches only its own conversation", async () => {
  const { result, store } = setup();
  await waitFor(() => expect(result.current.blockedReason).toBeUndefined());
  await act(() => result.current.switchRuntime({ provider: "model", model: { kind: "profile", profileId: two } }));
  expect(result.current.selection).toMatchObject({ provider: "model", profileId: two });
  expect(result.current.blockedReason).toBeUndefined();
  expect(store.getConversation("b")?.runtimeSelection).toBeUndefined();
});

it("keeps the Runtime when the new one cannot be read", async () => {
  const { result, store } = setup();
  await waitFor(() => expect(result.current.blockedReason).toBeUndefined());
  getStatus.mockRejectedValueOnce(new Error("offline"));
  await act(() => result.current.switchRuntime({ provider: "model", model: { kind: "profile", profileId: two } }));
  expect(store.getConversation("a")?.runtimeSelection).toBeUndefined();
  expect(result.current.runtimeSwitching).toBe(false);
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ tone: "error", message: "offline" }));
});
