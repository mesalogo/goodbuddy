import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { conversationViewBoundIds } from "./conversation-view-layout";
import {
  useConversationViewPanel,
  type ConversationViewPanelState,
  type ConversationViewPanelStore,
} from "./conversation-view-panel-store";
import type { AssistantSidebarTab } from "./RightAssistantSidebar";

/** Whether the open panel has a cell in which this conversation's workbar can show. */
const hasCell = (state: ConversationViewPanelState, conversationId: string): boolean =>
  state.open && !state.detachedIds.includes(conversationId) &&
  conversationViewBoundIds(state.layout).includes(conversationId);

/**
 * Whether the window's workbar is open. Beside the chat this is one switch; in
 * the conversation view panel every conversation has its own, so moving between
 * cells never opens or closes anything the user did not touch.
 */
export function useWorkbarOpen({ store, activeId, activeIdRef, view, viewRef }: {
  store: ConversationViewPanelStore;
  activeId: string;
  /** The refs are current before the next render, right after an activation or a page change. */
  activeIdRef: RefObject<string>;
  view: string;
  viewRef: RefObject<string>;
}): {
  open: boolean;
  /** False while the panel has no cell for the active conversation, so there is nothing to open. */
  available: boolean;
  setOpen: (open: boolean) => void;
  tab: AssistantSidebarTab;
  setTab: (tab: AssistantSidebarTab) => void;
  /** Shows the browser an agent started to use. */
  openBrowser: () => void;
  /** The conversation whose panel record the workbar follows, if any. */
  panelConversationId?: string;
  /** Whether the workbar sits inside that conversation's cell instead of beside the page. */
  inCell: boolean;
} {
  const [sideOpen, setSideOpen] = useState(() => window.innerWidth >= 1280);
  const [tab, setTab] = useState<AssistantSidebarTab>("tasks");
  const panelShown = useConversationViewPanel(store, state => state.open) && view === "chat";
  const celled = useConversationViewPanel(store, state => hasCell(state, activeId)) && panelShown;
  const recordOpen = useConversationViewPanel(store, state => Boolean(state.workbars[activeId]?.open));
  const maximized = useConversationViewPanel(store, state => Boolean(state.maximizedLeafId));
  const wasPanelShown = useRef(false);

  // The page-level workbar is hidden while the panel is open. Carry its current
  // visibility into the active cell once, so opening the panel does not make a
  // visible workbar disappear or require a second click on a tab.
  useEffect(() => {
    if (panelShown && !wasPanelShown.current && celled && sideOpen && !store.getState().workbars[activeId]) {
      store.setWorkbar(activeId, { open: sideOpen });
    }
    wasPanelShown.current = panelShown;
  }, [activeId, celled, panelShown, sideOpen, store]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const compactLayout = window.matchMedia("(max-width: 1279px)");
    const closeWhenCompact = (): void => { if (compactLayout.matches) setSideOpen(false); };
    closeWhenCompact();
    compactLayout.addEventListener("change", closeWhenCompact);
    return () => compactLayout.removeEventListener("change", closeWhenCompact);
  }, []);

  const setOpen = useCallback((open: boolean): void => {
    const state = store.getState();
    if (!state.open || viewRef.current !== "chat") setSideOpen(open);
    else if (hasCell(state, activeIdRef.current)) store.setWorkbar(activeIdRef.current, { open });
  }, [activeIdRef, store, viewRef]);
  const openBrowser = useCallback((): void => {
    setSideOpen(true);
    // In the panel an agent must not cover the conversation the user is reading.
    if (!store.getState().open || viewRef.current !== "chat") setTab("browser");
  }, [store, viewRef]);

  return {
    open: panelShown ? celled && recordOpen : sideOpen,
    available: celled || !panelShown,
    setOpen,
    tab,
    setTab,
    openBrowser,
    panelConversationId: celled ? activeId : undefined,
    inCell: celled && !maximized,
  };
}
