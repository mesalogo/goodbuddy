import { useMemo, type RefObject, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import type { AssistantProject, ConversationQueueItem } from "../../shared/assistant-contracts";
import type { Conversation } from "./chat-conversation";
import type { ComposerProps } from "./Composer";
import type { ComposerInputElement } from "./composer-input-dom";
import type { ComposerMenuStore } from "./composer-menu-store";
import { toLocalConversationHeader, type ConversationPersistence } from "./conversation-persistence";
import type { ActiveConversationView } from "./conversation-selectors";
import type { ExternalReferenceStore } from "./external-references";
import type { ConversationsUpdate } from "./live-message-store";
import type { AppNotificationInput } from "./notifications";
import { isManagedSshProject } from "./runtime-selection";
import { useStableHandlers } from "./stable-derived-value";
import { useConversationHasBusyTask } from "./task-selectors";
import type { TaskStore } from "./task-store";
import { useComposerActions, type ComposerActions } from "./use-composer-actions";
import type { ConversationAttachments } from "./use-conversation-attachments";
import type { useConversationRuntime } from "./use-conversation-runtime";
import { useRuntimeContextCompaction } from "./use-runtime-native-controls";
import { useVoiceInput } from "./use-voice-input";
import type { ReasoningEffort } from "../../shared/model-reasoning";

/** What the inputs of all windows share. */
export type ConversationComposerHost = Pick<ComposerProps,
  | "assistantExpertOptions" | "composerDrafts" | "conversationHint" | "conversationStore" | "externalInstances"
  | "keyboardHint" | "knowledgeLibraries" | "referenceSources" | "roleSelectionModelLabel" | "runtimeSettings"
  | "supervisorEnabled"
> & Pick<ComposerActions, "openImageViewer" | "openModelSettings" | "openRuntimeSettings" | "openNativeTerminal"> & {
  referenceStore: ExternalReferenceStore;
  taskStore: TaskStore;
  attachments: ConversationAttachments;
  persistence: ConversationPersistence;
  queueItems: readonly ConversationQueueItem[];
  resolveExpert: (expertId: string | undefined) => string;
  /** The project's remote connection is still being restored. */
  projectRecoveryBlocked: (project: AssistantProject | undefined) => boolean;
  resolveReferenceSource: NonNullable<ComposerProps["onResolveReferenceSource"]>;
  /** The voice session is shown and reported in the main window. */
  startVoiceSession: (prepareConversation: () => Promise<string>) => void;
};

export type ConversationComposerInput = {
  host: ConversationComposerHost;
  conversationId: string;
  conversation: ActiveConversationView | undefined;
  project: AssistantProject | undefined;
  projectId: string;
  runtime: ReturnType<typeof useConversationRuntime>;
  inputRef: RefObject<ComposerInputElement | null>;
  attachmentButtonRef: RefObject<HTMLButtonElement | null>;
  runtimeMenuButtonRef: RefObject<HTMLButtonElement | null>;
  menuStore: ComposerMenuStore;
  workspaceView: string;
  contextError: string | undefined;
  setContextError: (message: string | undefined) => void;
  notify: (notification: AppNotificationInput) => void;
  submit: () => void;
  stop: () => void;
  /** Creates the conversation when the input can be used before it exists. */
  prepareConversation?: () => Promise<Conversation>;
};

/** Changes the knowledge libraries one conversation uses. */
export function withKnowledgeLibraryIds(conversationId: string, change: SetStateAction<string[]>): ConversationsUpdate {
  return (current) => current.map((conversation) => {
    if (conversation.id !== conversationId) return conversation;
    const previous = conversation.knowledgeLibraryIds ?? [];
    const next = typeof change === "function" ? change(previous) : change;
    return previous.length === next.length && previous.every((id, index) => id === next[index])
      ? conversation
      : { ...conversation, knowledgeLibraryIds: next, updatedAt: Date.now() };
  });
}

/**
 * Everything the full composer needs to work for one conversation. The main
 * window and every conversation window call it for their own, so whatever the
 * composer gains is available in all of them.
 */
export function useConversationComposer({
  host, conversationId, conversation, project, projectId, runtime, inputRef, attachmentButtonRef,
  runtimeMenuButtonRef, menuStore, workspaceView, contextError, setContextError, notify, submit, stop, prepareConversation,
}: ConversationComposerInput): ComposerProps {
  const { t } = useTranslation("app");
  const { composerDrafts, conversationStore, persistence, queueItems } = host;
  const attachmentActions = host.attachments.actions;
  const setConversations = conversationStore.set;
  const running = conversation?.running ?? false;
  const busy = useConversationHasBusyTask(host.taskStore, conversationId);
  const { voiceListening, voiceRecording, toggleVoiceInput } = useVoiceInput({
    activeId: conversationId,
    notify,
    setInput: (update) => composerDrafts.set(conversationId, update),
    setConversationInput: composerDrafts.set,
  });
  const { runtimeContextCompacting, compactRuntimeContext } = useRuntimeContextCompaction({
    conversation, selection: runtime.selection, available: runtime.runtimeContextCompactAvailable, running,
    ensureConversationHistory: persistence.ensureHistory, setConversations, notify,
  });
  const ownQueueItems = useMemo(
    () => queueItems.filter((item) => item.conversationId === conversationId),
    [conversationId, queueItems],
  );
  const nativeClientContextKey = useMemo(
    () => JSON.stringify([conversationId, projectId, runtime.selection, host.runtimeSettings]),
    [conversationId, host.runtimeSettings, projectId, runtime.selection],
  );

  const onError = (message: string): void => notify({ tone: "error", message });
  const change = (update: (conversation: Conversation) => Conversation, id = conversationId): void =>
    setConversations((current) => current.map((item) => item.id === id ? update(item) : item));
  /** Saves the current selection before Main resolves a launch from the conversation ID. */
  const prepareSavedConversation = async (): Promise<string> => {
    const target = prepareConversation ? await prepareConversation() : conversationStore.getConversation(conversationId);
    if (!target) throw new Error(t("notices.conversationDeleted"));
    const header = toLocalConversationHeader(target);
    await persistence.enqueue(() => window.goodbuddy.conversations.saveLocal([{ header, messages: [] }]));
    return target.id;
  };

  const actions = useComposerActions({
    submit,
    stop,
    selectContextFiles: (paths) => {
      setContextError(undefined);
      void attachmentActions.importFiles(conversationId, paths, onError);
    },
    addContext: (action) => {
      setContextError(undefined);
      void attachmentActions.add(conversationId, action, onError);
    },
    isSelectingContextFiles: attachmentActions.importing,
    setContextError,
    removeAttachment: (attachmentId) => attachmentActions.remove(conversationId, attachmentId),
    removeImageReference: attachmentActions.removeImage,
    restoreQueueItem: async (id, itemId) => {
      await attachmentActions.saved();
      const restored = await window.goodbuddy.conversationQueue.restoreToDraft(itemId, "");
      composerDrafts.set(id, (current) => [current, restored.prompt].filter(Boolean).join("\n\n"));
    },
    interruptQueueItem: (itemId) => window.goodbuddy.conversationQueue.interruptAndRun(itemId),
    removeQueueItem: (itemId) => window.goodbuddy.conversationQueue.remove(itemId),
    queueError: onError,
    toggleVoiceInput,
    startVoiceSession: () => host.startVoiceSession(prepareSavedConversation),
    compactRuntimeContext: () => void compactRuntimeContext(),
    openImageViewer: host.openImageViewer,
    openModelSettings: host.openModelSettings,
    openRuntimeSettings: host.openRuntimeSettings,
    setEnabledKnowledgeLibraryIds: (update) => setConversations(withKnowledgeLibraryIds(conversationId, update)),
    setStoryGraphEnabled: async (id, enabled) => {
      persistence.persist();
      await persistence.enqueue(async () => {
        await window.goodbuddy.conversations.setStoryGraph({ conversationId: id, enabled });
        change((item) => ({ ...item, storyGraphEnabled: enabled, updatedAt: Date.now() }), id);
      });
    },
    setKnowledgeRetrievalMode: (mode) =>
      change((item) => ({ ...item, knowledgeRetrievalMode: mode, updatedAt: Date.now() })),
    selectExpert: (expertId) => change((item) => (item.selectedExpertId ?? "") === expertId
      ? item
      : { ...item, selectedExpertId: expertId || undefined, updatedAt: Date.now() }),
    selectRuntimeAgent: runtime.chooseRuntimeControl,
    selectContinuePreset: runtime.chooseRuntimeControl,
    selectRuntimeAction: runtime.selectRuntimeAction,
    selectReasoningEffort: (effort: ReasoningEffort) => change((item) => {
      // "自动" in the conversation picker means follow the connection
      // default. Keep the override absent so the request layer can fall back
      // to the selected model profile's reasoning setting.
      if (effort === "auto") {
        if (item.reasoningEffort === undefined) return item;
        const conversation = { ...item };
        delete conversation.reasoningEffort;
        return { ...conversation, updatedAt: Date.now() };
      }
      return item.reasoningEffort === effort
        ? item
        : { ...item, reasoningEffort: effort, updatedAt: Date.now() };
    }),
    switchRuntime: (layer) => void runtime.switchRuntime(layer),
    prepareNativeClientConversation: prepareSavedConversation,
    openNativeTerminal: host.openNativeTerminal,
    notify,
  });
  const { resolveReferenceSource } = useStableHandlers({ resolveReferenceSource: host.resolveReferenceSource });

  return {
    ...host.attachments.view(conversationId),
    actions,
    activeProjectId: projectId,
    activeRuntimeSelection: runtime.selection,
    assistantExpertOptions: host.assistantExpertOptions,
    attachmentButtonRef,
    composerDrafts,
    contextError,
    conversationHint: host.conversationHint,
    conversationId,
    conversationStore,
    executionRunning: running || busy,
    externalInstances: host.externalInstances,
    inputRef,
    keyboardHint: host.keyboardHint,
    knowledgeLibraries: host.knowledgeLibraries,
    menuStore,
    nativeClientAvailable: runtime.nativeClientAvailable,
    nativeClientContextKey,
    projectRecoveryBlocked: host.projectRecoveryBlocked(project),
    projectRuntimeSelection: project?.runtimeSelection,
    projectUsesManagedSsh: isManagedSshProject(project),
    directoryHostId: project?.executionSpace?.kind === "ssh" ? project.executionSpace.hostId : undefined,
    queueItems: ownQueueItems,
    runtime: runtime.runtime,
    runtimeActionOptions: runtime.runtimeActionOptions,
    runtimeAgentOptions: runtime.runtimeAgentOptions,
    runtimeContextCompactAvailable: runtime.runtimeContextCompactAvailable,
    runtimeContextCompacting,
    runtimeLabel: runtime.runtimeLabel,
    runtimeProvider: runtime.resolution?.provider,
    roleSelectionModelLabel: host.roleSelectionModelLabel,
    runtimeMenuButtonRef,
    runtimeModelDetail: runtime.runtimeModelDetail,
    runtimeNativeSnapshot: runtime.runtimeNativeSnapshot,
    runtimePresetOptions: runtime.runtimePresetOptions,
    runtimeSettings: host.runtimeSettings,
    runtimeStatusKey: runtime.runtimeStatusKey,
    runtimeSwitching: runtime.runtimeSwitching,
    selectedContinuePreset: runtime.selectedContinuePreset,
    selectedExpertId: host.resolveExpert(conversation?.selectedExpertId),
    selectedRuntimeAgent: runtime.selectedRuntimeAgent,
    selectedRuntimeCommand: runtime.selectedRuntimeCommand,
    supervisorEnabled: host.supervisorEnabled,
    updateAttachmentBusy: attachmentActions.setBusy,
    voiceListening,
    voiceRecording,
    workspaceView,
    referenceStore: host.referenceStore,
    referenceSources: host.referenceSources,
    onResolveReferenceSource: resolveReferenceSource,
  };
}
