import { Brain, Columns2, Gauge, Maximize2, Minimize2, Minus, MoreHorizontal, PictureInPicture2, Rows2, X } from "lucide-react";
import { memo, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AnchoredMenu } from "./AnchoredMenu";
import { getConversationDisplayTitle, type Conversation } from "./chat-conversation";
import { useConversation, type ConversationStore } from "./conversation-store";
import type { ConversationViewStatus } from "./conversation-view-items";
import type { ConversationViewDirection } from "./conversation-view-layout";
import type { ConversationViewPanelStore } from "./conversation-view-panel-store";
import { ConversationViewStatusDot } from "./ConversationViewStatusDot";
import { ConversationViewTabs } from "./ConversationViewTabs";
import { openConversationWindow } from "./use-conversation-view";

/** The title names its cell and tells the buttons of the cells apart. */
export const conversationViewTitleId = (leafId: string): string => `conversation-view-title-${leafId}`;

function ConversationViewRuntimeMeta({ conversation }: { conversation: Conversation }): React.JSX.Element | null {
  const { t } = useTranslation("app");
  const effort = conversation.reasoningEffort ?? "auto";
  const level = t(`conversationViewPanel.thinkingLevel.${effort}`);
  const tokens = conversation.contextMetrics?.contextTokens;
  if (tokens === undefined && !conversation.contextCompressionState) {
    return <span className="conversation-view-cell__runtime-meta" title={t("conversationViewPanel.thinkingMeta", { level })}>
      <Brain aria-hidden="true" size={12} />
      <span>{level}</span>
    </span>;
  }
  const tokenText = tokens === undefined ? undefined : tokens >= 1_000_000
    ? `${(tokens / 1_000_000).toFixed(1)}M`
    : tokens >= 1_000 ? `${Math.round(tokens / 1_000)}k` : String(tokens);
  const compression = conversation.contextCompressionState ? ` · ${t("conversationViewPanel.compressed")}` : "";
  return <span
    className="conversation-view-cell__runtime-meta"
    title={t("conversationViewPanel.runtimeMeta", {
      level,
      tokens: tokens?.toLocaleString() ?? t("conversationViewPanel.unknown"),
      compression,
    })}
  >
    <Brain aria-hidden="true" size={12} />
    <span>{level}</span>
    {tokenText && <><Gauge aria-hidden="true" size={12} /><span>{tokenText}{compression}</span></>}
  </span>;
}

const splitActions = [
  { direction: "horizontal", Icon: Columns2 },
  { direction: "vertical", Icon: Rows2 },
] as const satisfies readonly { direction: ConversationViewDirection; Icon: typeof Columns2 }[];

/**
 * Title row of one cell. It follows its own conversation, so a new title renders
 * nothing else, and it is memoized, so moving a divider does not render it.
 */
