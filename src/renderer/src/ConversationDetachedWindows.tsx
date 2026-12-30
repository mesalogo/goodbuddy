import { MessageSquare } from "lucide-react";
import {
  useCallback, useContext, useEffect, useEffectEvent, useMemo, useReducer, useRef, useState,
  type RefObject, type SetStateAction,
} from "react";
import { useTranslation } from "react-i18next";
import { projectChannelLabels, type AssistantArtifact, type AssistantProject } from "../../shared/assistant-contracts";
import type { MagicNoteCommentMode } from "../../shared/application-settings-contracts";
import type { MagicNoteCommentFormat } from "../../shared/magic-notes-contracts";
import type { AgentRuntimeProvider } from "../../shared/runtime-selection-contracts";
import { AppNotificationViewport } from "./AppNotificationViewport";
import { getConversationDisplayTitle } from "./chat-conversation";
import type { Message } from "./ChatTimeline";
import { Composer } from "./Composer";
import type { ComposerInputElement } from "./composer-input-dom";
import { createComposerMenuStore } from "./composer-menu-store";
import { useActiveConversationView } from "./conversation-selectors";
import { useConversationViewPanel, type ConversationViewPanelStore } from "./conversation-view-panel-store";
import { imagePromptInDraft, retryInDraft, type ConversationSendOptions } from "./conversation-window-send";
import { ConversationDetachedWindow } from "./ConversationDetachedWindow";
import { ConversationHistorySlot, type ConversationHistorySlotProps } from "./ConversationHistorySlot";
import { DocumentConversationContext } from "./DocumentConversationContext";
import { displayErrorMessage } from "./error-message";
import type { MessageEditHost } from "./message-edit-store";
import { MessageEditDialog } from "./MessageEditDialog";
import { NoteCaptureDialog } from "./NoteCaptureDialog";
import { appNotificationReducer, type AppNotificationInput } from "./notifications";
import type { RuntimeControlChoices } from "./runtime-control-choices";
import { SpeechTranscriptionPreview } from "./SpeechTranscriptionPreview";
import { useStableHandlers } from "./stable-derived-value";
import { useConversationComposer, type ConversationComposerHost } from "./use-conversation-composer";
import { useConversationMediaDialogs } from "./use-conversation-media-dialogs";
import { useConversationRuntime } from "./use-conversation-runtime";
import { openConversationWindow } from "./use-conversation-view";
import { useMagicNoteDraft, type MagicNoteDraft } from "./use-magic-note-draft";
import { useMessageEdit } from "./use-message-edit";
import { requestFrame, useWindowDocument } from "./window-document";

type Props = {
  store: ConversationViewPanelStore;
  /** What this window's input shares with the main window's. */
  composer: ConversationComposerHost;
  choices: RuntimeControlChoices;
  uninstalledRuntimes: readonly AgentRuntimeProvider[];
  projectOf: (conversationId: string) => AssistantProject | undefined;
  /** The same props the main window gives a conversation. */
  slotProps: (conversationId: string, active: boolean) => ConversationHistorySlotProps;
  /** Finished, failed or waiting without the user having seen it. */
  unviewed: (conversationId: string) => boolean;
  hasWorkspaceFile: (conversationId: string, href: string) => boolean;
  /** Editing a message works as in the main window, except for where the new branch opens. */
  messageEdit: MessageEditHost;
  /** Why an edited message cannot be sent now. */
  busyReason: (conversationId: string) => string | undefined;
  createNoteDraft: (conversationId: string, message?: Message, trigger?: HTMLElement) => Promise<MagicNoteDraft | undefined>;
  noteCommentMode?: MagicNoteCommentMode;
  noteCommentFormat?: MagicNoteCommentFormat;
  onLoadAttachments: (conversationId: string) => void;
  onAddImage: (conversationId: string, artifact: AssistantArtifact) => void;
  onSend: (conversationId: string, options: ConversationSendOptions) => Promise<void>;
  onStop: (conversationId: string, onError: (message: string) => void) => void;
  onViewed: (conversationId: string) => void;
  /** Shows a conversation in the main window, then calls `shown`. */
  onShowInMain: (conversationId: string, shown?: () => void) => void;
  onOpenFailed: (message: string) => void;
};

