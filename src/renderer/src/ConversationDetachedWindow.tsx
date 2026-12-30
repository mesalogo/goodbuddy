import { createPortal } from "react-dom";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { conversationWindowPrefix } from "../../shared/conversation-window-contract";
import { installBundledUiFonts } from "./fonts";
import { mirrorDocument, WindowDocumentContext } from "./window-document";

/** Renders its children into a window of their own for as long as it is mounted. */
export function ConversationDetachedWindow({
  conversationId,
  title,
  features = "",
  children,
  onClose,
  onOpenFailed,
}: {
  conversationId: string;
  title: string;
  /** Where to open, as for `window.open`; otherwise its last or the default place. */
  features?: string;
  children: ReactNode;
  onClose: () => void;
  onOpenFailed: () => void;
}): React.JSX.Element | null {
  const [container, setContainer] = useState<HTMLElement>();
  const windowRef = useRef<Window>(null);
  const closed = useEffectEvent(onClose);
  const openFailed = useEffectEvent(onOpenFailed);
  const openWindow = useEffectEvent(() => window.open("about:blank", `${conversationWindowPrefix}${conversationId}`, features));
  useEffect(() => {
    let mounted = true;
    let release: (() => void) | undefined;
    // Deferred, so an effect that is undone at once never opens a window.
    queueMicrotask(() => {
      if (!mounted) return;
      const child = openWindow();
      if (!child) {
        openFailed();
        return;
      }
      windowRef.current = child;
      const stopMirroring = mirrorDocument(child.document);
      installBundledUiFonts(child.document);
      const root = child.document.createElement("div");
      root.className = "conversation-detached-root";
      child.document.body.append(root);
      const handleClose = (): void => closed();
      child.addEventListener("pagehide", handleClose);
      release = () => {
        stopMirroring();
        child.removeEventListener("pagehide", handleClose);
        if (!child.closed) child.close();
      };
      setContainer(root);
    });
    return () => {
      mounted = false;
      release?.();
      windowRef.current = null;
      setContainer(undefined);
    };
  }, [conversationId]);
  useEffect(() => {
    if (container && windowRef.current) windowRef.current.document.title = title;
  }, [container, title]);
  return container ? createPortal(
    <WindowDocumentContext value={container.ownerDocument}>{children}</WindowDocumentContext>,
    container,
  ) : null;
}
