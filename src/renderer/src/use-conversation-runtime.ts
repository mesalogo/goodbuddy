import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import type { AssistantProject } from "../../shared/assistant-contracts";
import type { AgentRuntimeStatus, RuntimeSettings } from "../../shared/contracts";
import {
  agentRuntimeSelectionKey,
  compactRuntimeSelectionLayer,
  type AgentRuntimeProvider,
  type RuntimeSelectionLayer,
} from "../../shared/runtime-selection-contracts";
import type { ComposerInputElement } from "./composer-input-dom";
import type { ActiveConversationView } from "./conversation-selectors";
import type { ConversationsUpdate } from "./live-message-store";
import type { AppNotificationInput } from "./notifications";
import type { RuntimeControlChoices } from "./runtime-control-choices";
import { isManagedSshProject, resolveConversationRuntime, runtimeChoiceLabel, runtimeModelDetail } from "./runtime-selection";
import { useRuntimeNativeControls } from "./use-runtime-native-controls";
import { requestFrame } from "./window-document";

export type ConversationRuntimeInput = {
  /** Set before the conversation itself exists. */
  conversationId: string;
  conversation: ActiveConversationView | undefined;
  project: AssistantProject | undefined;
  projectId: string;
  settings: RuntimeSettings | undefined;
  /** Runtimes uninstalled in the Application Center fall back like incompatible choices. */
  uninstalled: readonly AgentRuntimeProvider[];
  choices: RuntimeControlChoices;
  setInput: (update: SetStateAction<string>) => void;
  inputRef: RefObject<ComposerInputElement | null>;
  menuButtonRef: RefObject<HTMLButtonElement | null>;
  closeRuntimeMenu: () => void;
  setConversations: (update: ConversationsUpdate) => void;
  notify: (notification: AppNotificationInput) => void;
  /** The Runtime in effect cannot be used. */
  onUnavailable?: () => void;
};

/**
 * The Runtime one input works with: which one is in effect, whether it can be
 * used, its native controls and switching it. The main window and every
 * conversation window have one of their own.
 */
