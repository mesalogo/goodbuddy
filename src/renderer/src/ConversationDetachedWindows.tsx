import { MessageSquare, Send, Square } from "lucide-react";
import { useContext, useEffect, useEffectEvent, useMemo, useRef, useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { projectChannelLabels, type AssistantArtifact, type ConversationQueueItem } from "../../shared/assistant-contracts";
import { getConversationDisplayTitle } from "./chat-conversation";
import { ComposerDraftEffect, ComposerDraftHasText, ComposerDraftText, type ComposerDraftStore } from "./composer-draft-store";
import type { ComposerInputElement } from "./composer-input-dom";
import { ComposerInput } from "./ComposerInput";
import { resizeComposerTextarea } from "./composer-textarea";
import { useActiveConversationView } from "./conversation-selectors";
import { useConversationViewPanel, type ConversationViewPanelStore } from "./conversation-view-panel-store";
import { retryInDraft } from "./conversation-window-send";
import { ConversationDetachedWindow } from "./ConversationDetachedWindow";
import { ConversationHistorySlot, type ConversationHistorySlotProps } from "./ConversationHistorySlot";
import { ConversationInputQueue } from "./ConversationInputQueue";
import { DocumentConversationContext } from "./DocumentConversationContext";
import { displayErrorMessage } from "./error-message";
import { useExternalReferences, type ExternalReferenceStore } from "./external-references";
import { useStableHandlers } from "./stable-derived-value";
import { useConversationHasBusyTask } from "./task-selectors";
import { openConversationWindow } from "./use-conversation-view";
import { useWindowDocument } from "./window-document";

type Props = {
  store: ConversationViewPanelStore;
  drafts: ComposerDraftStore;
  references: ExternalReferenceStore;
  /** The same props the main window gives a conversation. */
  slotProps: (conversationId: string, active: boolean) => ConversationHistorySlotProps;
  queueItems: readonly ConversationQueueItem[];
  queueActions: Pick<ComponentProps<typeof ConversationInputQueue>, "onInterruptAndRun" | "onRemove">;
  /** Files and images waiting in the conversation's draft. */
  attachmentCount: (conversationId: string) => number;
  /** Finished, failed or waiting without the user having seen it. */
  unviewed: (conversationId: string) => boolean;
  hasWorkspaceFile: (conversationId: string, href: string) => boolean;
  onLoadAttachments: (conversationId: string) => void;
  onAddImage: (conversationId: string, artifact: AssistantArtifact) => void;
  onSend: (conversationId: string) => Promise<void>;
  onStop: (conversationId: string, onError: (message: string) => void) => void;
  onViewed: (conversationId: string) => void;
  /** Shows a conversation in the main window, then calls `shown`. */
  onShowInMain: (conversationId: string, shown?: () => void) => void;
  onOpenFailed: (message: string) => void;
};

/** Pages and dialogs that exist once open in the main window, which may be hidden or covered. */
const showMainWindow = (): void => { void window.goodbuddy.app.show(); };

function DetachedComposer({
  conversationId, drafts, references, inputRef, running, queueItems, queueActions, attachmentCount, onSend, onStop,
}: Pick<Props, "drafts" | "references" | "queueActions" | "onSend" | "onStop"> & {
  conversationId: string;
  inputRef: React.RefObject<ComposerInputElement | null>;
  running: boolean;
  queueItems: ConversationQueueItem[];
  attachmentCount: number;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const draftReferences = useExternalReferences(references, conversationId);
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const send = async (): Promise<void> => {
    if (sending) return;
    setSending(true);
    setError(undefined);
    try {
      await onSend(conversationId);
    } catch (reason) {
      setError(displayErrorMessage(reason, t("notices.sendFailed")));
    } finally {
      setSending(false);
    }
  };
  return (
    <>
      <ConversationInputQueue {...queueActions} items={queueItems} onError={setError} running={running} />
      <div className="composer">
        <div className="composer__input">
          <ComposerDraftText conversationId={conversationId} store={drafts}>
            {(draft) => (
              <>
                <ComposerInput
                  aria-label={t("composer.inputLabel")}
                  conversationId={conversationId}
                  inputRef={inputRef}
                  onInputSelection={() => undefined}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" || event.shiftKey) return;
                    event.preventDefault();
                    void send();
                  }}
                  onPaste={() => undefined}
                  onValueChange={(value) => drafts.set(conversationId, value)}
                  placeholder={t("conversationViewPanel.inputPlaceholder")}
                  references={draftReferences}
                  rows={2}
                  value={draft}
                />
                {/* After the textarea, so its ref is attached first. */}
                <ComposerDraftEffect draft={draft} onCommit={() => resizeComposerTextarea(inputRef.current)} />
              </>
            )}
          </ComposerDraftText>
        </div>
        <div className="composer__toolbar">
          <div className="composer__controls conversation-detached__note">
            {error
              ? <span role="alert">{error}</span>
              : attachmentCount > 0 && <span>{t("conversationViewPanel.windowAttachments", { count: attachmentCount })}</span>}
          </div>
          <div className="composer__submit-actions">
            {running && (
              <button
                aria-label={t("composer.stop")}
                className="send-button send-button--stop"
                onClick={() => onStop(conversationId, setError)}
                title={t("composer.stop")}
                type="button"
              >
                <Square aria-hidden="true" fill="currentColor" size={15} />
              </button>
            )}
            <ComposerDraftHasText conversationId={conversationId} store={drafts}>
              {(hasText) => (
                <button
                  aria-label={t(running ? "composer.queueMessage" : "composer.send")}
                  className="send-button"
                  disabled={!hasText || sending}
                  onClick={() => void send()}
                  title={t(running ? "composer.queueMessageTitle" : "composer.sendTitle")}
                  type="button"
                >
                  <Send aria-hidden="true" size={17} />
                </button>
              )}
            </ComposerDraftHasText>
          </div>
        </div>
      </div>
    </>
  );
}

