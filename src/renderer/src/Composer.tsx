import {
  Bot,
  BrainCircuit,
  ChevronDown,
  FileText,
  Folder,
  FoldVertical,
  Library,
  LoaderCircle,
  Mic,
  Network,
  Paperclip,
  Plus,
  Send,
  SlidersHorizontal,
  Square,
  TerminalSquare,
  X,
} from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import { ComposerContextRing } from "./ComposerContextRing";
import type {
  AgentRuntimeStatus,
  ContextAttachment,
  ContextFileSelectionProgress,
  KnowledgeSnapshot,
  RuntimeNativeSnapshot,
  RuntimeSettings,
} from "../../shared/contracts";
import {
  defaultContextCompressionSettings,
  maximumPastedImageBytes,
} from "../../shared/contracts";
import type {
  AssistantArtifact,
  ConversationQueueItem,
} from "../../shared/assistant-contracts";
import type { ExternalKnowledgeInstanceSummary } from "../../shared/external-knowledge-contracts";
import { getEffectiveContextTriggerTokens } from "../../shared/context-window";
import {
  agentRuntimeSelectionKey,
  type AgentRuntimeProvider,
  type AgentRuntimeSelection,
  type RuntimeSelectionLayer,
} from "../../shared/runtime-selection-contracts";
import { runtimeProviderLabel } from "./runtime-selection";
import { RuntimeBrandIcon } from "./RuntimeBrandIcon";
import type { TerminalSnapshot } from "../../shared/terminal-contracts";
import { AttachmentActions, AttachmentStatus } from "./AttachmentActions";
import { directoryStorageKey, readDirectories, mergeDirectories } from './conversation-directories';
import { AttachmentPicker } from './AttachmentPicker';
import { useImageInputCapability } from "./use-image-input-capability";
import { AttachmentResultButton } from "./AttachmentResultButton";
import {
  ComposerDraftEffect,
  ComposerDraftHasText,
  ComposerDraftText,
  type ComposerDraftStore,
} from "./composer-draft-store";
import {
  closedComposerMenus,
  useComposerMenus,
  type ComposerMenuStore,
} from "./composer-menu-store";
import {
  ComposerMenuSelect,
  type ComposerMenuOption,
  type RuntimeActionChoice,
} from "./ComposerMenuSelect";
import { formatAttachmentSize, resizeComposerTextarea } from "./composer-textarea";
import { ComposerInput } from "./ComposerInput";
import { composerInputValue, composerSelection, composerRange, isComposerTextarea, setComposerSelection, type ComposerInputElement } from './composer-input-dom';
import { ExternalReferenceMenu } from "./ExternalReferenceMenu";
import { createPersonaReferenceStore } from "./persona-reference-store";
import { textareaCaretPosition } from "./textarea-caret";
import {
  activeMention,
  createExternalReferenceStore,
  referenceKey,
  useExternalReferences,
  referenceToken,
  referencesInDraft,
  type ExternalDocumentReference,
  type ExternalReferenceProvider,
  type ExternalReferenceSources,
  type ExternalReferenceStore,
} from "./external-references";
import { useComposerConversationView } from "./conversation-selectors";
import type { ConversationStore } from "./conversation-store";
import { ConversationInputQueue } from "./ConversationInputQueue";
import { ImageCapabilityNotice } from "./ImageCapabilityNotice";
import { RuntimeModelPicker } from "./RuntimeModelPicker";
import { RuntimeNativeClientActions } from "./RuntimeNativeClientActions";
import { formatCompactTokens } from "./token-format";
import { VoiceSessionButton } from "./VoiceSessionBar";
import type { ComposerActions } from "./use-composer-actions";
import { SegmentedControl } from "./WorkspacePrimitives";
import { isNode, requestFrame, useWindowDocument } from "./window-document";
import { reasoningOptions, type ReasoningEffort } from "../../shared/model-reasoning";

export type ComposerProps = {
  /** One line: "+", the text and the send button. Every other control moves into the menu of "+". */
  compact?: boolean;
  actions: ComposerActions;
  activeProjectId: string;
  activeRuntimeSelection: AgentRuntimeSelection | undefined;
  assistantExpertOptions: readonly ComposerMenuOption<string>[];
  attachmentButtonRef: RefObject<HTMLButtonElement | null>;
  attachmentOperations: number;
  attachments: readonly ContextAttachment[];
  composerDrafts: ComposerDraftStore;
  contextError: string | undefined;
  conversationHint: string;
  conversationId: string;
  conversationStore: ConversationStore;
  executionRunning: boolean;
  externalInstances: readonly ExternalKnowledgeInstanceSummary[];
  fileSelectionProgress: ContextFileSelectionProgress | undefined;
  imageReferences: readonly AssistantArtifact[];
  inputRef: RefObject<ComposerInputElement | null>;
  keyboardHint: string;
  knowledgeLibraries: KnowledgeSnapshot["libraries"];
  menuStore: ComposerMenuStore;
  nativeClientAvailable: boolean;
  nativeClientContextKey: string;
  projectRecoveryBlocked: boolean;
  projectRuntimeSelection: RuntimeSelectionLayer | undefined;
  projectUsesManagedSsh: boolean;
  directoryHostId?: string;
  queueItems: ConversationQueueItem[];
  runtime: AgentRuntimeStatus | undefined;
  runtimeActionOptions: readonly RuntimeActionChoice[];
  runtimeAgentOptions: readonly ComposerMenuOption<string>[];
  runtimeContextCompactAvailable: boolean;
  runtimeContextCompacting: boolean;
  runtimeLabel: string;
  /** Runtime in effect; shown as a one-letter badge next to the model name. */
  runtimeProvider?: AgentRuntimeProvider;
  roleSelectionModelLabel?: string;
  runtimeMenuButtonRef: RefObject<HTMLButtonElement | null>;
  runtimeModelDetail: string | undefined;
  runtimeNativeSnapshot: RuntimeNativeSnapshot | undefined;
  runtimePresetOptions: readonly ComposerMenuOption<string>[];
  runtimeSettings: RuntimeSettings | undefined;
  runtimeStatusKey: string;
  runtimeSwitching: boolean;
  selectedContinuePreset: string;
  selectedExpertId: string;
  selectedRuntimeAgent: string;
  selectedRuntimeCommand: string;
  selectingContextFiles: boolean;
  /** Another conversation is importing files; the app imports for one at a time. */
  importBusy: boolean;
  supervisorEnabled?: boolean;
  updateAttachmentBusy: (conversationId: string, busy: boolean) => void;
  voiceListening: boolean;
  voiceRecording: boolean;
  /** The workspace view; switching views closes the composer popups. */
  workspaceView: string;
  /** Documents picked with `@`; empty sources disable the `@` menu. */
  referenceStore?: ExternalReferenceStore;
  referenceSources?: ExternalReferenceSources;
  onResolveReferenceSource?: (provider: Exclude<ExternalReferenceProvider, 'local' | 'persona'>) => void;
};

const noReferenceSources: ExternalReferenceSources = {};

/** Where the "@" sits, relative to the `.composer__input` box. */
type MentionAnchor = { top: number; left: number; height: number; containerWidth: number };

function mentionAnchor(textarea: ComposerInputElement, position: number): MentionAnchor | undefined {
  const container = textarea.closest<HTMLElement>(".composer__input");
  if (!container) return undefined;
  const caret = isComposerTextarea(textarea) ? textareaCaretPosition(textarea, position) : undefined;
  const box = textarea.getBoundingClientRect();
  const rangeBox = isComposerTextarea(textarea) ? undefined : composerRange(textarea, position).getBoundingClientRect?.();
  const frame = container.getBoundingClientRect();
  return {
    top: rangeBox?.height ? rangeBox.top - frame.top : box.top - frame.top + (caret?.top ?? 0),
    left: rangeBox?.height ? rangeBox.left - frame.left : box.left - frame.left + (caret?.left ?? 0),
    height: rangeBox?.height || caret?.height || 20,
    containerWidth: frame.width
  };
}