/** Pages and dialogs that exist once open in the main window, which may be hidden or covered. */
const showMainWindow = (): void => { void window.goodbuddy.app.show(); };

/** The composer of the main window, working for the conversation of this one. */
function DetachedComposer({ conversationId, host, inputRef, attachmentButtonRef, openImageViewer, notify }: {
  conversationId: string;
  host: Props;
  openImageViewer: ConversationComposerHost["openImageViewer"];
  inputRef: RefObject<ComposerInputElement | null>;
  attachmentButtonRef: RefObject<HTMLButtonElement | null>;
  notify: (notification: AppNotificationInput) => void;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const shared = host.composer;
  const { composerDrafts, conversationStore } = shared;
  const conversation = useActiveConversationView(conversationStore, conversationId);
  const project = host.projectOf(conversationId);
  const projectId = conversation?.projectId ?? "";
  const [menuStore] = useState(createComposerMenuStore);
  const runtimeMenuButtonRef = useRef<HTMLButtonElement>(null);
  const [contextError, setContextError] = useState<string>();
  const sendingRef = useRef(false);
  const setInput = useCallback(
    (update: SetStateAction<string>): void => composerDrafts.set(conversationId, update),
    [composerDrafts, conversationId],
  );
  const runtime = useConversationRuntime({
    conversationId, conversation, project, projectId, settings: shared.runtimeSettings,
    uninstalled: host.uninstalledRuntimes, choices: host.choices, setInput, inputRef,
    menuButtonRef: runtimeMenuButtonRef, closeRuntimeMenu: menuStore.closeRuntimeMenu,
    setConversations: conversationStore.set, notify,
  });
  const submit = async (): Promise<void> => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    const command = runtime.selection?.provider === "opencode"
      ? runtime.runtimeNativeSnapshot?.commands.find(item => item.id === runtime.selectedRuntimeCommand)
      : undefined;
    try {
      await host.onSend(conversationId, { command, runtimeBlocked: runtime.blockedReason });
      menuStore.closeMenus();
      if (command) runtime.setSelectedRuntimeCommand("");
    } catch (reason) {
      notify({ tone: "error", message: displayErrorMessage(reason, t("notices.sendFailed")) });
    } finally {
      sendingRef.current = false;
    }
  };
  const props = useConversationComposer({
    host: {
      ...shared,
      openImageViewer,
      openModelSettings: () => { showMainWindow(); shared.openModelSettings(); },
      openRuntimeSettings: (provider) => { showMainWindow(); shared.openRuntimeSettings(provider); },
      resolveReferenceSource: (provider) => { showMainWindow(); shared.resolveReferenceSource(provider); },
      startVoiceSession: (prepareConversation) => { showMainWindow(); shared.startVoiceSession(prepareConversation); },
      // The terminal opens in the sidebar of the conversation.
      openNativeTerminal: (...args) => host.onShowInMain(conversationId, () => shared.openNativeTerminal(...args)),
    },
    conversationId, conversation, project, projectId, runtime, inputRef, attachmentButtonRef, runtimeMenuButtonRef,
    menuStore, workspaceView: "window", contextError, setContextError, notify,
    submit: () => void submit(),
    stop: () => host.onStop(conversationId, (message) => notify({ tone: "error", message })),
  });
  return (
    <>
      <Composer {...props} />
      <SpeechTranscriptionPreview owner={conversationId} />
    </>
  );
}