/** The content of one window: the conversation as the main window shows it, with an input of its own. */
function DetachedConversation({ conversationId, host }: { conversationId: string; host: Props }): React.JSX.Element {
  const { t } = useTranslation("app");
  const windowDocument = useWindowDocument();
  const inputRef = useRef<ComposerInputElement>(null);
  const slot = host.slotProps(conversationId, true);
  const view = useActiveConversationView(slot.store, conversationId);
  const busy = useConversationHasBusyTask(slot.taskStore, conversationId);
  const documents = useContext(DocumentConversationContext);

  const focusInput = (): void => {
    windowDocument.defaultView?.requestAnimationFrame(() => inputRef.current?.focus());
  };
  const handlers = useStableHandlers({
    onRetry: (content: string) => {
      retryInDraft(host.drafts, host.references, conversationId, content);
      focusInput();
    },
    onSetInput: (value: string) => {
      host.drafts.set(conversationId, value);
      focusInput();
    },
    onEditImage: (artifact: AssistantArtifact) => {
      host.onAddImage(conversationId, artifact);
      focusInput();
    },
    onReselectImageSources: (...args: Parameters<typeof slot.onReselectImageSources>) => {
      // Choosing files needs the full composer, so the conversation goes back to the main window.
      host.store.attach(conversationId);
      host.onShowInMain(conversationId, () => slot.onReselectImageSources(...args));
    },
    onOpenWorkspaceFile: (href: string): boolean => {
      if (!host.hasWorkspaceFile(conversationId, href)) return false;
      host.onShowInMain(conversationId, () => slot.onOpenWorkspaceFile?.(href));
      return true;
    },
    onEditMessage: (...args: Parameters<NonNullable<typeof slot.onEditMessage>>) => {
      showMainWindow();
      slot.onEditMessage?.(...args);
    },
    onAddToNote: (...args: Parameters<NonNullable<typeof slot.onAddToNote>>) =>
      host.onShowInMain(conversationId, () => slot.onAddToNote?.(...args)),
    onOpenSourceConversation: (id: string) => {
      showMainWindow();
      slot.onOpenSourceConversation?.(id);
    },
    onOpenImageModelSettings: () => {
      showMainWindow();
      slot.onOpenImageModelSettings();
    },
    onOpenCitationContext: (...args: Parameters<typeof slot.onOpenCitationContext>) => {
      showMainWindow();
      return slot.onOpenCitationContext(...args);
    },
    onOpenCitationSource: (...args: Parameters<typeof slot.onOpenCitationSource>) => {
      showMainWindow();
      return slot.onOpenCitationSource(...args);
    },
    onOpenImage: (...args: Parameters<typeof slot.onOpenImage>) => {
      showMainWindow();
      slot.onOpenImage(...args);
    },
  });
  const documentHandlers = useStableHandlers({
    create: () => documents!.create(),
    notify: (message: string) => documents!.notify(message),
    navigate: (id: string) => {
      showMainWindow();
      documents!.navigate(id);
    },
    openImage: (src: string, title: string, trigger: HTMLElement) => {
      showMainWindow();
      documents!.openImage(src, title, trigger);
    },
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
            attachmentCount={host.attachmentCount(conversationId)}
            conversationId={conversationId}
            drafts={host.drafts}
            inputRef={inputRef}
            onSend={host.onSend}
            onStop={host.onStop}
            queueActions={host.queueActions}
            queueItems={host.queueItems.filter(item => item.conversationId === conversationId)}
            references={host.references}
            running={Boolean(view?.running) || busy}
          />
        )}
      </footer>
    </DocumentConversationContext>
  );
}

function DetachedConversationWindow({ conversationId, host }: { conversationId: string; host: Props }): React.JSX.Element {
  const { t } = useTranslation("app");
  const { store: conversationStore } = host.slotProps(conversationId, true);
  const view = useActiveConversationView(conversationStore, conversationId);
  const conversation = view && conversationStore.getConversation(conversationId);
  const defaultTitle = t("conversation.defaultTitle");
  return (
    <ConversationDetachedWindow
      conversationId={conversationId}
      onClose={() => host.store.attach(conversationId)}
      onOpenFailed={() => {
        host.store.attach(conversationId);
        host.onOpenFailed(t("conversationViewPanel.windowFailed"));
      }}
      title={conversation ? getConversationDisplayTitle(conversation, defaultTitle) : defaultTitle}
    >
      <DetachedConversation conversationId={conversationId} host={host} />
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
  return <>{ids.map(id => <DetachedConversationWindow conversationId={id} host={props} key={id} />)}</>;
}