export const ConversationViewCellHeader = memo(function ConversationViewCellHeader({
  store, conversationStore, leafId, conversationId, projectName, status, tooNarrow, tooLow, active, detached, maximized,
  onActivate,
}: {
  store: ConversationViewPanelStore;
  conversationStore: ConversationStore;
  leafId: string;
  conversationId?: string;
  projectName?: string;
  status?: ConversationViewStatus;
  /** The cell cannot be split into columns, or into rows. */
  tooNarrow: boolean;
  tooLow: boolean;
  active: boolean;
  detached: boolean;
  maximized: boolean;
  /** Has to be stable, or the header renders with every move of a divider. */
  onActivate: (leafId: string, focusComposer: boolean) => void;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const menuId = useId();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const conversation = useConversation(conversationStore, conversationId ?? "");
  const defaultTitle = t("conversation.defaultTitle");
  const titleId = conversationId && conversationViewTitleId(leafId);
  const title = conversation ? getConversationDisplayTitle(conversation, defaultTitle) : defaultTitle;
  const maximizeLabel = t(`conversationViewPanel.${maximized ? "restore" : "maximize"}`);
  const choose = (action: () => void) => () => {
    setMenuOpen(false);
    action();
  };
  const toggleMaximized = (): void => {
    store.toggleMaximized(leafId);
    // The composer belongs to the active cell, so the enlarged one has to be it.
    if (!maximized) onActivate(leafId, true);
  };
  return (
    <header className="conversation-view-cell__header">
      {conversationId ? (
        <button
          className="conversation-view-cell__title"
          id={titleId}
          onClick={() => onActivate(leafId, true)}
          onDoubleClick={() => store.toggleMaximized(leafId)}
          title={projectName ? `${title} · ${projectName}` : title}
          type="button"
        >
          <ConversationViewStatusDot status={status} />
          <strong>{title}</strong>
          {projectName && <small>{projectName}</small>}
          {conversation && <ConversationViewRuntimeMeta conversation={conversation} />}
        </button>
      ) : <span className="conversation-view-cell__title" />}
      {/* An enlarged cell has room for the workbar beside it, which keeps its own tab row. */}
      {conversationId && !detached && !maximized && (
        <ConversationViewTabs
          active={active}
          conversationId={conversationId}
          onActivate={() => onActivate(leafId, false)}
          projectId={conversation?.projectId}
          store={store}
        />
      )}
      {conversationId && (
        <>
          <button
            aria-describedby={titleId}
            aria-label={maximizeLabel}
            className="icon-button conversation-view-cell__maximize"
            onClick={toggleMaximized}
            title={maximizeLabel}
            type="button"
          >
            {maximized ? <Minimize2 aria-hidden="true" size={14} /> : <Maximize2 aria-hidden="true" size={14} />}
          </button>
          <button
            aria-describedby={titleId}
            aria-label={t("conversationViewPanel.minimize")}
            className="icon-button conversation-view-cell__minimize"
            onClick={() => store.minimize(leafId)}
            title={t("conversationViewPanel.minimize")}
            type="button"
          >
            <Minus aria-hidden="true" size={14} />
          </button>
        </>
      )}
      <button
        aria-controls={menuOpen ? menuId : undefined}
        aria-describedby={titleId}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        aria-label={t("conversationViewPanel.more")}
        className="icon-button"
        onClick={() => setMenuOpen(open => !open)}
        ref={menuButtonRef}
        title={t("conversationViewPanel.more")}
        type="button"
      >
        <MoreHorizontal aria-hidden="true" size={14} />
      </button>
      {menuOpen && (
        <AnchoredMenu
          anchorRef={menuButtonRef}
          id={menuId}
          label={t("conversationViewPanel.more")}
          onClose={() => setMenuOpen(false)}
          width={240}
        >
          {/* The narrowest cells have no room for these two buttons. */}
          {conversationId && (
            <>
              <button onClick={choose(toggleMaximized)} role="menuitem" type="button">
                {maximized ? <Minimize2 aria-hidden="true" size={15} /> : <Maximize2 aria-hidden="true" size={15} />}
                <span>{maximizeLabel}</span>
              </button>
              <button onClick={choose(() => store.minimize(leafId))} role="menuitem" type="button">
                <Minus aria-hidden="true" size={15} />
                <span>{t("conversationViewPanel.minimize")}</span>
              </button>
            </>
          )}
          {!maximized && splitActions.map(({ direction, Icon }) => {
            const obstacle = direction === "horizontal" ? tooNarrow && "width" : tooLow && "height";
            return (
              <button
                disabled={Boolean(obstacle)}
                key={direction}
                onClick={choose(() => store.split(leafId, direction))}
                role="menuitem"
                type="button"
              >
                <Icon aria-hidden="true" size={15} />
                <span>
                  {t(`conversationViewPanel.split.${direction}`)}
                  {obstacle && ` · ${t(`conversationViewPanel.cellObstacle.${obstacle}`)}`}
                </span>
              </button>
            );
          })}
          {conversationId && (
            <button onClick={choose(() => openConversationWindow(store, conversationId))} role="menuitem" type="button">
              <PictureInPicture2 aria-hidden="true" size={15} />
              <span>{t(detached ? "conversationViewPanel.showWindow" : "conversationViewPanel.openInWindow")}</span>
            </button>
          )}
          <button onClick={choose(() => store.removeCell(leafId))} role="menuitem" type="button">
            <X aria-hidden="true" size={15} />
            <span>{t("conversationViewPanel.removeCell")}</span>
          </button>
        </AnchoredMenu>
      )}
    </header>
  );
});
