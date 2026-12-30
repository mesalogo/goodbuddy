import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Download, X } from "lucide-react";
import type { KnowledgeSearchReference } from "../../shared/contracts";
import type { ImageViewerItem } from "./ChatTimeline";
import { activateModalFocus, trapTabFocus } from "./dialog-focus";
import {
  KnowledgeCitationDialog,
  type KnowledgeCitationContextView,
} from "./KnowledgeCitationDialog";
import type { AppNotificationInput } from "./notifications";
import { requestFrame, useWindowDocument } from "./window-document";

const imageDataUrlPattern = /^data:image\/(png|jpeg|webp);base64,/u;

function getImageDownloadName(
  title: string,
  src: string,
  fallbackTitle: string,
): string {
  const extension = imageDataUrlPattern.exec(src)?.[1] ?? "png";
  const normalizedExtension = extension === "jpeg" ? "jpg" : extension;
  const safeTitle =
    title
      .replace(/\.(?:jpe?g|png|webp)$/iu, "")
      .replace(/[\\/:*?"<>|]/gu, "_")
      .trim() || fallbackTitle;
  return `${safeTitle}.${normalizedExtension}`;
}

/**
 * The full-size image viewer and the knowledge citation dialog opened from
 * chat messages. Returns stable openers plus the dialogs to render.
 */
export function useConversationMediaDialogs(
  notify: (notification: AppNotificationInput) => void,
): {
  openImageViewer: (item: ImageViewerItem, trigger: HTMLElement) => void;
  /** Opens an image the caller has already validated, such as a document preview. */
  showImage: (item: ImageViewerItem, trigger: HTMLElement) => void;
  downloadImage: (item: ImageViewerItem) => void;
  openCitationContext: (reference: KnowledgeSearchReference) => Promise<void>;
  openCitationSource: (reference: KnowledgeSearchReference) => Promise<void>;
  dialogs: ReactNode;
} {
  const { t } = useTranslation("app");
  const windowDocument = useWindowDocument();
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const notifyRef = useRef(notify);
  useEffect(() => {
    notifyRef.current = notify;
  }, [notify]);
  const [imageViewerItem, setImageViewerItem] = useState<ImageViewerItem>();
  const [citationDialog, setCitationDialog] = useState<{
    reference: KnowledgeSearchReference;
    context?: KnowledgeCitationContextView;
    loading: boolean;
    error?: string;
  }>();
  const citationRequestRef = useRef(0);
  const imageViewerTriggerRef = useRef<HTMLElement | undefined>(undefined);
  const imageViewerDialogRef = useRef<HTMLElement>(null);
  const imageViewerCloseRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!imageViewerItem) {
      return;
    }
    return activateModalFocus(() => imageViewerCloseRef.current);
  }, [imageViewerItem]);

  const showImage = useCallback(
    (item: ImageViewerItem, trigger: HTMLElement): void => {
      imageViewerTriggerRef.current = trigger;
      setImageViewerItem(item);
    },
    [],
  );

  const openImageViewer = useCallback(
    (item: ImageViewerItem, trigger: HTMLElement): void => {
      if (!imageDataUrlPattern.test(item.src)) {
        notifyRef.current({
          tone: "error",
          message: tRef.current("notices.imageUnavailable"),
        });
        return;
      }
      showImage(item, trigger);
    },
    [showImage],
  );

  const closeImageViewer = (): void => {
    const trigger = imageViewerTriggerRef.current;
    setImageViewerItem(undefined);
    imageViewerTriggerRef.current = undefined;
    requestFrame(windowDocument, () => trigger?.focus());
  };

  const openCitationContext = useCallback(
    async (reference: KnowledgeSearchReference): Promise<void> => {
      const request = ++citationRequestRef.current;
      if (reference.external) {
        setCitationDialog({ reference, loading: false });
        return;
      }
      setCitationDialog({
        reference,
        loading: true,
      });
      if (!reference.chunkId || !reference.documentId) {
        setCitationDialog({
          reference,
          loading: false,
          error: tRef.current("chat.citations.contextUnavailable"),
        });
        return;
      }
      try {
        const context = await window.goodbuddy.knowledge.getReferenceContext({
          knowledgeBaseId: reference.libraryId,
          documentId: reference.documentId,
          chunkId: reference.chunkId,
        });
        if (request !== citationRequestRef.current) return;
        setCitationDialog({
          reference,
          loading: false,
          context: {
            libraryName: reference.libraryName,
            documentName: context.documentTitle,
            sourceName: context.sourceDisplayName,
            locator: context.locator,
            matchedContent: context.matchedContent,
            contextContent: context.contextContent,
            truncated: context.truncated,
          },
        });
      } catch (reason) {
        if (request !== citationRequestRef.current) return;
        setCitationDialog({
          reference,
          loading: false,
          error:
            reason instanceof Error
              ? reason.message
              : tRef.current("chat.citations.contextUnavailable"),
        });
      }
    },
    [],
  );

  const openCitationSource = useCallback(
    async (reference: KnowledgeSearchReference): Promise<void> => {
      if (reference.external || !reference.chunkId || !reference.documentId) {
        return;
      }
      try {
        await window.goodbuddy.knowledge.openReferenceSource({
          knowledgeBaseId: reference.libraryId,
          documentId: reference.documentId,
          chunkId: reference.chunkId,
        });
      } catch (reason) {
        notifyRef.current({
          tone: "error",
          message:
            reason instanceof Error
              ? reason.message
              : tRef.current("chat.citations.openFailed"),
        });
      }
    },
    [],
  );

  const downloadImage = useCallback((item: ImageViewerItem): void => {
    if (!imageDataUrlPattern.test(item.src)) {
      notifyRef.current({
        tone: "error",
        message: tRef.current("notices.imageUnavailable"),
      });
      return;
    }
    const anchor = document.createElement("a");
    anchor.href = item.src;
    anchor.download = getImageDownloadName(
      item.title,
      item.src,
      tRef.current("chat.images.fallbackTitle"),
    );
    anchor.rel = "noopener";
    anchor.click();
    notifyRef.current({
      tone: "info",
      message: tRef.current("notices.imageDownloadStarted"),
    });
  }, []);

  const dialogs = (
    <>
      {citationDialog && (
        <KnowledgeCitationDialog
          context={citationDialog.context}
          error={citationDialog.error}
          loading={citationDialog.loading}
          onClose={() => { citationRequestRef.current++; setCitationDialog(undefined); }}
          onOpenSource={async () => {
            const { reference } = citationDialog;
            if (reference.external || !reference.chunkId || !reference.documentId) {
              throw new Error(t("chat.citations.contextUnavailable"));
            }
            await window.goodbuddy.knowledge.openReferenceSource({
              knowledgeBaseId: reference.libraryId,
              documentId: reference.documentId,
              chunkId: reference.chunkId,
            });
          }}
          reference={citationDialog.reference}
        />
      )}
      {imageViewerItem && createPortal(
        <div
          className="image-viewer-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeImageViewer();
            }
          }}
        >
          <section
            aria-labelledby="image-viewer-title"
            aria-modal="true"
            className="image-viewer-dialog"
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                closeImageViewer();
                return;
              }
              trapTabFocus(event, imageViewerDialogRef.current);
            }}
            ref={imageViewerDialogRef}
            role="dialog"
          >
            <header className="image-viewer-dialog__header">
              <strong id="image-viewer-title">
                {imageViewerItem.title}
              </strong>
              <div>
                <button
                  aria-label={t("chat.images.downloadImage")}
                  className="icon-button attachment-action"
                  title={t("chat.images.downloadImage")}
                  data-tooltip={t("chat.images.downloadImage")}
                  onClick={() => downloadImage(imageViewerItem)}
                  type="button"
                >
                  <Download size={16} aria-hidden="true" />
                </button>
                <button
                  aria-label={t("chat.images.closeViewer")}
                  className="icon-button"
                  onClick={closeImageViewer}
                  ref={imageViewerCloseRef}
                  type="button"
                >
                  <X size={16} />
                </button>
              </div>
            </header>
            <div className="image-viewer-dialog__content">
              <img alt={imageViewerItem.title} src={imageViewerItem.src} />
            </div>
          </section>
        </div>,
        windowDocument.body
      )}
    </>
  );

  return {
    openImageViewer,
    showImage,
    downloadImage,
    openCitationContext,
    openCitationSource,
    dialogs,
  };
}
