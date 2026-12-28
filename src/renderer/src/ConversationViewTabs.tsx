import { MessageSquare } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useConversationViewPanel, type ConversationViewPanelStore } from "./conversation-view-panel-store";
import { isWorkbarTabOf } from "./workbar-tab-scope";
import { WorkbarAppIcon } from "./WorkbarAppIcon";

/**
 * The tabs of one cell: its conversation first, then the workbar. The window has
 * one workbar, whose own tab row moves into the active cell; the other cells
 * show the same tabs as plain buttons that bring it over.
 */
export function ConversationViewTabs({ store, conversationId, projectId, active, onActivate }: {
  store: ConversationViewPanelStore;
  conversationId: string;
  projectId?: string;
  active: boolean;
  onActivate: () => void;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const workbar = useConversationViewPanel(store, state => state.workbars[conversationId]);
  const tabs = useConversationViewPanel(store, state => state.workbarTabs);
  const open = Boolean(workbar?.open);
  const { attachWorkbarSlot } = store;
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
      {active ? <div className="conversation-view-tabs__slot" key="slot" ref={attachWorkbarSlot} /> : (
        <div className="conversation-view-tabs__slot" key="tabs">
          {tabs.filter(tab => isWorkbarTabOf(tab, conversationId, projectId)).map(tab => (
            <button
              aria-pressed={open && tab.id === workbar?.instanceId}
              className="conversation-view-tab"
              key={tab.id}
              onClick={(event) => {
                const cell = event.currentTarget.closest(".conversation-view-cell");
                store.setWorkbar(conversationId, { open: true, instanceId: tab.id });
                onActivate();
                // This button makes way for the workbar's own tab; the focus goes with it.
                requestAnimationFrame(() => {
                  cell?.querySelector<HTMLElement>(`[data-workbar-tab="${tab.id}"]`)?.focus();
                });
              }}
              title={tab.title}
              type="button"
            >
              <WorkbarAppIcon appId={tab.appId} />
              <span>{tab.title}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Covers the conversation of an inactive cell whose tab is open; the workbar shows in one cell at a time. */
export function ConversationViewWorkbarPlaceholder({ store, conversationId, onActivate }: {
  store: ConversationViewPanelStore;
  conversationId: string;
  onActivate: () => void;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const tab = useConversationViewPanel(store, state =>
    state.workbarTabs.find(item => item.id === state.workbars[conversationId]?.instanceId));
  return (
    <button className="conversation-view-cell__placeholder" onClick={onActivate} type="button">
      {tab && <WorkbarAppIcon appId={tab.appId} />}
      {tab && <strong>{tab.title}</strong>}
      <span>{t("conversationViewPanel.showHere")}</span>
    </button>
  );
}