export function useConversationRuntime({
  conversationId, conversation, project, projectId, settings, uninstalled, choices,
  setInput, inputRef, menuButtonRef, closeRuntimeMenu, setConversations, notify, onUnavailable,
}: ConversationRuntimeInput) {
  const { t } = useTranslation("app");
  const tRef = useRef(t);
  useLayoutEffect(() => { tRef.current = t; }, [t]);
  const [runtime, setRuntime] = useState<AgentRuntimeStatus>();
  const [runtimeStatusKey, setRuntimeStatusKey] = useState("");
  const [runtimeSwitching, setRuntimeSwitching] = useState(false);
  const statusRequestRef = useRef(0);
  const switchGenerationRef = useRef(0);
  const statusCacheRef = useRef<{ key: string; settings: RuntimeSettings }>(undefined);

  const layer = conversation?.runtimeSelection;
  const resolution = useMemo(
    () => settings ? resolveConversationRuntime(project, layer, settings, uninstalled) : undefined,
    [layer, project, settings, uninstalled],
  );
  // Resolved selections are always concrete, so their key already reflects the model in effect.
  const selection = resolution?.selection;
  const selectionKey = selection ? agentRuntimeSelectionKey(selection) : "";
  const selectionRef = useRef(selection);
  useEffect(() => { selectionRef.current = selection; }, [selection]);

  const nativeControls = useRuntimeNativeControls({
    activeId: conversationId, projectId, remote: Boolean(conversation?.remote), managedSsh: isManagedSshProject(project),
    selection, selectionKey, selectionRef, choices, setInput, inputRef,
  });

  useEffect(() => {
    switchGenerationRef.current += 1;
    const generation = switchGenerationRef.current;
    queueMicrotask(() => {
      if (switchGenerationRef.current === generation) setRuntimeSwitching(false);
    });
  }, [conversationId]);

  /** Uses a status that was read together with the settings, instead of reading it again. */
  const adoptStatus = useCallback((key: string, from: RuntimeSettings, status: AgentRuntimeStatus): void => {
    statusCacheRef.current = { key, settings: from };
    setRuntime(status);
    setRuntimeStatusKey(key);
  }, []);

  useEffect(() => {
    const current = selectionRef.current;
    if (!current || !settings) return;
    if (statusCacheRef.current?.key === selectionKey && statusCacheRef.current.settings === settings) return;
    statusCacheRef.current = { key: selectionKey, settings };
    const requestId = statusRequestRef.current + 1;
    statusRequestRef.current = requestId;
    setRuntimeSwitching(false);
    setRuntimeStatusKey("");
    void window.goodbuddy.agent.getStatus(current).then((status) => {
      if (statusRequestRef.current !== requestId) return;
      setRuntime(status);
      setRuntimeStatusKey(selectionKey);
      if (status.available) return;
      notify({
        tone: "error",
        message: tRef.current("runtime.selectionUnavailable", { label: status.label, detail: status.detail }),
        dedupeKey: "runtime-status",
      });
      onUnavailable?.();
    }).catch((reason: unknown) => {
      if (statusRequestRef.current !== requestId) return;
      const detail = reason instanceof Error ? reason.message : tRef.current("runtime.errors.readStatus");
      setRuntime({
        id: "setup",
        label: tRef.current("runtime.unavailable"),
        available: false,
        supportsToolExecution: false,
        detail,
      });
      setRuntimeStatusKey(selectionKey);
      notify({ tone: "error", message: detail, dedupeKey: "runtime-status" });
    });
  }, [selectionKey, settings, notify, onUnavailable]);

  /** Writes the conversation layer (undefined = follow the project) and refreshes status. */
  const switchRuntime = useCallback(async (change: RuntimeSelectionLayer | undefined): Promise<void> => {
    if (!settings || !conversation || runtimeSwitching) return;
    const nextLayer = compactRuntimeSelectionLayer(change);
    const resolved = resolveConversationRuntime(project, nextLayer, settings, uninstalled);
    menuButtonRef.current?.focus();
    setRuntimeSwitching(true);
    closeRuntimeMenu();
    const requestId = statusRequestRef.current + 1;
    statusRequestRef.current = requestId;
    const generation = switchGenerationRef.current;
    const outdated = (): boolean =>
      statusRequestRef.current !== requestId || switchGenerationRef.current !== generation;
    try {
      const status = await window.goodbuddy.agent.getStatus(resolved.selection);
      if (outdated()) return;
      const label = runtimeChoiceLabel(resolved, settings, status, tRef.current);
      setConversations((current) => current.map((item) => item.id === conversation.id
        ? { ...item, runtimeSelection: nextLayer, updatedAt: Date.now() }
        : item));
      adoptStatus(agentRuntimeSelectionKey(resolved.selection), settings, status);
      notify({
        tone: status.available ? "success" : "error",
        message: status.available
          ? tRef.current("runtime.switched", { label })
          : tRef.current("runtime.selectionUnavailable", { label, detail: status.detail }),
        dedupeKey: "runtime-switch",
      });
    } catch (reason) {
      if (outdated()) return;
      notify({
        tone: "error",
        message: reason instanceof Error ? reason.message : tRef.current("runtime.errors.switch"),
        dedupeKey: "runtime-switch",
      });
    } finally {
      if (!outdated()) {
        setRuntimeSwitching(false);
        requestFrame(menuButtonRef.current?.ownerDocument, () => menuButtonRef.current?.focus());
      }
    }
  }, [adoptStatus, closeRuntimeMenu, conversation, menuButtonRef, notify, project, runtimeSwitching, setConversations, settings, uninstalled]);

  const provider = selection?.provider;
  const runtimeLabel = runtimeChoiceLabel(resolution, settings, runtime, t);
  return {
    ...nativeControls,
    runtime,
    runtimeStatusKey,
    runtimeSwitching,
    resolution,
    selection,
    selectionKey,
    runtimeLabel,
    /** Why no message can be sent with this Runtime now. */
    blockedReason: !runtime ? t("runtime.loadingRetry")
      : runtimeSwitching || runtimeStatusKey !== selectionKey ? t("runtime.updatingRetry")
        : runtime.available ? undefined
          : t("runtime.selectionUnavailable", { label: runtimeLabel, detail: runtime.detail }),
    // The model ID stays in the accessible name and tooltip; the visible label stays short.
    runtimeModelDetail: resolution && settings
      ? runtimeModelDetail(resolution.provider, resolution.model, settings, t)
      : undefined,
    runtimeContextCompactAvailable: selection?.provider === "model"
      ? !conversation?.remote && settings?.modelProfiles.some((profile) =>
          profile.id === selection.profileId && profile.protocol !== "openai-images-generations") === true
      : (provider === "opencode" || provider === "continue") &&
        nativeControls.runtimeNativeSnapshot?.context.manualCompact === true,
    nativeClientAvailable: project?.executionSpace.kind === "local" &&
      (provider === "continue" || provider === "opencode" || provider === "pi" || provider === "deepseek-harness"),
    adoptStatus,
    switchRuntime,
  };
}