const composerContextErrorId = "composer-context-error";
const runtimeDetailId = "composer-runtime-detail";
const compactMenuId = "composer-compact-menu";

/**
 * The chat composer: queued inputs, attachments, the draft textarea, pickers,
 * runtime controls and the context meter.
 *
 * It reads the draft from the composer draft store, the conversation fields
 * it shows through a narrow selector and its popups from the composer menu
 * store. Its other props change only when what it shows changes, and the
 * actions object is stable, so streaming output, task events and updates to
 * other conversations do not re-render it.
 */
export const Composer = memo(function Composer({
  compact = false,
  actions,
  activeProjectId,
  activeRuntimeSelection,
  assistantExpertOptions,
  attachmentButtonRef,
  attachmentOperations,
  attachments,
  composerDrafts,
  contextError,
  conversationHint,
  conversationId,
  conversationStore,
  executionRunning,
  externalInstances,
  fileSelectionProgress,
  imageReferences,
  inputRef,
  keyboardHint,
  knowledgeLibraries,
  menuStore,
  nativeClientAvailable,
  nativeClientContextKey,
  projectRecoveryBlocked,
  projectRuntimeSelection,
  projectUsesManagedSsh,
  directoryHostId,
  queueItems,
  runtime,
  runtimeActionOptions,
  runtimeAgentOptions,
  runtimeContextCompactAvailable,
  runtimeContextCompacting,
  runtimeLabel,
  runtimeProvider,
  roleSelectionModelLabel,
  runtimeMenuButtonRef,
  runtimeModelDetail,
  runtimeNativeSnapshot,
  runtimePresetOptions,
  runtimeSettings,
  runtimeStatusKey,
  runtimeSwitching,
  selectedContinuePreset,
  selectedExpertId,
  selectedRuntimeAgent,
  selectedRuntimeCommand,
  selectingContextFiles,
  importBusy,
  supervisorEnabled,
  updateAttachmentBusy,
  voiceListening,
  voiceRecording,
  workspaceView,
  referenceStore,
  referenceSources = noReferenceSources,
  onResolveReferenceSource,
}: ComposerProps): React.JSX.Element {
  const { t } = useTranslation("app");
  const document = useWindowDocument();
  // The compact button shows the model next to the Runtime's mark; the full
  // Runtime name goes to the tooltip and screen readers.
  const runtimeProviderName = runtimeProvider ? runtimeProviderLabel(runtimeProvider, t) : undefined;
  const directoryKey = directoryStorageKey(activeProjectId, conversationId);
  const [directoryUpdate, refreshDirectories] = useState<{ key: string; paths: string[] }>();
  const directories = useMemo(() => directoryUpdate?.key === directoryKey ? directoryUpdate.paths : readDirectories(directoryKey), [directoryKey, directoryUpdate]);
  const changeDirectories = (paths: string[], remove = false): void => {
    const current = readDirectories(directoryKey);
    const next = remove ? current.filter(path => !paths.includes(path)) : mergeDirectories(current, paths);
    if (next.length) sessionStorage.setItem(directoryKey, JSON.stringify(next));
    else sessionStorage.removeItem(directoryKey);
    refreshDirectories({ key: directoryKey, paths: next });
  };
  const [fallbackReferenceStore] = useState(createExternalReferenceStore);
  const [personaReferences] = useState(() => createPersonaReferenceStore(() => window.goodbuddy.sharing.getPersonas()));
  const references = useExternalReferences(referenceStore ?? fallbackReferenceStore, conversationId);
  const referencesEnabled = referenceStore !== undefined && (knowledgeLibraries.some(library => library.kind !== 'external') || Object.keys(referenceSources).length > 0);
  const [mention, setMention] = useState<{ conversationId: string; start: number; query: string; anchor?: MentionAnchor }>();
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionItemList, setMentionItemList] = useState<readonly ExternalDocumentReference[]>([]);
  const activeMentionState = mention?.conversationId === conversationId ? mention : undefined;
  const updateMention = useCallback((element: ComposerInputElement): void => {
    if (!referencesEnabled) return;
    const next = activeMention(composerInputValue(element), composerSelection(element).start);
    setMention((current) => {
      if (!next) return undefined;
      if (current?.conversationId === conversationId && current.start === next.start && current.query === next.query) return current;
      // Anchor at the "@" itself so the popup stays put while the query grows.
      const anchor = current?.conversationId === conversationId && current.start === next.start && current.anchor
        ? current.anchor
        : mentionAnchor(element, next.start);
      return { conversationId, ...next, ...(anchor ? { anchor } : {}) };
    });
    setMentionIndex(0);
  }, [conversationId, referencesEnabled]);
  const setMentionItems = useCallback((items: readonly ExternalDocumentReference[]): void => {
    setMentionItemList(items);
    setMentionIndex((current) => Math.min(current, Math.max(0, items.length - 1)));
  }, []);
  const pickReference = useCallback((reference: ExternalDocumentReference): void => {
    const current = activeMentionState;
    if (!referenceStore || !current) return;
    const selected = referencesInDraft(composerDrafts.get(conversationId), references);
    if (!referenceStore.add(conversationId, reference, selected.map(referenceKey))) {
      actions.setContextError(t("composer.references.duplicate"));
      return;
    }
    // Keep the selected document at the exact position of the typed mention.
    const token = `@${current.query}`;
    composerDrafts.set(conversationId, (draft) =>
      draft.slice(current.start, current.start + token.length) === token
        ? `${draft.slice(0, current.start)}${referenceToken(reference)}${draft.slice(current.start + token.length)}`
        : draft);
    setMention(undefined);
    const caret = current.start + referenceToken(reference).length;
    requestFrame(document, () => {
      // The textarea may have become the inline editor, but never focus a different conversation.
      if (inputRef.current?.dataset.conversationId !== conversationId) return;
      inputRef.current?.focus();
      setComposerSelection(inputRef.current, caret);
    });
  }, [actions, activeMentionState, composerDrafts, conversationId, document, inputRef, referenceStore, references, t]);
  const view = useComposerConversationView(conversationStore, conversationId);
  const reasoningProfile = useMemo(() => {
    // External runtimes can also be backed by a GoodBuddy model connection.
    // The provider decides how the request is executed; the selected profile
    // decides whether GoodBuddy has a reasoning setting to expose.
    if (!activeRuntimeSelection?.profileId || !runtimeSettings) return undefined;
    return runtimeSettings.modelProfiles.find(
      (profile) => profile.id === activeRuntimeSelection.profileId,
    );
  }, [activeRuntimeSelection, runtimeSettings]);
  const availableReasoningOptions = useMemo(() => {
    if (!reasoningProfile) return [];
    return reasoningOptions(
      reasoningProfile.modelName,
      reasoningProfile.protocol,
      reasoningProfile.baseUrl,
    ).map((option) => ({
      ...option,
      label: t(`conversationViewPanel.thinkingLevel.${option.value}`),
      description: option.value === "auto"
        ? t("composer.reasoning.autoDescription")
        : t("composer.reasoning.levelDescription", { level: option.label }),
    }));
  }, [reasoningProfile, t]);
  const selectedReasoningEffort = (
    view?.reasoningEffort ?? reasoningProfile?.reasoningEffort ?? "auto"
  ) as ReasoningEffort;
  const [storyGraphSaving, setStoryGraphSaving] = useState(false);
  const isRunning = view?.running ?? false;
  // Popups belong to one conversation, run state and view, like the former
  // reset in App: changing any of them shows every popup closed.
  const [menus, setMenus] = useComposerMenus(
    menuStore,
    `${conversationId}\u0000${isRunning}\u0000${workspaceView}`,
  );
  const composerOptionsOpen = menus.optionsOpen;
  const runtimeOptionsOpen = menus.runtimeOptionsOpen;
  const knowledgeScopeOpen = menus.knowledgeScopeOpen;
  const composerMenuOpen = menus.menu;
  const runtimeMenuOpen = menus.runtimeMenuOpen;
  const closeComposerOptions = useCallback(
    (): void => setMenus({ optionsOpen: false, knowledgeScopeOpen: false }),
    [setMenus],
  );
  const closeRuntimeOptions = useCallback(
    (): void => setMenus({ runtimeOptionsOpen: false, menu: undefined }),
    [setMenus],
  );
  const setKnowledgeScopeOpen = useCallback(
    (open: boolean | ((current: boolean) => boolean)): void =>
      setMenus((current) => ({
        knowledgeScopeOpen:
          typeof open === "function" ? open(current.knowledgeScopeOpen) : open,
      })),
    [setMenus],
  );
  const setComposerMenuOpen = useCallback(
    (menu: typeof composerMenuOpen): void => setMenus({ menu }),
    [setMenus],
  );
  const setRuntimeMenuOpen = useCallback(
    (open: boolean): void => setMenus({ runtimeMenuOpen: open }),
    [setMenus],
  );
  const setExpertMenuOpen = useCallback((open: boolean): void => {
    setMenus(open
      ? {
          menu: "expert",
          runtimeMenuOpen: false,
          knowledgeScopeOpen: false,
          optionsOpen: false,
          runtimeOptionsOpen: false,
        }
      : { menu: undefined });
  }, [setMenus]);
  const setRuntimeAgentMenuOpen = useCallback((open: boolean): void => {
    setMenus(open
      ? { menu: "runtime-agent", runtimeMenuOpen: false, knowledgeScopeOpen: false }
      : { menu: undefined });
  }, [setMenus]);
  const setRuntimeActionMenuOpen = useCallback((open: boolean): void => {
    setMenus(open
      ? { menu: "runtime-action", runtimeMenuOpen: false, knowledgeScopeOpen: false }
      : { menu: undefined });
  }, [setMenus]);
  const setRuntimePresetMenuOpen = useCallback((open: boolean): void => {
    setMenus(open
      ? { menu: "runtime-preset", runtimeMenuOpen: false, knowledgeScopeOpen: false }
      : { menu: undefined });
  }, [setMenus]);
  const setReasoningMenuOpen = useCallback((open: boolean): void => {
    setMenus(open
      ? { menu: "reasoning", runtimeMenuOpen: false, runtimeOptionsOpen: false, knowledgeScopeOpen: false }
      : { menu: undefined });
  }, [setMenus]);
  const composerOptionsRef = useRef<HTMLDivElement>(null);
  const composerOptionsTriggerRef = useRef<HTMLButtonElement>(null);
  const runtimeOptionsRef = useRef<HTMLDivElement>(null);
  const runtimeOptionsTriggerRef = useRef<HTMLButtonElement>(null);
  const knowledgeScopeTriggerRef = useRef<HTMLButtonElement>(null);
  const knowledgeScopePopoverRef = useRef<HTMLDivElement>(null);
  const runtimeMenuRef = useRef<HTMLDivElement>(null);
  // In the compact composer the controls are the popover of "+". The browser
  // opens and closes it; a menu opened from elsewhere brings it up as well.
  const controlsRef = useRef<HTMLDivElement>(null);
  const hideControls = useCallback((): void => {
    if (compact) controlsRef.current?.hidePopover?.();
  }, [compact]);
  useLayoutEffect(() => { hideControls(); }, [conversationId, hideControls, workspaceView]);
  const anyMenuOpen = menus !== closedComposerMenus;
  useLayoutEffect(() => {
    const controls = controlsRef.current;
    if (compact && anyMenuOpen && controls?.showPopover && !controls.matches(":popover-open")) controls.showPopover();
  }, [anyMenuOpen, compact]);
  const resizeComposer = useCallback((): void => {
    resizeComposerTextarea(inputRef.current);
  }, [inputRef]);
  const restoreQueueItem = useCallback(
    (itemId: string) => actions.restoreQueueItem(conversationId, itemId),
    [actions, conversationId],
  );
  const openNativeTerminal = useCallback(
    (terminal: TerminalSnapshot): void =>
      actions.openNativeTerminal(terminal, { projectId: activeProjectId, conversationId }),
    [actions, activeProjectId, conversationId],
  );
  const activeRuntimeSelectionKey = activeRuntimeSelection
    ? agentRuntimeSelectionKey(activeRuntimeSelection)
    : "";
  const imageInput = useImageInputCapability({
    enabled: attachments.some((attachment) => attachment.kind === "image"),
    conversationId,
    selection: activeRuntimeSelection,
    revision: `${attachments.map((item) => item.id).join(",")}:${runtimeSettings?.defaultModelProfileId}:${runtimeStatusKey}`,
  });
  const enabledKnowledgeLibraryIds = view?.knowledgeLibraryIds ?? emptyLibraryIds;
  const localReferenceLibraryIds = useMemo(() => knowledgeLibraries
    .filter(library => library.kind !== 'external' && enabledKnowledgeLibraryIds.includes(library.id))
    .map(library => library.id), [knowledgeLibraries, enabledKnowledgeLibraryIds]);
  const allReferenceSources = useMemo((): ExternalReferenceSources => ({
    ...referenceSources,
    ...(knowledgeLibraries.some(library => library.kind !== 'external') ? { local: localReferenceLibraryIds.length
      ? { state: 'ready' as const }
      : { state: 'unavailable' as const, reason: t('composer.references.localScopeOff') } } : {})
  }), [referenceSources, knowledgeLibraries, localReferenceLibraryIds, t]);

  useEffect(() => {
    if (!knowledgeScopeOpen) {
      return;
    }
    const cancelFocus = requestFrame(document, () => {
      knowledgeScopePopoverRef.current
        ?.querySelector<HTMLInputElement>("input")
        ?.focus();
    });
    const isScopeTarget = (target: EventTarget | null): boolean =>
      isNode(target) &&
      (knowledgeScopePopoverRef.current?.contains(target) === true ||
        knowledgeScopeTriggerRef.current?.contains(target) === true);
    const closeOnOutsidePointer = (event: PointerEvent): void => {
      if (!isScopeTarget(event.target)) {
        setKnowledgeScopeOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return;
      }
      event.preventDefault();
      setKnowledgeScopeOpen(false);
      knowledgeScopeTriggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      cancelFocus();
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [document, knowledgeScopeOpen, setKnowledgeScopeOpen]);

  useDismissibleComposerDialog(
    composerOptionsOpen,
    composerOptionsRef,
    composerOptionsTriggerRef,
    closeComposerOptions,
  );
  useEffect(() => {
    if (!composerOptionsOpen) return;
    return requestFrame(document, () => {
      composerOptionsRef.current
        ?.querySelector<HTMLElement>("button:not(:disabled), input:not(:disabled)")
        ?.focus();
    });
  }, [composerOptionsOpen, document, knowledgeLibraries.length]);
  useDismissibleComposerDialog(
    runtimeOptionsOpen,
    runtimeOptionsRef,
    runtimeOptionsTriggerRef,
    closeRuntimeOptions,
  );

  useEffect(() => {
    if (!runtimeMenuOpen) {
      return;
    }
    const menu = runtimeMenuRef.current;
    if (!menu) {
      return;
    }
    const menuItems = Array.from(
      menu.querySelectorAll<HTMLButtonElement>(
        '[role="menuitemradio"], [role="menuitem"]',
      ),
    ).filter((item) => !item.disabled);
    const initialItem =
      menuItems.find((item) => item.getAttribute("aria-checked") === "true") ??
      menuItems[0];
    menuItems.forEach((item) => {
      item.tabIndex = item === initialItem ? 0 : -1;
    });
    const cancelFocus = requestFrame(document, () => {
      initialItem?.focus();
    });
    const isRuntimeMenuTarget = (target: EventTarget | null): boolean =>
      isNode(target) &&
      (menu.contains(target) ||
        runtimeMenuButtonRef.current?.contains(target) === true);
    const dismissOnOutsidePointer = (event: PointerEvent): void => {
      if (!isRuntimeMenuTarget(event.target)) {
        setRuntimeMenuOpen(false);
      }
    };
    const dismissOnOutsideFocus = (event: FocusEvent): void => {
      if (!isRuntimeMenuTarget(event.target)) {
        setRuntimeMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", dismissOnOutsidePointer);
    document.addEventListener("focusin", dismissOnOutsideFocus);
    return () => {
      cancelFocus();
      document.removeEventListener("pointerdown", dismissOnOutsidePointer);
      document.removeEventListener("focusin", dismissOnOutsideFocus);
    };
  }, [activeRuntimeSelectionKey, document, runtimeMenuButtonRef, runtimeMenuOpen, setRuntimeMenuOpen]);

  const runtimeAgentControlAvailable =
    activeRuntimeSelection?.provider === "opencode" &&
    runtimeAgentOptions.length > 1;
  const runtimePresetControlAvailable =
    activeRuntimeSelection?.provider === "continue" &&
    runtimePresetOptions.length > 1;
  const runtimeActionControlAvailable =
    (activeRuntimeSelection?.provider === "opencode" ||
      activeRuntimeSelection?.provider === "continue") &&
    runtimeActionOptions.length > 1;
  const runtimeControlsAvailable =
    runtimeAgentControlAvailable ||
    runtimePresetControlAvailable ||
    runtimeActionControlAvailable;
  const runtimeControlsProvider = runtimeControlsAvailable
    ? activeRuntimeSelection?.provider === "opencode"
      ? "OpenCode"
      : activeRuntimeSelection?.provider === "continue"
        ? "Continue"
        : undefined
    : undefined;
  const runtimeControlsLabel = runtimeControlsProvider
    ? t("composer.runtimeControls.groupLabel", {
        runtime: runtimeControlsProvider,
      })
    : "";
  const reasoningPicker = availableReasoningOptions.length > 1 ? (
    <ComposerMenuSelect
      ariaLabel={t("composer.reasoning.label")}
      className="composer-picker--reasoning"
      disabled={isRunning || runtimeSwitching}
      icon={<BrainCircuit aria-hidden="true" size={15} />}
      menuOpen={composerMenuOpen === "reasoning"}
      onChange={(value) => actions.selectReasoningEffort(value as ReasoningEffort)}
      onOpenChange={setReasoningMenuOpen}
      options={availableReasoningOptions}
      triggerLabel={availableReasoningOptions.find((option) => option.value === selectedReasoningEffort)?.label ?? availableReasoningOptions[0]?.label}
      value={selectedReasoningEffort}
    />
  ) : null;
  const composerContextAvailable =
    supervisorEnabled === true || knowledgeLibraries.length > 0;
  const composerOptionSummary = [
    enabledKnowledgeLibraryIds.length > 0
      ? t("composer.knowledge.select", { count: enabledKnowledgeLibraryIds.length })
      : undefined,
    view?.knowledgeRetrievalMode === "always"
      ? t("composer.knowledge.always")
      : undefined,
    runtimeAgentControlAvailable && selectedRuntimeAgent
      ? runtimeAgentOptions.find((option) => option.value === selectedRuntimeAgent)?.label
      : undefined,
    runtimePresetControlAvailable && selectedContinuePreset
      ? runtimePresetOptions.find((option) => option.value === selectedContinuePreset)?.label
      : undefined,
    runtimeActionControlAvailable && selectedRuntimeCommand
      ? runtimeActionOptions.find((option) => option.action?.type === "command" && option.action.id === selectedRuntimeCommand)?.label
      : undefined,
  ].filter(Boolean).join(" · ");

  const composerContextMetrics = useMemo(() => {
    if (
      !view ||
      !runtimeSettings ||
      !activeRuntimeSelection ||
      view.remote
    ) {
      return undefined;
    }
    const resolvedRuntimeSelection = activeRuntimeSelection;
    const activeModelProfile =
      "profileId" in resolvedRuntimeSelection &&
      resolvedRuntimeSelection.profileId
        ? runtimeSettings.modelProfiles.find(
            (candidate) => candidate.id === resolvedRuntimeSelection.profileId,
          )
        : undefined;
    if (activeModelProfile?.protocol === "openai-images-generations") {
      return undefined;
    }
    const latest = view.contextMetrics;
    const applicableLatest =
      latest?.runtimeSelectionKey ===
      agentRuntimeSelectionKey(resolvedRuntimeSelection)
        ? latest
        : undefined;
    if (!applicableLatest) {
      return undefined;
    }
    const compressionSettings =
      runtimeSettings.contextCompression ?? defaultContextCompressionSettings;
    const contextTokens = applicableLatest.contextTokens;
    const contextWindowTokens = activeModelProfile?.contextWindowTokens;
    const effectiveTriggerTokens = getEffectiveContextTriggerTokens({
      triggerTokens: compressionSettings.triggerTokens,
      contextWindowTokens,
    });
    const denominatorTokens = contextWindowTokens;
    const percentage =
      denominatorTokens === undefined
        ? undefined
        : Math.round((contextTokens / denominatorTokens) * 100);

    return {
      contextTokens,
      effectiveTriggerTokens,
      contextWindowTokens,
      // Every Runtime compacts at the shared line, except OpenCode on its own
      // configuration: GoodBuddy sets no model limit there.
      compressionEnabled:
        compressionSettings.enabled &&
        !(
          resolvedRuntimeSelection.provider === "opencode" &&
          resolvedRuntimeSelection.runtimeConfig
        ),
      source: applicableLatest.source,
      basis:
        applicableLatest.basis ??
        (applicableLatest.source === "estimated" &&
        view.contextCompressionState
          ? "conversation"
          : "model-call"),
      denominatorTokens,
      percentage,
    };
  }, [view, activeRuntimeSelection, runtimeSettings]);

  const parsingAttachments = attachments.some((attachment) => attachment.parsingState === "parsing");
  const runtimeState =
    runtimeSwitching ||
    !runtime ||
    runtimeStatusKey !== activeRuntimeSelectionKey
      ? "connecting"
      : runtime.available
        ? "ready"
        : "unavailable";
  const runtimeDetail =
    runtimeState === "connecting"
      ? t("runtime.connecting")
      : runtime?.detail ||
        (runtimeState === "unavailable"
          ? t("runtime.unavailable")
          : t("runtime.state.ready"));

  const expertPicker = (
    <ComposerMenuSelect
      ariaLabel={t("composer.expertLabel")}
      className={compact ? "composer-picker--expert" : "composer-picker--expert composer-picker--chip"}
      disabled={
        isRunning ||
        runtime?.capability === "image-generation"
      }
      icon={<Bot aria-hidden="true" size={compact ? 16 : 13} />}
      menuOpen={composerMenuOpen === "expert"}
      onChange={actions.selectExpert}
      onOpenChange={setExpertMenuOpen}
      options={assistantExpertOptions}
      statusLabel={
        !selectedExpertId && roleSelectionModelLabel
          ? t("composer.experts.autoWithModel", { model: roleSelectionModelLabel })
          : undefined
      }
      value={selectedExpertId}
    />
  );
  const voiceActive = voiceRecording || voiceListening;
  const voiceButton = (
    <button
      aria-label={
        voiceRecording
          ? t("composer.voice.stopRecording")
          : voiceListening
            ? t("composer.voice.cancel")
            : t("composer.voice.input")
      }
      aria-pressed={voiceRecording}
      className={
        voiceRecording
          ? "composer__voice-button composer__voice-button--recording"
          : voiceListening
            ? "composer__voice-button composer__voice-button--processing"
            : "composer__voice-button"
      }
      data-state={
        voiceRecording
          ? "recording"
          : voiceListening
            ? "processing"
            : "idle"
      }
      onClick={() => {
        hideControls();
        actions.toggleVoiceInput();
      }}
      title={
        voiceRecording
          ? t("composer.voice.stopAndRecognize")
          : voiceListening
            ? t("composer.voice.cancel")
            : t("composer.voice.description")
      }
      type="button"
    >
      <Mic aria-hidden="true" size={18} />
    </button>
  );
  // What the closed menu hides, for the tooltip of "+".
  const compactSummary = [
    selectedExpertId
      ? assistantExpertOptions.find((option) => option.value === selectedExpertId)?.label
      : undefined,
    composerOptionSummary,
  ].filter(Boolean).join(" · ");

  return (
    <>
      <ConversationInputQueue
        items={queueItems}
        onError={actions.queueError}
        onInterruptAndRun={actions.interruptQueueItem}
        onRemove={actions.removeQueueItem}
        onRestore={restoreQueueItem}
        running={executionRunning}
      />
      <div className={compact ? "composer composer--compact" : "composer"}>
        <ImageCapabilityNotice
          runtime={runtime}
          onOpenModelSettings={actions.openModelSettings}
        />
        {composerOptionSummary && !compact && (
          <div className="composer__option-summary" aria-label={t("composer.settings")}>
            {composerOptionSummary}
          </div>
        )}
        {(attachments.length > 0 || imageReferences.length > 0 ||
          selectingContextFiles) && (
          <div
            aria-busy={selectingContextFiles}
            aria-describedby={
              contextError
                ? composerContextErrorId
                : undefined
            }
            aria-invalid={contextError ? true : undefined}
            className="context-list"
          >
            {imageReferences.map(artifact => <div className="context-chip" key={artifact.id}>
              {artifact.content && <img alt="" className="context-chip__thumbnail" src={artifact.content} />}
              <span><strong>{artifact.title}</strong><small>{t('chat.images.edit')}</small></span>
              <button type="button" aria-label={t('composer.removeAttachment', { name: artifact.title })}
                onClick={() => actions.removeImageReference(conversationId, artifact.id)}>×</button>
            </div>)}
            {attachments.map((attachment) => (
              <div
                className="context-chip"
                key={attachment.attachmentId ?? attachment.id}
                title={attachment.preview}
              >
                {attachment.kind === "image" &&
                 (attachment.thumbnailUrl || attachment.contentUrl) ? (
                  <button
                    type="button"
                    className="message-image-button"
                    aria-label={t('chat.images.viewNamed', { title: attachment.name })}
                    onClick={(event) => actions.openImageViewer({ src: attachment.contentUrl ?? attachment.thumbnailUrl!, title: attachment.name }, event.currentTarget)}
                  >
                  <img
                    alt=""
                    className="context-chip__thumbnail"
                    src={attachment.thumbnailUrl ?? attachment.contentUrl}
                  />
                  </button>
                ) : (
                  <FileText size={14} />
                )}
                <span>
                  <strong title={attachment.name}>{attachment.name}</strong>
                  <span className="attachment-metadata">
                    <AttachmentStatus attachment={attachment} imageInput={imageInput ?? "checking"} />
                    <small>
                      {formatAttachmentSize(attachment.size)}
                    </small>
                  </span>
                  <span className="attachment-actions">
                    {attachment.resultId && <AttachmentResultButton resultId={attachment.resultId} name={attachment.name} conversationId={conversationId} />}
                    <AttachmentActions attachment={attachment} conversationId={conversationId} onBusyChange={busy => updateAttachmentBusy(conversationId, busy)} />
                  </span>
                </span>
                <button
                  className="icon-button attachment-action"
                  title={t("composer.removeAttachment", { name: attachment.name })}
                  data-tooltip={t("composer.removeAttachment", { name: attachment.name })}
                  aria-label={t("composer.removeAttachment", {
                    name: attachment.name,
                  })}
                  onClick={() => actions.removeAttachment(attachment.id)}
                  type="button"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            ))}
            {selectingContextFiles && (
              <div
                aria-live="polite"
                className="context-chip context-chip--processing"
                role="status"
              >
                <LoaderCircle
                  aria-hidden="true"
                  className="context-chip__spinner"
                  size={16}
                />
                <span>
                  <strong>
                    {fileSelectionProgress
                      ? t(
                          `composer.attachmentProgress.${fileSelectionProgress.phase}`,
                          {
                            name: fileSelectionProgress.fileName,
                          },
                        )
                      : t(
                          "composer.attachmentProgress.selecting",
                        )}
                  </strong>
                  <small>
                    {fileSelectionProgress
                      ? t(
                          "composer.attachmentProgress.fileCount",
                          {
                            current:
                              fileSelectionProgress.fileNumber,
                            total:
                              fileSelectionProgress.fileCount,
                          },
                        )
                      : t(
                          "composer.attachmentProgress.waiting",
                        )}
                  </small>
                </span>
                <button type="button" className="icon-button attachment-action" aria-label={t("composer.attachmentProgress.cancelImport")} title={t("composer.attachmentProgress.cancelImport")} data-tooltip={t("composer.attachmentProgress.cancelImport")} onClick={() => void window.goodbuddy.context.cancelImport(fileSelectionProgress?.operationId)}><X size={16} aria-hidden="true" /></button>
                <progress
                  aria-label={t(
                    "composer.attachmentProgress.progressLabel",
                  )}
                />
              </div>
            )}
          </div>
        )}
        {compact && (
          <button
            aria-label={t("composer.more")}
            className="composer__more"
            data-marked={compactSummary ? true : undefined}
            popoverTarget={compactMenuId}
            title={compactSummary ? `${t("composer.more")}\n${compactSummary}` : t("composer.more")}
            type="button"
          >
            <Plus aria-hidden="true" size={18} />
          </button>
        )}
        <div className="composer__input">
          {directories.length > 0 && <div className="composer-directories">
            {directories.map(path => <span key={path} className="composer-directory-chip" title={path}>
              <Folder size={14} aria-hidden="true" />
              <span className="composer-directory-chip__name">{path.split(/[\\/]/).filter(Boolean).at(-1) || path}</span>
              <button type="button" className="icon-button" aria-label={t('composer.removeDirectory', { path })} onClick={() => changeDirectories([path], true)}><X size={14} /></button>
            </span>)}
          </div>}
          {!compact && <div className="composer__input-header">{expertPicker}</div>}
          <ComposerDraftText
            conversationId={conversationId}
            store={composerDrafts}
          >
          {(draft) => (
          <>
          {activeMentionState && (
            <ExternalReferenceMenu
              anchor={activeMentionState.anchor}
              activeIndex={mentionIndex}
              onActiveIndexChange={setMentionIndex}
              onItemsChange={setMentionItems}
              onPick={pickReference}
              personas={personaReferences}
              onResolve={(provider) => {
                setMention(undefined);
                if (provider === 'local') setMenus({ optionsOpen: true, knowledgeScopeOpen: true });
                else onResolveReferenceSource?.(provider);
              }}
              query={activeMentionState.query}
              selected={references}
              draft={draft}
              sources={allReferenceSources}
              libraryIds={localReferenceLibraryIds}
            />
          )}
          <ComposerInput
            conversationId={conversationId}
            data-conversation-id={conversationId}
            references={references}
            aria-activedescendant={activeMentionState && mentionItemList.length > 0
              ? `external-reference-option-${mentionIndex}`
              : undefined}
            aria-autocomplete={referencesEnabled ? "list" : undefined}
            aria-controls={activeMentionState ? "external-reference-menu" : undefined}
            aria-expanded={referencesEnabled ? activeMentionState !== undefined : undefined}
            aria-describedby={
              contextError
                ? composerContextErrorId
                : undefined
            }
            aria-invalid={contextError ? true : undefined}
            aria-label={t("composer.inputLabel")}
            onInputSelection={updateMention}
            onBlur={() => setMention(undefined)}
            placeholder={compact ? t("conversationViewPanel.inputPlaceholder") : `${
              runtime?.capability === "image-generation"
                ? `${t("composer.imagePlaceholder")}\n`
                : ""
            }${keyboardHint}\n${conversationHint}`}
            inputRef={inputRef}
            rows={3}
            title={`${keyboardHint}\n${conversationHint}`}
            value={draft}
            onValueChange={(value, element) => {
              composerDrafts.set(conversationId, value);
              if (composerInputValue(element) === value) updateMention(element);
              else setMention(undefined);
            }}
            onPaste={(event) => {
              const files = Array.from(event.clipboardData.files);
              if (files.length > 0) {
                event.preventDefault();
                if (actions.isSelectingContextFiles()) {
                  actions.setContextError(t(selectingContextFiles
                    ? "composer.attachmentProgress.waitBeforeSending"
                    : "composer.attachmentProgress.importBusy"));
                  return;
                }
                try {
                  const paths = files.map((file) => window.goodbuddy.context.getFilePath(file));
                  if (paths.some(Boolean)) {
                    if (paths.some((path) => !path)) {
                      actions.setContextError(t("composer.errors.pasteFilePath"));
                      return;
                    }
                    actions.selectContextFiles(paths);
                    return;
                  }
                  if (files.some((file) => !file.type.startsWith("image/"))) {
                    actions.setContextError(t("composer.errors.pasteFilePath"));
                    return;
                  }
                } catch (reason) {
                  actions.setContextError(reason instanceof Error ? reason.message : t("composer.errors.addContext"));
                  return;
                }
              }
              const image = files.find((file) => file.type.startsWith("image/"));
              if (!image) {
                return;
              }
              const mimeType =
                image?.type === "image/jpeg" ||
                image?.type === "image/png" ||
                image?.type === "image/webp"
                  ? image.type
                  : undefined;
              event.preventDefault();
              if (!image || !mimeType) {
                actions.setContextError(
                  t("composer.errors.pasteImageType"),
                );
                return;
              }
              actions.addContext(async () => {
                if (image.size > maximumPastedImageBytes) {
                  throw new Error(
                    t("composer.errors.pasteImageSize"),
                  );
                }
                return window.goodbuddy.context.addPastedImage(
                  {
                    data: new Uint8Array(
                      await image.arrayBuffer(),
                    ),
                    mimeType,
                  },
                );
              });
            }}
            onKeyDown={(event) => {
              if (activeMentionState) {
                const items = mentionItemList;
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  setMention(undefined);
                  return;
                }
                if ((event.key === "ArrowDown" || event.key === "ArrowUp") && items.length > 0) {
                  event.preventDefault();
                  setMentionIndex((current) => (current + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
                  return;
                }
                if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey && items[mentionIndex]) {
                  event.preventDefault();
                  pickReference(items[mentionIndex]!);
                  return;
                }
              }
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                actions.submit();
              }
            }}
          />
          {/* After the textarea, so its ref is attached first. */}
          <ComposerDraftEffect
            draft={draft}
            onCommit={resizeComposer}
          />
          </>
          )}
          </ComposerDraftText>
        </div>
        <div className="composer__toolbar">
          <div
            aria-label={compact ? t("composer.more") : undefined}
            className="composer__controls"
            id={compact ? compactMenuId : undefined}
            onToggle={(event) => {
              if (event.target === event.currentTarget && event.newState === "closed") setMenus(closedComposerMenus);
            }}
            popover={compact ? "auto" : undefined}
            ref={controlsRef}
            role={compact ? "dialog" : undefined}
          >
            <div
              aria-label={t("composer.addContent")}
              className="composer__tool-group"
              role="group"
            >
              <button
                aria-label={t("composer.addAttachment")}
                aria-describedby={
                  contextError
                    ? composerContextErrorId
                    : undefined
                }
                aria-invalid={contextError ? true : undefined}
                disabled={selectingContextFiles || importBusy || attachmentOperations > 0}
                popoverTarget="composer-attachment-picker"
                title={t(importBusy ? "composer.attachmentProgress.importBusy" : "composer.addAttachment")}
                type="button"
              >
                <Paperclip aria-hidden="true" size={18} />
              </button>
              <AttachmentPicker key={directoryKey} conversationId={conversationId} fileButtonRef={attachmentButtonRef} hostId={directoryHostId} onFiles={() => {
                hideControls();
                actions.selectContextFiles();
              }} onDirectories={(paths) => {
                hideControls();
                changeDirectories(paths);
              }} onError={actions.setContextError} />
              {!(compact && voiceActive) && voiceButton}
              <VoiceSessionButton disabled={executionRunning} onStart={() => {
                hideControls();
                actions.startVoiceSession();
              }} />
            </div>
            <div className="composer__configuration" role="group" aria-label={t("composer.settings")}>
              {composerContextAvailable && (
                <>
                  <button
                    aria-controls="composer-options"
                    aria-expanded={composerOptionsOpen}
                    aria-haspopup="dialog"
                    aria-label={t("composer.contextSources")}
                    className="composer__options-trigger"
                    onClick={() => {
                      setMenus({
                        optionsOpen: !composerOptionsOpen,
                        runtimeOptionsOpen: false,
                        menu: undefined,
                        runtimeMenuOpen: false,
                        knowledgeScopeOpen: false,
                      });
                    }}
                    ref={composerOptionsTriggerRef}
                    title={t("composer.contextSources")}
                    type="button"
                  >
                    <Library aria-hidden="true" size={18} />
                  </button>
                  <div
                    aria-label={t("composer.contextSources")}
                    className="composer__options"
                    id="composer-options"
                    hidden={!composerOptionsOpen}
                    ref={composerOptionsRef}
                    role="dialog"
                    onKeyDown={(event) => {
                      if (event.key !== "Escape" || event.defaultPrevented) return;
                      event.preventDefault();
                      event.stopPropagation();
                      if (knowledgeScopeOpen) {
                        setKnowledgeScopeOpen(false);
                        knowledgeScopeTriggerRef.current?.focus();
                      } else {
                        closeComposerOptions();
                        composerOptionsTriggerRef.current?.focus();
                      }
                    }}
                  >
                    <strong>{t("composer.contextSources")}</strong>
                    {supervisorEnabled && (
                      <label className="toggle-row composer__context-row">
                        <span className="composer__story-graph-label">
                          <Network aria-hidden="true" size={16} />
                          {t("composer.storyGraph.label")}
                        </span>
                        <input
                          type="checkbox"
                          role="switch"
                          checked={view?.storyGraphEnabled !== false}
                          disabled={storyGraphSaving}
                          onChange={(event) => {
                            setStoryGraphSaving(true);
                            void actions.setStoryGraphEnabled(conversationId, event.target.checked)
                              .catch((error: unknown) => actions.notify({ tone: "error", message: error instanceof Error ? error.message : String(error) }))
                              .finally(() => setStoryGraphSaving(false));
                          }}
                        />
                      </label>
                    )}
                    {knowledgeLibraries.length > 0 && (
                      <div
                        className="knowledge-scope"
                        onBlurCapture={(event) => {
                          if (
                            isNode(event.relatedTarget) &&
                            !event.currentTarget.contains(
                              event.relatedTarget,
                            )
                          ) {
                            setKnowledgeScopeOpen(false);
                          }
                        }}
                      >
                        <button
                          aria-controls="knowledge-scope-popover"
                          aria-haspopup="dialog"
                          aria-label={t("composer.knowledge.select", {
                            count: enabledKnowledgeLibraryIds.length,
                          })}
                          aria-expanded={knowledgeScopeOpen}
                          onClick={() => {
                            setComposerMenuOpen(undefined);
                            setRuntimeMenuOpen(false);
                            setKnowledgeScopeOpen(
                              (current) => !current,
                            );
                          }}
                          ref={knowledgeScopeTriggerRef}
                          title={t("composer.knowledge.title")}
                          type="button"
                        >
                          <Library aria-hidden="true" size={16} />
                          <span>
                            {t("navigation.knowledge")}
                            <strong>
                              {enabledKnowledgeLibraryIds.length}
                            </strong>
                          </span>
                          <ChevronDown
                            aria-hidden="true"
                            className="knowledge-scope__chevron"
                            size={14}
                          />
                        </button>
                        {knowledgeScopeOpen && (
                          <div
                            aria-label={t("composer.knowledge.scope")}
                            className="knowledge-scope__popover"
                            id="knowledge-scope-popover"
                            ref={knowledgeScopePopoverRef}
                            role="dialog"
                          >
                            <strong>
                              {t("composer.knowledge.scope")}
                            </strong>
                            {knowledgeLibraries.map(
                              (library) => {
                                const instance = externalInstances.find(item => item.id === library.external?.instanceId);
                                const externalStatus = !instance ? 'temporarily-unavailable' : !instance.enabled ? 'instance-disabled' : instance.credentialStatus !== 'configured' || instance.probeStatus === 'auth-failed' ? 'credential-error' : ['failed', 'unreachable'].includes(instance.probeStatus) ? 'temporarily-unavailable' : 'ready';
                                return (
                                <label key={library.id}>
                                  <input
                                    disabled={!!library.external && externalStatus !== 'ready'}
                                    checked={enabledKnowledgeLibraryIds.includes(
                                      library.id,
                                    )}
                                    onChange={(event) =>
                                      actions.setEnabledKnowledgeLibraryIds(
                                        (current) =>
                                          event.target.checked
                                            ? [
                                                ...new Set([
                                                  ...current,
                                                  library.id,
                                                ]),
                                              ]
                                            : current.filter(
                                                (id) =>
                                                  id !== library.id,
                                              ),
                                      )
                                    }
                                    type="checkbox"
                                  />
                                  <span>{library.name}</span>
                                  <small>
                                    {library.external ? `${({ dify: 'Dify', fastgpt: 'FastGPT', ragflow: 'RAGFlow' })[library.external.provider]} · ${instance?.name ?? library.external.instanceId} · ${t(`external.states.${externalStatus}`, { ns: 'knowledge' })}` : t(
                                      "composer.knowledge.documents",
                                      {
                                        count: library.documentCount,
                                      },
                                    )}
                                  </small>
                                </label>
                              )},
                            )}
                            <div className="knowledge-scope__retrieval-mode">
                              <strong>
                                {t("composer.knowledge.modeLabel")}
                              </strong>
                              <SegmentedControl
                                ariaLabel={t(
                                  "composer.knowledge.modeLabel",
                                )}
                                onChange={actions.setKnowledgeRetrievalMode}
                                options={[
                                  {
                                    value: "auto",
                                    label: t(
                                      "composer.knowledge.auto",
                                    ),
                                  },
                                  {
                                    value: "always",
                                    label: t(
                                      "composer.knowledge.always",
                                    ),
                                  },
                                ]}
                                value={
                                  view?.knowledgeRetrievalMode ??
                                  "auto"
                                }
                              />
                              <small>
                                {view?.knowledgeRetrievalMode ===
                                "always"
                                  ? t(
                                      "composer.knowledge.alwaysDescription",
                                    )
                                  : t(
                                      "composer.knowledge.autoDescription",
                                    )}
                              </small>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
              <div className="runtime-picker">
                <button
                  aria-expanded={runtimeMenuOpen}
                  aria-haspopup="menu"
                  className="model-button"
                  disabled={isRunning || runtimeSwitching}
                  onClick={() => {
                    setMenus({
                      optionsOpen: false,
                      runtimeOptionsOpen: false,
                      knowledgeScopeOpen: false,
                      menu: undefined,
                      runtimeMenuOpen: !runtimeMenuOpen,
                    });
                  }}
                  onKeyDown={(event) => {
                    if (
                      !runtimeMenuOpen &&
                      (event.key === "ArrowDown" ||
                        event.key === "Enter" ||
                        event.key === " ")
                    ) {
                      event.preventDefault();
                      setMenus({
                        optionsOpen: false,
                        runtimeOptionsOpen: false,
                        knowledgeScopeOpen: false,
                        menu: undefined,
                        runtimeMenuOpen: true,
                      });
                    }
                  }}
                  ref={runtimeMenuButtonRef}
                  title={t("runtime.pickerTitle", {
                    label: [
                      runtimeProviderName,
                      runtimeModelDetail
                        ? `${runtimeLabel} (${runtimeModelDetail})`
                        : runtimeLabel,
                    ].filter(Boolean).join(" · "),
                  })}
                  type="button"
                >
                  <RuntimeBrandIcon provider={runtimeProvider ?? "model"} />
                  <span className="model-button__label">
                    {runtimeSwitching
                      ? t("runtime.switching")
                      : runtimeLabel}
                  </span>
                  {!runtimeSwitching && runtimeModelDetail && (
                    <span className="sr-only">{` (${runtimeModelDetail})`}</span>
                  )}
                  {!runtimeSwitching && runtimeProviderName && (
                    <span className="sr-only">{` · ${runtimeProviderName}`}</span>
                  )}
                  {runtime?.capability ===
                    "image-generation" && (
                    <span className="runtime-capability-badge">
                      {t("runtime.imageGeneration")}
                    </span>
                  )}
                  <ChevronDown aria-hidden="true" size={14} />
                </button>
                {runtimeMenuOpen && runtimeSettings && (
                  <RuntimeModelPicker
                    conversationLayer={view?.runtimeSelection}
                    onClose={() => {
                      setRuntimeMenuOpen(false);
                      runtimeMenuButtonRef.current?.focus();
                    }}
                    onManage={() => {
                      setRuntimeMenuOpen(false);
                      hideControls();
                      actions.openRuntimeSettings(runtimeProvider ?? "model");
                    }}
                    onSelect={(layer) => actions.switchRuntime(layer)}
                    projectLayer={projectRuntimeSelection}
                    ref={runtimeMenuRef}
                    remote={projectUsesManagedSsh}
                    runtimeSettings={runtimeSettings}
                  />
                )}
              </div>
              {reasoningPicker}
              {runtimeControlsProvider && (
                <>
                  <button
                    aria-controls="composer-runtime-options"
                    aria-expanded={runtimeOptionsOpen}
                    aria-haspopup="dialog"
                    aria-label={runtimeControlsLabel}
                    className="composer__options-trigger"
                    onClick={() => {
                      setMenus({
                        runtimeOptionsOpen: !runtimeOptionsOpen,
                        optionsOpen: false,
                        menu: undefined,
                        runtimeMenuOpen: false,
                        knowledgeScopeOpen: false,
                      });
                    }}
                    ref={runtimeOptionsTriggerRef}
                    title={runtimeControlsLabel}
                    type="button"
                  >
                    <SlidersHorizontal aria-hidden="true" size={18} />
                  </button>
                  <div
                    aria-label={runtimeControlsLabel}
                    className="composer__options composer__options--runtime"
                    id="composer-runtime-options"
                    hidden={!runtimeOptionsOpen}
                    ref={runtimeOptionsRef}
                    role="dialog"
                    onKeyDown={(event) => {
                      if (event.key !== "Escape" || event.defaultPrevented) return;
                      event.preventDefault();
                      event.stopPropagation();
                      closeRuntimeOptions();
                      runtimeOptionsTriggerRef.current?.focus();
                    }}
                  >
                    <div aria-label={runtimeControlsLabel} className="composer__runtime-toolbar" role="group">
                      <strong className="composer__runtime-toolbar-label">{runtimeControlsLabel}</strong>
                      <div className="composer__runtime-controls">
                        {runtimeAgentControlAvailable && (
                          <ComposerMenuSelect
                            ariaLabel={t("composer.runtimeControls.agentLabel")}
                            className="composer-picker--runtime"
                            disabled={isRunning}
                            icon={<TerminalSquare aria-hidden="true" size={15} />}
                            menuOpen={composerMenuOpen === "runtime-agent"}
                            onChange={actions.selectRuntimeAgent}
                            onOpenChange={setRuntimeAgentMenuOpen}
                            options={runtimeAgentOptions}
                            value={selectedRuntimeAgent}
                          />
                        )}
                        {runtimePresetControlAvailable && (
                          <ComposerMenuSelect
                            ariaLabel={t("composer.runtimeControls.presetLabel")}
                            className="composer-picker--runtime"
                            disabled={isRunning}
                            icon={<TerminalSquare aria-hidden="true" size={15} />}
                            menuOpen={composerMenuOpen === "runtime-preset"}
                            onChange={actions.selectContinuePreset}
                            onOpenChange={setRuntimePresetMenuOpen}
                            options={runtimePresetOptions}
                            value={selectedContinuePreset}
                          />
                        )}
                        {runtimeActionControlAvailable && (
                          <ComposerMenuSelect
                            ariaLabel={t("composer.runtimeControls.actionLabel")}
                            className="composer-picker--runtime-action"
                            disabled={isRunning}
                            icon={<TerminalSquare aria-hidden="true" size={15} />}
                            menuOpen={composerMenuOpen === "runtime-action"}
                            onChange={actions.selectRuntimeAction}
                            onOpenChange={setRuntimeActionMenuOpen}
                            options={runtimeActionOptions}
                            value={runtimeActionOptions.find((option) => option.action?.type === "command" && option.action.id === selectedRuntimeCommand)?.value ?? ""}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
            {compact && expertPicker}
          </div>
          <div className="composer__submit-actions">
            {/* A recording must be possible to stop without opening the menu. */}
            {compact && voiceActive && <div className="composer__tool-group">{voiceButton}</div>}
            {isRunning && (
              <button
                className="send-button send-button--stop"
                type="button"
                aria-label={t("composer.stop")}
                onClick={() => actions.stop()}
                title={t("composer.stop")}
              >
                <Square
                  aria-hidden="true"
                  fill="currentColor"
                  size={15}
                />
              </button>
            )}
            <span className="sr-only" id={runtimeDetailId}>
              {runtimeDetail}
            </span>
            <ComposerDraftHasText
              conversationId={conversationId}
              store={composerDrafts}
            >
            {(draftHasText) => (
            <button
              aria-describedby={
                runtimeState !== "ready"
                  ? runtimeDetailId
                  : undefined
              }
              className="send-button"
              type="button"
              aria-label={
                executionRunning
                  ? t("composer.queueMessage")
                  : t("composer.send")
              }
              disabled={
                (!draftHasText &&
                  !(
                    activeRuntimeSelection?.provider ===
                      "opencode" &&
                    runtimeNativeSnapshot?.commands.some(
                      (command) =>
                        command.id === selectedRuntimeCommand,
                    )
                  )) ||
                selectingContextFiles || attachmentOperations > 0 || parsingAttachments ||
                projectRecoveryBlocked ||
                !runtime?.available ||
                runtimeSwitching ||
                runtimeStatusKey !== activeRuntimeSelectionKey
              }
              onClick={() => actions.submit()}
              title={
                parsingAttachments
                  ? t("composer.attachmentProgress.waitBeforeSending")
                  : executionRunning
                    ? t("composer.queueMessageTitle")
                    : t("composer.sendTitle")
              }
            >
              <Send aria-hidden="true" size={17} />
            </button>
            )}
            </ComposerDraftHasText>
          </div>
        </div>
      </div>
      <div
        className="composer-meta"
      >
        <div className="composer-meta__actions">
        {nativeClientAvailable && <RuntimeNativeClientActions
          browser={activeRuntimeSelection?.provider === "deepseek-harness"}
          contextKey={nativeClientContextKey}
          conversationId={view?.id}
          prepareConversation={actions.prepareNativeClientConversation}
          notify={actions.notify}
          onTerminal={openNativeTerminal}
        />}
        </div>
        {(runtimeContextCompactAvailable || composerContextMetrics) && (
        <div className="composer-meta__context">
        {runtimeContextCompactAvailable && (
          <button
            aria-busy={runtimeContextCompacting}
            aria-label={
              runtimeContextCompacting
                ? t("composer.context.compacting")
                : t("composer.context.compact")
            }
            className="composer-context-compact composer-icon-action"
            disabled={runtimeContextCompacting || isRunning}
            onClick={() => actions.compactRuntimeContext()}
            title={[
              runtimeContextCompacting
                ? t("composer.context.compacting")
                : t("composer.context.compact"),
              runtimeNativeSnapshot?.context.detail,
            ]
              .filter(Boolean)
              .join(" · ")}
            type="button"
          >
            {runtimeContextCompacting ? (
              <LoaderCircle
                aria-hidden="true"
                className="context-chip__spinner"
                size={14}
              />
            ) : (
              <FoldVertical aria-hidden="true" size={14} />
            )}
          </button>
        )}
        {composerContextMetrics && (
          <ComposerContextRing
            contextTokens={composerContextMetrics.contextTokens}
            progressLabel={t("composer.context.progressLabel")}
            summary={
              composerContextMetrics.denominatorTokens === undefined
                ? t(
                    composerContextMetrics.basis ===
                      "conversation"
                      ? composerContextMetrics.compressionEnabled
                        ? "composer.context.conversationThresholdUsage"
                        : "composer.context.conversationTokenCount"
                      : composerContextMetrics.compressionEnabled
                        ? composerContextMetrics.source ===
                          "provider"
                          ? "composer.context.confirmedThresholdUsage"
                          : "composer.context.thresholdUsage"
                        : composerContextMetrics.source ===
                            "provider"
                          ? "composer.context.confirmedTokenCount"
                          : "composer.context.tokenCount",
                    {
                      used: formatCompactTokens(
                        composerContextMetrics.contextTokens,
                      ),
                      total: formatCompactTokens(
                        composerContextMetrics.effectiveTriggerTokens,
                      ),
                    },
                  )
                : t(
                    composerContextMetrics.basis ===
                      "conversation"
                      ? "composer.context.conversationWindowUsage"
                      : composerContextMetrics.source ===
                          "provider"
                        ? "composer.context.confirmedWindowUsage"
                        : "composer.context.windowUsage",
                    {
                      used: formatCompactTokens(
                        composerContextMetrics.contextTokens,
                      ),
                      total: formatCompactTokens(
                        composerContextMetrics.denominatorTokens,
                      ),
                      percentage:
                        composerContextMetrics.percentage ??
                        0,
                    },
                  )}
            triggerText={
              // Without a window the summary already reads against the trigger.
              composerContextMetrics.compressionEnabled &&
              composerContextMetrics.denominatorTokens !== undefined
                ? t("composer.context.compressionTrigger", {
                    tokens: formatCompactTokens(
                      composerContextMetrics.effectiveTriggerTokens,
                    ),
                  })
                : undefined
            }
            triggerTokens={
              composerContextMetrics.compressionEnabled
                ? composerContextMetrics.effectiveTriggerTokens
                : undefined
            }
            windowTokens={composerContextMetrics.denominatorTokens}
          />
        )}
        </div>
        )}
        {contextError && (
          <span
            aria-label={contextError}
            className="composer-meta__error"
            id={composerContextErrorId}
            role="alert"
          >
            {contextError}
          </span>
        )}
      </div>
    </>
  );
});

const emptyLibraryIds: string[] = [];

/**
 * Closes a composer toolbar dialog when pointer or focus leaves it and its
 * trigger, and moves keyboard focus to its first enabled control on open.
 */
function useDismissibleComposerDialog(
  open: boolean,
  dialogRef: RefObject<HTMLElement | null>,
  triggerRef: RefObject<HTMLElement | null>,
  close: () => void,
): void {
  const document = useWindowDocument();
  useEffect(() => {
    if (!open) {
      return;
    }
    const isDialogTarget = (target: EventTarget | null): boolean =>
      isNode(target) &&
      (dialogRef.current?.contains(target) === true ||
        triggerRef.current?.contains(target) === true);
    const dismissOutside = (event: Event): void => {
      if (!isDialogTarget(event.target)) {
        close();
      }
    };
    const cancelFocus = requestFrame(document, () => {
      dialogRef.current
        ?.querySelector<HTMLElement>("button:not(:disabled), input:not(:disabled)")
        ?.focus();
    });
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    return () => {
      cancelFocus();
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
    };
  }, [close, dialogRef, document, open, triggerRef]);
}
