import { Columns2, Grid2X2, Grid3X2, Grid3X3, Layers, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AnchoredMenu } from "./AnchoredMenu";
import {
  unplacedConversationIds,
  type ConversationViewItem,
  type ConversationViewStatuses,
} from "./conversation-view-items";
import { conversationViewPresetObstacle } from "./conversation-view-layout";
import { useConversationViewPanel, type ConversationViewPanelStore } from "./conversation-view-panel-store";
import { ConversationViewStatusDot } from "./ConversationViewStatusDot";

const presets = [
  { rows: 1, columns: 2, Icon: Columns2 },
  { rows: 2, columns: 2, Icon: Grid2X2 },
  { rows: 3, columns: 3, Icon: Grid3X3 },
  // Six cells are a useful compromise between the two common presets: two
  // rows leave each conversation readable while three columns fit a wider
  // working set on a desktop display.
  { rows: 2, columns: 3, Icon: Grid3X2 },
];

/** Panel controls; they take the place of the conversation title in the top bar. */
export function ConversationViewToolbar({ store, statuses, listItems, onOpenConversation, onClose }: {
  store: ConversationViewPanelStore;
  statuses: ConversationViewStatuses;
  /** Reads the ordered conversations when the menu needs them. */
  listItems: () => ConversationViewItem[];
  onOpenConversation: (conversationId: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const menuId = useId();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const panel = useConversationViewPanel(store, state => state);
  const unplaced = unplacedConversationIds(panel, statuses);
  return (
    <div className="conversation-view-toolbar">
      <strong className="conversation-view-toolbar__title">{t("navigation.viewPanel")}</strong>
      <div className="conversation-view-toolbar__presets" role="group" aria-label={t("conversationViewPanel.layout")}>
        {presets.map(({ rows, columns, Icon }) => {
          const obstacle = panel.size && conversationViewPresetObstacle(panel.size, rows, columns);
          const label = t("conversationViewPanel.preset", { rows, columns });
          return (
            <button
              aria-label={label}
              className="icon-button"
              disabled={Boolean(obstacle)}
              key={`${rows}x${columns}`}
              onClick={() => store.applyPreset(rows, columns)}
              title={obstacle ? `${label} · ${t(`conversationViewPanel.panelObstacle.${obstacle}`)}` : label}
              type="button"
            >
              <Icon aria-hidden="true" size={16} />
            </button>
          );
        })}
      </div>
      <button
        aria-controls={menuOpen ? menuId : undefined}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        className="secondary-button conversation-view-toolbar__button"
        onClick={() => setMenuOpen(open => !open)}
        ref={menuButtonRef}
        type="button"
      >
        <Layers aria-hidden="true" size={14} />
        <span>{t("conversationViewPanel.unplaced")}</span>
        {unplaced.size > 0 && <b>{unplaced.size}</b>}
      </button>
      <button className="secondary-button conversation-view-toolbar__button" onClick={onClose} type="button">
        <X aria-hidden="true" size={14} />
        <span>{t("conversationViewPanel.close")}</span>
      </button>
      {menuOpen && (
        <AnchoredMenu
          anchorRef={menuButtonRef}
          id={menuId}
          label={t("conversationViewPanel.unplaced")}
          onClose={() => setMenuOpen(false)}
        >
          {unplaced.size === 0 && <p>{t("conversationViewPanel.unplacedEmpty")}</p>}
          {listItems().filter(item => unplaced.has(item.id)).map(item => (
            <button
              key={item.id}
              onClick={() => {
                setMenuOpen(false);
                onOpenConversation(item.id);
              }}
              role="menuitem"
              type="button"
            >
              <ConversationViewStatusDot status={item.status} />
              <span>{item.title}</span>
            </button>
          ))}
        </AnchoredMenu>
      )}
    </div>
  );
}
