import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { agentRuntimeSelectionKey, type AgentRuntimeSelection } from "../../shared/runtime-selection-contracts";
import { createRuntimeControlChoices, type RuntimeControlChoices } from "./runtime-control-choices";
import { useRuntimeNativeControls } from "./use-runtime-native-controls";

const opencode = { provider: "opencode" } as AgentRuntimeSelection;
const continueRuntime = { provider: "continue" } as AgentRuntimeSelection;
let choices: RuntimeControlChoices;
const setup = () => renderHook(({ activeId, selection }: { activeId: string; selection: AgentRuntimeSelection }) =>
  useRuntimeNativeControls({
    activeId, projectId: "project", remote: false, managedSsh: false, selection,
    selectionKey: agentRuntimeSelectionKey(selection), selectionRef: { current: selection }, choices,
    setInput: vi.fn(), inputRef: { current: null },
  }), { initialProps: { activeId: "a", selection: opencode } });

beforeEach(() => {
  choices = createRuntimeControlChoices();
  vi.stubGlobal("goodbuddy", {
    runtimeCustomization: {
      getSettings: vi.fn(async () => ({ opencode: {}, continue: { presets: [] } })),
      getNativeSnapshot: vi.fn(async () => ({
        available: true, inventoryStatus: "available", agents: [], commands: [], prompts: [],
      })),
    },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("remembers the agent of each conversation, whichever one is active", async () => {
  const { result, rerender } = setup();
  await waitFor(() => expect(result.current.runtimeNativeSnapshot).toBeDefined());
  act(() => result.current.chooseRuntimeControl("plan"));
  expect(result.current.selectedRuntimeAgent).toBe("plan");

  rerender({ activeId: "b", selection: opencode });
  await waitFor(() => expect(result.current.runtimeNativeSnapshot).toBeDefined());
  expect(result.current.selectedRuntimeAgent).toBe("");
  expect(choices.controlFor("a", opencode)).toEqual({ provider: "opencode", agent: "plan" });
  expect(choices.controlFor("b", opencode)).toBeUndefined();

  rerender({ activeId: "a", selection: opencode });
  expect(result.current.selectedRuntimeAgent).toBe("plan");
});

it("uses a choice only with the Runtime it was made for", async () => {
  const { result, rerender } = setup();
  act(() => result.current.chooseRuntimeControl("plan"));
  rerender({ activeId: "a", selection: continueRuntime });
  await waitFor(() => expect(result.current.runtimeNativeSnapshot).toBeDefined());
  expect(result.current.selectedContinuePreset).toBe("");
  expect(choices.controlFor("a", continueRuntime)).toBeUndefined();
  act(() => result.current.chooseRuntimeControl("review"));
  expect(choices.controlFor("a", continueRuntime)).toEqual({ provider: "continue", presetId: "review" });
});
