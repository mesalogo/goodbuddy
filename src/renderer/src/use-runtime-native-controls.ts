import { useCallback, useEffect, useMemo, useRef, useState, type RefObject, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import type {
  RuntimeControl,
  RuntimeCustomizationSettings,
  RuntimeNativeSnapshot,
} from "../../shared/contracts";
import {
  agentRuntimeSelectionKey,
  type AgentRuntimeSelection,
} from "../../shared/runtime-selection-contracts";
import { buildRuntimeHistory } from "../../shared/runtime-history";
import { applyManualCompaction } from "./agent-event-handler";
import type { ComposerInputElement } from "./composer-input-dom";
import type { ComposerMenuOption, RuntimeActionChoice } from "./ComposerMenuSelect";
import { resizeComposerTextarea } from "./composer-textarea";
import type { ActiveConversationView } from "./conversation-selectors";
import type { ConversationsUpdate } from "./live-message-store";
import type { AppNotificationInput } from "./notifications";
import type { Conversation } from "./chat-conversation";

export type RuntimeNativeControlsInput = {
  activeId: string;
  projectId: string | undefined;
  remote: boolean;
  managedSsh: boolean;
  selection: AgentRuntimeSelection | undefined;
  selectionKey: string;
  /** Latest selection, read when the native scope changes. */
  selectionRef: RefObject<AgentRuntimeSelection | undefined>;
  setInput: (update: SetStateAction<string>) => void;
  inputRef: RefObject<ComposerInputElement | null>;
};

/**
 * OpenCode and Continue composer controls: the native inventory (agents,
 * commands, prompts) and presets of the active Runtime, plus the per-
 * conversation choices. Inventories are cached per scope and retried once
 * when a load fails.
 */
export function useRuntimeNativeControls({
  activeId,
  projectId,
  remote,
  managedSsh,
  selection,
  selectionKey,
  selectionRef,
  setInput,
  inputRef,
}: RuntimeNativeControlsInput) {
  const { t } = useTranslation("app");
  const [runtimeCustomization, setRuntimeCustomization] =
    useState<RuntimeCustomizationSettings>();
  const [runtimeNativeSnapshot, setRuntimeNativeSnapshot] =
    useState<RuntimeNativeSnapshot>();
  const runtimeNativeCacheRef = useRef(
    new Map<
      string,
      {
        customization: RuntimeCustomizationSettings;
        snapshot: RuntimeNativeSnapshot;
      }
    >(),
  );
  const runtimeNativeRetryScopesRef = useRef(new Set<string>());
  const [runtimeNativeRetry, setRuntimeNativeRetry] = useState(0);
  // The OpenCode agent or Continue preset of each conversation, for the Runtime it was
  // chosen for. Kept until the app closes: the view panel and conversation windows work in
  // several conversations at once.
  const [choices, setChoices] =
    useState<Readonly<Record<string, { selectionKey: string; value: string }>>>({});
  const [selectedRuntimeCommand, setSelectedRuntimeCommand] = useState("");
  const runtimeCustomizationRequestRef = useRef(0);
  const provider = selection?.provider;
  const choice = choices[activeId];
  const chosen = choice?.selectionKey === selectionKey ? choice.value : "";
  const selectedRuntimeAgent = provider === "opencode" ? chosen : "";
  const selectedContinuePreset = provider === "continue" ? chosen : "";
  const chooseRuntimeControl = useCallback(
    (value: string): void =>
      setChoices((current) => ({ ...current, [activeId]: { selectionKey, value } })),
    [activeId, selectionKey],
  );
  /** The agent or preset for the next message of any conversation. */
  const runtimeControlFor = (
    conversationId: string,
    target: AgentRuntimeSelection,
  ): RuntimeControl | undefined => {
    const made = choices[conversationId];
    if (!made?.value || made.selectionKey !== agentRuntimeSelectionKey(target)) return undefined;
    if (target.provider === "opencode") return { provider: "opencode", agent: made.value };
    return target.provider === "continue"
      ? { provider: "continue", presetId: made.value }
      : undefined;
  };

  // Conversation refreshes replace the conversation object, so the runtime
  // selection identity changes without the selection itself changing. Keying
  // this effect on the resolved scope keeps the runtime controls mounted
  // instead of clearing and refetching the snapshot on every refresh.
  const runtimeNativeScopeKey = [
    remote ? "remote" : "local",
    managedSsh ? "managed-ssh" : "direct",
    projectId ?? "",
    selectionKey,
  ].join("\u0000");
  const runtimeNativeScopeKeyRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setSelectedRuntimeCommand("");
      }
    });
    return () => { cancelled = true; };
  }, [activeId, runtimeNativeScopeKey]);

  useEffect(() => {
    if (runtimeNativeScopeKeyRef.current === runtimeNativeScopeKey) {
      return;
    }
    if (
      runtimeNativeScopeKeyRef.current !== undefined &&
      runtimeNativeScopeKeyRef.current !== runtimeNativeScopeKey
    ) {
      runtimeNativeRetryScopesRef.current.delete(runtimeNativeScopeKey);
    }
    runtimeNativeScopeKeyRef.current = runtimeNativeScopeKey;
    const current = selectionRef.current;
    const cached = runtimeNativeCacheRef.current.get(runtimeNativeScopeKey);
    const requestId = runtimeCustomizationRequestRef.current + 1;
    runtimeCustomizationRequestRef.current = requestId;
    queueMicrotask(() => {
      if (runtimeCustomizationRequestRef.current !== requestId) {
        return;
      }
      setRuntimeNativeSnapshot(cached?.snapshot);
      setRuntimeCustomization(cached?.customization);
    });
    if (
      !current ||
      remote ||
      managedSsh ||
      (current.provider !== "opencode" && current.provider !== "continue")
    ) {
      return;
    }
    const nativeProvider = current.provider;
    void Promise.all([
      window.goodbuddy.runtimeCustomization.getSettings(),
      window.goodbuddy.runtimeCustomization.getNativeSnapshot({
        provider: nativeProvider,
        ...("profileId" in current && current.profileId
          ? { profileId: current.profileId }
          : {}),
        ...(projectId ? { projectId } : {}),
      }),
    ])
      .then(([customization, snapshot]) => {
        if (runtimeCustomizationRequestRef.current !== requestId) {
          return;
        }
        if (
          snapshot.inventoryStatus === "unavailable" ||
          snapshot.inventoryStatus === "partial"
        ) {
          // Keep a healthy cached inventory; otherwise retain usable partial data.
          runtimeNativeCacheRef.current.set(
            runtimeNativeScopeKey,
            cached?.snapshot.available ? cached : { customization, snapshot },
          );
          throw new Error(snapshot.detail);
        }
        setRuntimeCustomization(customization);
        setRuntimeNativeSnapshot(snapshot);
        runtimeNativeCacheRef.current.set(runtimeNativeScopeKey, {
          customization,
          snapshot,
        });
        runtimeNativeRetryScopesRef.current.delete(runtimeNativeScopeKey);
      })
      .catch(() => {
        if (runtimeCustomizationRequestRef.current === requestId) {
          const retained = runtimeNativeCacheRef.current.get(runtimeNativeScopeKey);
          setRuntimeCustomization(retained?.customization);
          setRuntimeNativeSnapshot(retained?.snapshot);
          runtimeNativeScopeKeyRef.current = undefined;
          if (!runtimeNativeRetryScopesRef.current.has(runtimeNativeScopeKey)) {
            runtimeNativeRetryScopesRef.current.add(runtimeNativeScopeKey);
            setRuntimeNativeRetry((value) => value + 1);
          }
        }
      });
  }, [
    remote,
    managedSsh,
    projectId,
    runtimeNativeRetry,
    runtimeNativeScopeKey,
    selectionRef,
  ]);

  const runtimeAgentOptions = useMemo<ComposerMenuOption<string>[]>(() => {
    if (provider !== "opencode" || !runtimeNativeSnapshot) {
      return [];
    }
    const configuredDefault = runtimeCustomization?.opencode.defaultAgent;
    return [
      {
        value: "",
        label: configuredDefault
          ? t("composer.runtimeControls.configuredAgent", {
              name: configuredDefault,
            })
          : t("composer.runtimeControls.runtimeDefaultAgent"),
        description: t(
          "composer.runtimeControls.runtimeDefaultAgentDescription",
        ),
      },
      ...runtimeNativeSnapshot.agents
        .filter(
          (agent) =>
            !agent.hidden && (agent.mode === "primary" || agent.mode === "all"),
        )
        .map((agent) => ({
          value: agent.id,
          label: agent.name,
          description:
            agent.description ?? t("composer.runtimeControls.agentDescription"),
        })),
    ];
  }, [
    provider,
    runtimeCustomization?.opencode.defaultAgent,
    runtimeNativeSnapshot,
    t,
  ]);

  const runtimePresetOptions = useMemo<ComposerMenuOption<string>[]>(() => {
    if (provider !== "continue" || !runtimeCustomization) {
      return [];
    }
    return [
      {
        value: "",
        label: t("composer.runtimeControls.noPreset"),
        description: t("composer.runtimeControls.noPresetDescription"),
      },
      ...runtimeCustomization.continue.presets.map((preset) => ({
        value: preset.id,
        label: preset.name,
        description:
          preset.description ??
          t("composer.runtimeControls.presetDescription", {
            rules: preset.rules.filter((rule) => rule.enabled).length,
            prompts: preset.prompts.length,
          }),
      })),
    ];
  }, [provider, runtimeCustomization, t]);

  const runtimeActionOptions = useMemo<RuntimeActionChoice[]>(() => {
    if (!runtimeNativeSnapshot) {
      return [];
    }
    const nativePrompts = runtimeNativeSnapshot.prompts;
    const selectedPreset =
      provider === "continue"
        ? runtimeCustomization?.continue.presets.find(
            (preset) =>
              preset.id ===
              (selectedContinuePreset ||
                runtimeCustomization.continue.defaultPresetId),
          )
        : undefined;
    return [
      {
        value: "",
        label: t("composer.runtimeControls.noAction"),
        description: t("composer.runtimeControls.noActionDescription"),
      },
      ...(provider === "opencode"
        ? runtimeNativeSnapshot.commands.map((command) => ({
            value: JSON.stringify(["command", command.id]),
            label: `/${command.name}`,
            description:
              command.description ??
              t("composer.runtimeControls.commandDescription"),
            action: {
              type: "command" as const,
              id: command.id,
            },
          }))
        : []),
      ...nativePrompts.map((prompt) => ({
        value: JSON.stringify(["native-prompt", prompt.id]),
        label: prompt.name,
        description:
          prompt.description ?? t("composer.runtimeControls.promptDescription"),
        action: {
          type: "prompt" as const,
          prompt: prompt.prompt,
        },
      })),
      ...(selectedPreset?.prompts.map((prompt) => ({
        value: JSON.stringify(["preset-prompt", selectedPreset.id, prompt.id]),
        label: prompt.name,
        description:
          prompt.description ?? t("composer.runtimeControls.promptDescription"),
        action: {
          type: "prompt" as const,
          prompt: prompt.prompt,
        },
      })) ?? []),
    ];
  }, [
    provider,
    runtimeCustomization,
    runtimeNativeSnapshot,
    selectedContinuePreset,
    t,
  ]);

  const selectRuntimeAction = useCallback(
    (value: string): void => {
      if (!value) {
        setSelectedRuntimeCommand("");
        return;
      }
      const choice = runtimeActionOptions.find(
        (candidate) => candidate.value === value,
      );
      if (choice?.action?.type === "command") {
        setSelectedRuntimeCommand(choice.action.id);
        return;
      }
      if (choice?.action?.type === "prompt") {
        setInput(choice.action.prompt);
        setSelectedRuntimeCommand("");
        requestAnimationFrame(() => {
          resizeComposerTextarea(inputRef.current);
          inputRef.current?.focus();
        });
      }
    },
    [inputRef, runtimeActionOptions, setInput],
  );

  return {
    runtimeNativeSnapshot,
    runtimeAgentOptions,
    runtimePresetOptions,
    runtimeActionOptions,
    selectedRuntimeAgent,
    selectedRuntimeCommand,
    setSelectedRuntimeCommand,
    selectedContinuePreset,
    chooseRuntimeControl,
    runtimeControlFor,
    selectRuntimeAction,
  };
}

