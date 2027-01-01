import { MessageSquare, PanelRight } from "lucide-react";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useConversationViewPanel, type ConversationViewPanelStore } from "./conversation-view-panel-store";

/**
 * The tabs of one cell: its conversation first, then that cell's workbar. The
 * workbar owns the tab buttons; this component only provides its stable portal
 * target. Keeping one target per cell prevents a focused cell from moving the
 * terminal/browser tab row out of another cell.
 */
export function ConversationViewTabs({ store, conversationId, active, onActivate }: {
  store: ConversationViewPanelStore;
  conversationId: string;
  active: boolean;
  onActivate: () => void;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const workbar = useConversationViewPanel(store, state => state.workbars[conversationId]);
  const open = Boolean(workbar?.open);
  const attachSlot = useCallback(
    (element: HTMLElement | null) => store.attachConversationWorkbarSlot(conversationId, element),
    [conversationId, store],
  );
  return (
    <div aria-label={t("conversationViewPanel.tabs")} className="conversation-view-tabs" role="group">
      <button
        aria-pressed={!open}
        className="conversation-view-tab"
        onClick={() => {
          store.setWorkbar(conversationId, { open: false });
          if (!active) onActivate();
        }}
        title={t("conversationViewPanel.conversationTab")}
        type="button"
      >
        <MessageSquare aria-hidden="true" />
        <span>{t("conversationViewPanel.conversationTab")}</span>
      </button>
      {!open && (
        <button
          aria-label={t("conversationViewPanel.workspaceTab")}
          aria-pressed={false}
          className="conversation-view-tab conversation-view-tab--workspace"
          onClick={() => store.setWorkbar(conversationId, { open: true })}
          title={t("conversationViewPanel.workspaceTab")}
          type="button"
        >
          <PanelRight aria-hidden="true" />
          <span>{t("conversationViewPanel.workspaceTab")}</span>
        </button>
      )}
      <div
        className="conversation-view-tabs__slot"
        ref={attachSlot}
      />
    </div>
  );
}

/** Kept for older callers. Each cell now keeps its own workbar mounted. */
export function ConversationViewWorkbarPlaceholder({ store, conversationId, onActivate }: {
  store: ConversationViewPanelStore;
  conversationId: string;
  onActivate: () => void;
}): React.JSX.Element {
  void store;
  return (
    <button aria-label={conversationId} className="conversation-view-cell__placeholder" onClick={onActivate} type="button" />
  );
}
