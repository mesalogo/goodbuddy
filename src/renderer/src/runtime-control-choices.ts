import { useCallback, useSyncExternalStore } from "react";
import type { RuntimeControl } from "../../shared/contracts";
import { agentRuntimeSelectionKey, type AgentRuntimeSelection } from "../../shared/runtime-selection-contracts";

export type RuntimeControlChoices = ReturnType<typeof createRuntimeControlChoices>;

/**
 * The OpenCode agent or Continue preset of each conversation, for the Runtime
 * it was chosen for. Kept until the app closes and shared by every input: the
 * view panel and conversation windows work in several conversations at once.
 */
export function createRuntimeControlChoices() {
  const choices = new Map<string, { selectionKey: string; value: string }>();
  const listeners = new Set<() => void>();
  const get = (conversationId: string, selectionKey: string): string => {
    const choice = choices.get(conversationId);
    return choice?.selectionKey === selectionKey ? choice.value : "";
  };
  return {
    get,
    choose(conversationId: string, selectionKey: string, value: string): void {
      choices.set(conversationId, { selectionKey, value });
      for (const listener of listeners) listener();
    },
    /** The agent or preset for the next message of any conversation. */
    controlFor(conversationId: string, target: AgentRuntimeSelection): RuntimeControl | undefined {
      const value = get(conversationId, agentRuntimeSelectionKey(target));
      if (!value) return undefined;
      if (target.provider === "opencode") return { provider: "opencode", agent: value };
      return target.provider === "continue" ? { provider: "continue", presetId: value } : undefined;
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export function useRuntimeControlChoice(store: RuntimeControlChoices, conversationId: string, selectionKey: string): string {
  return useSyncExternalStore(store.subscribe, useCallback(
    () => store.get(conversationId, selectionKey), [store, conversationId, selectionKey]));
}