export type RuntimeContextCompactionInput = {
  conversation: ActiveConversationView | undefined;
  selection: AgentRuntimeSelection | undefined;
  /** The active Runtime supports manual compaction for this conversation. */
  available: boolean;
  running: boolean;
  ensureConversationHistory: (conversationId: string) => Promise<Conversation>;
  setConversations: (update: ConversationsUpdate) => void;
  notify: (notification: AppNotificationInput) => void;
};

/** The composer's manual "compact context" action for the active conversation. */
export function useRuntimeContextCompaction({
  conversation,
  selection,
  available,
  running,
  ensureConversationHistory,
  setConversations,
  notify,
}: RuntimeContextCompactionInput): {
  runtimeContextCompacting: boolean;
  compactRuntimeContext: () => Promise<void>;
} {
  const { t } = useTranslation("app");
  const [runtimeContextCompacting, setRuntimeContextCompacting] =
    useState(false);

  const compactRuntimeContext = async (): Promise<void> => {
    if (
      !conversation ||
      !selection ||
      !available ||
      runtimeContextCompacting ||
      running
    ) {
      return;
    }
    let completeConversation: Conversation;
    try { completeConversation = await ensureConversationHistory(conversation.id); }
    catch {
      notify({ tone: "error", message: t("notices.remoteConversationRefreshFailed") });
      return;
    }
    const history = buildRuntimeHistory(completeConversation.messages);
    if (history.length < 2) {
      notify({
        tone: "info",
        message: t("composer.context.nothingToCompact"),
        dedupeKey: "runtime-context-compact",
      });
      return;
    }
    const requestId = crypto.randomUUID();
    setRuntimeContextCompacting(true);
    try {
      const result = await window.goodbuddy.agent.compactConversation({
        requestId,
        conversationId: conversation.id,
        projectId: conversation.projectId,
        runtimeSelection: selection,
        history: history.map((message) => ({
          role: message.role,
          content: message.content,
        })),
        historyMessageIds: history.map((message) => message.id),
        contextCompressionState: conversation.contextCompressionState,
      });
      if (result.contextCompressionState || result.compacted) {
        setConversations((current) => current.map((item) =>
          item.id === conversation.id
            ? applyManualCompaction(item, {
                history,
                result,
                provider: selection.provider,
                previousState: conversation.contextCompressionState,
                runtimeSelectionKey: agentRuntimeSelectionKey(selection),
              })
            : item));
      }
      notify({
        tone: result.compacted ? "success" : "info",
        message: result.detail,
        dedupeKey: "runtime-context-compact",
      });
    } catch (reason) {
      notify({
        tone: "error",
        message:
          reason instanceof Error
            ? reason.message
            : t("composer.context.compactFailed"),
        dedupeKey: "runtime-context-compact",
      });
    } finally {
      setRuntimeContextCompacting(false);
    }
  };

  return { runtimeContextCompacting, compactRuntimeContext };
}