/** The content of one window: the conversation as the main window shows it, with an input of its own. */
function DetachedConversation({ conversationId, host, onReplace }: {
  conversationId: string;
  host: Props;
  /** Shows another conversation in this place. */
  onReplace: (nextId: string, view: Window | null) => void;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const windowDocument = useWindowDocument();
  const inputRef = useRef<ComposerInputElement>(null);
  const attachmentButtonRef = useRef<HTMLButtonElement>(null);
  const [notifications, notify] = useReducer(appNotificationReducer, []);
  const { composerDrafts, referenceStore } = host.composer;
  const slot = host.slotProps(conversationId, true);
  const view = useActiveConversationView(slot.store, conversationId);
  const documents = useContext(DocumentConversationContext);
  const media = useConversationMediaDialogs(notify);
  const noteDraft = useMagicNoteDraft({ persisted: false });
  const capturingRef = useRef(false);
  const messageEdit = useMessageEdit({ ...host.messageEdit, openConversation: id => onReplace(id, windowDocument.defaultView) });
  useEffect(() => () => messageEdit.abandon(), [messageEdit]);

  const focusInput = (): void => {
    requestFrame(windowDocument, () => inputRef.current?.focus());
  };
  const handlers = useStableHandlers({
    onRetry: (content: string) => {
      retryInDraft(composerDrafts, referenceStore, conversationId, content);
      focusInput();
    },
    onSetInput: (value: string) => {
      composerDrafts.set(conversationId, value);
      focusInput();
    },
    onEditImage: (artifact: AssistantArtifact) => {
      host.onAddImage(conversationId, artifact);
      focusInput();
    },
    onReselectImageSources: (operation: Parameters<typeof slot.onReselectImageSources>[0]) => {
      if (operation.conversationId !== conversationId) return;
      imagePromptInDraft(composerDrafts, operation, t);
      inputRef.current?.focus();
      attachmentButtonRef.current?.click();
    },
    onOpenWorkspaceFile: (href: string): boolean => {
      if (!host.hasWorkspaceFile(conversationId, href)) return false;
      host.onShowInMain(conversationId, () => slot.onOpenWorkspaceFile?.(href));
      return true;
    },
    onAddToNote: async (id: string, message?: Message, trigger?: HTMLElement): Promise<void> => {
      if (capturingRef.current || noteDraft.draft) return;
      capturingRef.current = true;
      try {
        noteDraft.setDraft(await host.createNoteDraft(id, message, trigger));
      } catch (reason) {
        notify({ tone: "error", message: displayErrorMessage(reason, t("magicNotes:errors.operationFailed")) });
      } finally {
        capturingRef.current = false;
      }
    },
    onOpenSourceConversation: (id: string) => {
      showMainWindow();
      slot.onOpenSourceConversation?.(id);
    },
    onOpenImageModelSettings: () => {
      showMainWindow();
      slot.onOpenImageModelSettings();
    },
  });
  const documentHandlers = useStableHandlers({
    create: () => documents!.create(),
    notify: (message: string) => notify({ tone: "success", message }),
    navigate: (id: string) => {
      showMainWindow();
      documents!.navigate(id);
    },
    openImage: (src: string, title: string, trigger: HTMLElement) => media.showImage({ src, title }, trigger),
  });
  const remote = view?.remote;
  const documentConversation = useMemo(
    () => ({ ...documentHandlers, activeId: remote ? undefined : conversationId }),
    [conversationId, documentHandlers, remote],
  );

  const loadAttachments = useEffectEvent(() => host.onLoadAttachments(conversationId));
  useEffect(() => loadAttachments(), []);

  const unviewed = host.unviewed(conversationId);
  const markViewed = useEffectEvent(() => {
    if (host.unviewed(conversationId)) host.onViewed(conversationId);
  });
  useEffect(() => {
    const child = windowDocument.defaultView;
    const listener = (): void => markViewed();
    child?.addEventListener("focus", listener);
    child?.addEventListener("pointerdown", listener);
    return () => {
      child?.removeEventListener("focus", listener);
      child?.removeEventListener("pointerdown", listener);
    };
  }, [windowDocument]);
  useEffect(() => {
    if (unviewed && windowDocument.hasFocus()) markViewed();
  }, [unviewed, windowDocument]);

  return (
    <DocumentConversationContext value={documentConversation}>
      <div className="chat-scroll-region">
        <ConversationHistorySlot
          {...slot}
          {...handlers}
          onAddToNote={slot.onAddToNote && handlers.onAddToNote}
          onDownloadImage={media.downloadImage}
          onEditMessage={messageEdit.open}
          onOpenCitationContext={media.openCitationContext}
          onOpenCitationSource={media.openCitationSource}
          onOpenImage={media.openImageViewer}
        />
      </div>
      <footer className="composer-wrap">
        {remote ? (
          <div className="remote-conversation-notice">
            <MessageSquare aria-hidden="true" size={18} />
            <div>
              <strong>{t("chat.remote.title")}</strong>
              <span>{t("chat.remote.continueInClient", { client: projectChannelLabels[remote.channel] })}</span>
            </div>
          </div>
        ) : (
          <DetachedComposer
            attachmentButtonRef={attachmentButtonRef}
            conversationId={conversationId}
            host={host}
            inputRef={inputRef}
            notify={notify}
            openImageViewer={media.openImageViewer}
          />
        )}
      </footer>
      <MessageEditDialog store={messageEdit} unavailableReason={host.busyReason} />
      {noteDraft.draft && slot.onAddToNote && (
        <NoteCaptureDialog
          commentFormat={host.noteCommentFormat}
          commentMode={host.noteCommentMode}
          onNotify={notify}
          state={noteDraft}
        />
      )}
      {noteDraft.confirmation}
      {media.dialogs}
      <AppNotificationViewport dispatch={notify} notifications={notifications} />
    </DocumentConversationContext>
  );
}

function DetachedConversationWindow({ conversationId, host, places }: {
  conversationId: string;
  host: Props;
  /** Where windows open that take the place of another one. */
  places: Map<string, string>;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const { store: conversationStore } = host.slotProps(conversationId, true);
  const view = useActiveConversationView(conversationStore, conversationId);
  const conversation = view && conversationStore.getConversation(conversationId);
  const defaultTitle = t("conversation.defaultTitle");
  return (
    <ConversationDetachedWindow
      conversationId={conversationId}
      features={places.get(conversationId)}
      onClose={() => host.store.attach(conversationId)}
      onOpenFailed={() => {
        host.store.attach(conversationId);
        host.onOpenFailed(t("conversationViewPanel.windowFailed"));
      }}
      title={conversation ? getConversationDisplayTitle(conversation, defaultTitle) : defaultTitle}
    >
      <DetachedConversation
        conversationId={conversationId}
        host={host}
        onReplace={(nextId, view) => {
          if (view) places.set(nextId, `left=${view.screenX},top=${view.screenY},width=${view.outerWidth},height=${view.outerHeight}`);
          host.store.replaceDetached(conversationId, nextId);
        }}
      />
    </ConversationDetachedWindow>
  );
}

/** Stands in the main window for a conversation that has a window of its own. */
export function ConversationDetachedNotice({ store, conversationId }: {
  store: ConversationViewPanelStore;
  conversationId: string;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const inPanel = useConversationViewPanel(store, state => state.open);
  return (
    <div className="conversation-detached-notice">
      <p>{t("conversationViewPanel.detached")}</p>
      <div>
        <button className="secondary-button" onClick={() => openConversationWindow(store, conversationId)} type="button">
          {t("conversationViewPanel.showWindow")}
        </button>
        <button className="secondary-button" onClick={() => store.attach(conversationId)} type="button">
          {t(inPanel ? "conversationViewPanel.returnToPanel" : "conversationViewPanel.returnToMain")}
        </button>
      </div>
    </div>
  );
}

/** All conversations shown in windows of their own; they work whatever the main window shows. */
export function ConversationDetachedWindows(props: Props): React.JSX.Element {
  const ids = useConversationViewPanel(props.store, state => state.detachedIds);
  const [places] = useState(() => new Map<string, string>());
  return <>{ids.map(id => <DetachedConversationWindow conversationId={id} host={props} key={id} places={places} />)}</>;
}
