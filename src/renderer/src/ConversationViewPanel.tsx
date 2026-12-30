import { Plus, Send, Square } from "lucide-react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { getConversationDisplayTitle } from "./chat-conversation";
import { useComposerDraft, type ComposerDraftStore } from "./composer-draft-store";
import type { ComposerInputElement } from "./composer-input-dom";
import { resizeComposerTextarea } from "./composer-textarea";
import type { ConversationStore } from "./conversation-store";
import {
  conversationViewStatus,
  type ConversationViewItem,
  type ConversationViewStatuses,
} from "./conversation-view-items";
import {
  conversationViewBoundIds,
  conversationViewSplitObstacle,
  measureConversationViewLayout,
  minimumConversationViewCell,
  minimumConversationViewSize,
  type ConversationViewRect,
  type ConversationViewSize,
} from "./conversation-view-layout";
import { useConversationViewPanel, type ConversationViewPanelStore } from "./conversation-view-panel-store";
import { ConversationDetachedNotice } from "./ConversationDetachedWindows";
import { ConversationViewCellHeader, conversationViewTitleId } from "./ConversationViewCellHeader";
import { ConversationViewDividers } from "./ConversationViewDividers";
import { ConversationViewWorkbarPlaceholder } from "./ConversationViewTabs";
import { ConversationViewPicker, type ConversationViewProject } from "./ConversationViewPicker";
import { useStableHandlers } from "./stable-derived-value";
import "./conversation-view-panel.css";

const wholePanel: ConversationViewRect = { x: 0, y: 0, width: 1, height: 1 };
/** Below these widths a cell drops its avatars, then its two window buttons. */
const narrowCellWidth = 480;
const tightCellWidth = 360;
const arrowKeys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"] as const;
const firstLine = (draft: string): string => draft.trimStart().split("\n", 1)[0] ?? "";
const percent = (value: number): string => `${value * 100}%`;
/** The outermost open popover: closing it closes what opened from it. */
const openPopover = (): HTMLElement | null => document.querySelector<HTMLElement>("[popover]:popover-open");

/**
 * Looks like the compact composer and stands exactly where it will be once the
 * cell is active, so nothing moves then; one composer serves the whole panel.
 */
function ComposerPreview({ drafts, conversationId, running, onActivate, onOptions, onStop }: {
  drafts: ComposerDraftStore;
  conversationId: string;
  running: boolean;
  onActivate: () => void;
  onOptions: () => void;
  onStop: () => void;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const draft = useComposerDraft(drafts, conversationId, firstLine);
  return (
    <div className="conversation-view-preview">
      <div className="composer composer--compact">
        <button
          aria-haspopup="dialog"
          aria-label={t("composer.more")}
          className="composer__more"
          onClick={onOptions}
          title={t("composer.more")}
          type="button"
        >
          <Plus aria-hidden="true" size={18} />
        </button>
        <button className="conversation-view-preview__input" data-draft={Boolean(draft)} onClick={onActivate} type="button">
          {draft || t("conversationViewPanel.inputPlaceholder")}
        </button>
        <div className="composer__submit-actions">
          {running && (
            <button
              aria-label={t("composer.stop")}
              className="send-button send-button--stop"
              onClick={onStop}
              title={t("composer.stop")}
              type="button"
            >
              <Square aria-hidden="true" fill="currentColor" size={15} />
            </button>
          )}
          {/* Sending needs the real composer; until then this only keeps its place. */}
          <button aria-hidden="true" className="send-button" disabled tabIndex={-1} type="button">
            <Send size={17} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Asks where a conversation goes when every cell is taken. */
function PendingChoice({ store, title, size, onSettled }: {
  store: ConversationViewPanelStore;
  title: string;
  size?: ConversationViewSize;
  onSettled: () => void;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const firstRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { firstRef.current?.focus(); }, []);
  const settle = (action: () => void) => () => {
    action();
    onSettled();
  };
  return (
    <div
      aria-label={t("conversationViewPanel.full")}
      className="conversation-view-pending"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        settle(store.cancelPending)();
      }}
      role="dialog"
    >
      <strong>{t("conversationViewPanel.full")}</strong>
      <p>{t("conversationViewPanel.fullHint", { title })}</p>
      <div>
        <button className="primary-button" onClick={settle(store.replaceWithPending)} ref={firstRef} type="button">
          {t("conversationViewPanel.replace")}
        </button>
        {(["horizontal", "vertical"] as const).map(direction => {
          const obstacle = size && conversationViewSplitObstacle(size, direction);
          return (
            <button
              className="secondary-button"
              disabled={Boolean(obstacle)}
              key={direction}
              onClick={settle(() => store.splitForPending(direction))}
              title={obstacle && t(`conversationViewPanel.cellObstacle.${obstacle}`)}
              type="button"
            >
              {t(`conversationViewPanel.split.${direction}`)}
            </button>
          );
        })}
        <button className="secondary-button" onClick={settle(store.cancelPending)} type="button">
          {t("conversationViewPanel.cancel")}
        </button>
      </div>
    </div>
  );
}

export type ConversationViewPanelProps = {
  store: ConversationViewPanelStore;
  conversationStore: ConversationStore;
  drafts: ComposerDraftStore;
  statuses: ConversationViewStatuses;
  /** Conversations with a run to stop; waiting messages alone are none. */
  busyIds: Pick<ReadonlySet<string>, "has">;
  projects: readonly ConversationViewProject[];
  activeId: string;
  activeProjectId: string;
  /** False while another page covers the panel. */
  shown: boolean;
  listItems: () => ConversationViewItem[];
  renderConversation: (conversationId: string) => ReactNode;
  onActivate: (conversationId: string, focusComposer?: boolean) => void;
  onNewConversation: (projectId: string) => void;
  onStop: (conversationId: string) => void;
};

/**
 * Shows several live conversations at once. The cells are one flat list of
 * rectangles, so a layout change never remounts a conversation. The window's
 * single composer is laid over the active cell through the CSS variables set
 * below; the other cells show a preview of theirs.
 */
export function ConversationViewPanel({
  store, conversationStore, drafts, statuses, busyIds, projects, activeId, activeProjectId, shown,
  listItems, renderConversation, onActivate, onNewConversation, onStop,
}: ConversationViewPanelProps): React.JSX.Element {
  const { t } = useTranslation("app");
  const canvasRef = useRef<HTMLDivElement>(null);
  const {
    layout, size, focusedLeafId, maximizedLeafId, pickerLeafId, pendingConversationId, detachedIds, workbars,
  } = useConversationViewPanel(store, state => state);
  const { cells } = measureConversationViewLayout(layout);
  const pending = pendingConversationId ? conversationStore.getConversation(pendingConversationId) : undefined;
  const minimum = maximizedLeafId ? minimumConversationViewCell : minimumConversationViewSize(layout);
  // Below its minimum the panel scrolls; cells are never squeezed or cut off.
  const width = size && Math.max(size.width, minimum.width);
  const height = size && Math.max(size.height, minimum.height);
  const panel = width && height ? { width, height } : undefined;
  const rectOf = (leafId: string, rect: ConversationViewRect): ConversationViewRect =>
    leafId === maximizedLeafId ? wholePanel : rect;
  const sizeOf = (rect: ConversationViewRect): ConversationViewSize | undefined =>
    panel && { width: rect.width * panel.width, height: rect.height * panel.height };

  const activeCell = cells.find(({ leaf }) => leaf.conversationId === activeId);
  const composerRect = activeCell && !detachedIds.includes(activeId) &&
    (!maximizedLeafId || maximizedLeafId === activeCell.leaf.id)
    ? rectOf(activeCell.leaf.id, activeCell.rect) : undefined;
  const composerLeft = composerRect && panel ? composerRect.x * panel.width : 0;
  const composerTop = composerRect && panel ? composerRect.y * panel.height : 0;
  const composerWidth = composerRect && panel ? composerRect.width * panel.width : 0;
  const composerHeight = composerRect && panel ? composerRect.height * panel.height : 0;
  const scrolls = Boolean(size && (size.width < minimum.width || size.height < minimum.height));

  useLayoutEffect(() => {
    const viewport = canvasRef.current?.parentElement;
    if (!viewport) return undefined;
    const measure = (): void => {
      // A page hidden behind another one measures zero; keep the last real size.
      if (viewport.clientWidth && viewport.clientHeight) {
        store.setSize({ width: viewport.clientWidth, height: viewport.clientHeight });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    const composer = viewport.querySelector<HTMLElement>(":scope > .composer-wrap");
    const composerObserver = new ResizeObserver(() => {
      if (composer?.offsetHeight) viewport.style.setProperty("--conversation-view-composer", `${composer.offsetHeight}px`);
    });
    if (composer) composerObserver.observe(composer);
    return () => {
      observer.disconnect();
      composerObserver.disconnect();
      viewport.style.removeProperty("--conversation-view-composer");
    };
  }, [store]);

  // The stylesheet sizes the input here. Once the panel is gone, measure it again for the full-width composer.
  useEffect(() => {
    const viewport = canvasRef.current?.parentElement;
    return () => {
      const input = viewport?.querySelector<ComposerInputElement>(".composer__input :is(textarea, .composer-inline-input)");
      if (!input) return;
      input.style.height = "";
      resizeComposerTextarea(input);
    };
  }, []);

  useLayoutEffect(() => {
    const viewport = canvasRef.current?.parentElement;
    if (!scrolls || !viewport) return undefined;
    viewport.setAttribute("data-scrolls", "");
    return () => viewport.removeAttribute("data-scrolls");
  }, [scrolls]);

  useLayoutEffect(() => {
    const style = canvasRef.current?.parentElement?.style;
    if (!style) return undefined;
    const values = { left: composerLeft, top: composerTop, width: composerWidth, height: composerHeight };
    for (const [name, value] of Object.entries(values)) style.setProperty(`--conversation-view-${name}`, `${value}px`);
    return () => {
      for (const name of Object.keys(values)) style.removeProperty(`--conversation-view-${name}`);
    };
  }, [composerHeight, composerLeft, composerTop, composerWidth]);

  /** Moves the focus to what a cell offers while the composer is elsewhere. */
  const focusCell = (leafId: string): void => {
    const cell = canvasRef.current?.querySelector(`[data-leaf="${leafId}"]`);
    const target = cell?.querySelector<HTMLElement>(
      ".conversation-view-cell__add, .conversation-view-preview__input, .conversation-detached-notice button",
    ) ?? cell?.querySelector<HTMLElement>(".conversation-view-cell__title");
    target?.focus();
  };
  const conversationIn = (leafId: string | undefined): string | undefined =>
    cells.find(({ leaf }) => leaf.id === leafId)?.leaf.conversationId;

  // A cell that is emptied, closed or moved to a window takes the focused button with it.
  // Nothing is activated for the user, because that marks a conversation as seen.
  const opened = useRef(false);
  const keepFocus = useEffectEvent((): void => {
    const lost = !opened.current || !document.activeElement || document.activeElement === document.body;
    opened.current = true;
    if (!lost || !shown || pendingConversationId || pickerLeafId || !focusedLeafId) return;
    if (conversationIn(focusedLeafId) !== activeId || detachedIds.includes(activeId)) focusCell(focusedLeafId);
  });
  useEffect(() => { keepFocus(); }, [layout, detachedIds, pendingConversationId, maximizedLeafId]);

  // Typing in the composer means its cell, even if another one was looked at in between.
  const onComposerFocus = useEffectEvent((): void => {
    if (!pendingConversationId && activeCell) store.focus(activeCell.leaf.id);
  });
  useEffect(() => {
    const composer = canvasRef.current?.parentElement?.querySelector(":scope > .composer-wrap");
    composer?.addEventListener("focusin", onComposerFocus);
    return () => composer?.removeEventListener("focusin", onComposerFocus);
  }, []);

  // "+" in another cell: once the composer has moved there, its menu opens. The
  // composer closes its menu for a new conversation in a layout effect, so before this.
  const optionsFor = useRef<string>(undefined);
  useEffect(() => {
    const wanted = optionsFor.current;
    optionsFor.current = undefined;
    if (wanted !== activeId) return;
    const more = canvasRef.current?.parentElement?.querySelector<HTMLButtonElement>(":scope > .composer-wrap .composer__more");
    more?.focus();
    more?.click();
  }, [activeId]);

  const onKeyDown = useEffectEvent((event: KeyboardEvent): void => {
    // The browser closes an open popover with this Escape.
    if (event.key === "Escape" && openPopover()) return;
    if (event.defaultPrevented || (event.target instanceof Element && event.target.closest('[aria-modal="true"], [role="menu"]'))) return;
    if (event.key === "Escape" && maximizedLeafId) {
      event.preventDefault();
      store.toggleMaximized(maximizedLeafId);
      return;
    }
    const arrow = arrowKeys.find(key => key === event.key);
    if (!arrow || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    openPopover()?.hidePopover();
    const leafId = store.focusAdjacent(arrow);
    // While a conversation waits for a cell, the question moves along and nothing is activated.
    if (!leafId || pendingConversationId) return;
    const conversationId = conversationIn(leafId);
    if (conversationId && !detachedIds.includes(conversationId)) onActivate(conversationId, true);
    else focusCell(leafId);
  });
  useEffect(() => {
    if (!shown) return undefined;
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [shown]);

  const { activate } = useStableHandlers({
    activate: (leafId: string, focusComposer: boolean): void => {
      const conversationId = conversationIn(leafId);
      store.focus(leafId);
      if (!conversationId || pendingConversationId) return;
      if (detachedIds.includes(conversationId)) focusCell(leafId);
      else if (conversationId !== activeId || focusComposer) onActivate(conversationId, focusComposer);
    },
  });

  /** Makes the conversation of the focused cell the active one again after a choice. */
  const activateFocused = (): void => {
    const state = store.getState();
    const focused = measureConversationViewLayout(state.layout).cells
      .find(({ leaf }) => leaf.id === state.focusedLeafId)?.leaf.conversationId;
    if (focused && !state.detachedIds.includes(focused)) onActivate(focused, true);
  };

  return (
    <>
      <div
        className="conversation-view-canvas"
        data-composer={composerRect && panel ? "placed" : "none"}
        ref={canvasRef}
        style={{ minWidth: minimum.width, minHeight: minimum.height }}
      >
        {cells.map(({ leaf, rect: ownRect }) => {
          const { conversationId } = leaf;
          const rect = rectOf(leaf.id, ownRect);
          const covered = Boolean(maximizedLeafId) && maximizedLeafId !== leaf.id;
          const detached = Boolean(conversationId && detachedIds.includes(conversationId));
          const active = conversationId === activeId && !detached;
          const focused = leaf.id === focusedLeafId;
          const workbarOpen = Boolean(conversationId && workbars[conversationId]?.open) && maximizedLeafId !== leaf.id;
          const conversation = conversationId ? conversationStore.getConversation(conversationId) : undefined;
          const cellSize = sizeOf(ownRect);
          const cellWidth = sizeOf(rect)?.width ?? Infinity;
          return (
            <section
              aria-label={conversationId ? undefined : t("conversationViewPanel.emptyCell")}
              aria-labelledby={conversationId && conversationViewTitleId(leaf.id)}
              className="conversation-view-cell"
              data-active={active}
              data-covered={covered}
              data-focused={focused}
              data-leaf={leaf.id}
              data-narrow={cellWidth <= narrowCellWidth}
              data-tight={cellWidth <= tightCellWidth}
              inert={covered}
              key={conversationId ?? leaf.id}
              role="group"
              style={{ left: percent(rect.x), top: percent(rect.y), width: percent(rect.width), height: percent(rect.height) }}
            >
              <ConversationViewCellHeader
                active={active}
                conversationId={conversationId}
                conversationStore={conversationStore}
                detached={detached}
                leafId={leaf.id}
                maximized={maximizedLeafId === leaf.id}
                onActivate={activate}
                projectName={projects.find(project => project.id === conversation?.projectId)?.name}
                status={conversationId ? conversationViewStatus(statuses, conversationId) : undefined}
                store={store}
                tooLow={Boolean(cellSize && conversationViewSplitObstacle(cellSize, "vertical"))}
                tooNarrow={Boolean(cellSize && conversationViewSplitObstacle(cellSize, "horizontal"))}
              />
              {!conversationId ? (
                <button
                  className="conversation-view-cell__add"
                  onClick={() => {
                    store.focus(leaf.id);
                    store.setPicker(leaf.id);
                  }}
                  type="button"
                >
                  <Plus aria-hidden="true" size={28} />
                  <span>{t("conversationViewPanel.addConversation")}</span>
                </button>
              ) : detached ? (
                <ConversationDetachedNotice conversationId={conversationId} store={store} />
              ) : (
                <>
                  <div
                    className="conversation-view-cell__body"
                    inert={workbarOpen}
                    onClickCapture={() => activate(leaf.id, false)}
                    onFocusCapture={(event) => {
                      // A pointer press focuses first; its click activates without disturbing the target.
                      if (!pending && event.target.matches(":focus-visible")) activate(leaf.id, false);
                    }}
                  >
                    {renderConversation(conversationId)}
                  </div>
                  {workbarOpen && !active && (
                    <ConversationViewWorkbarPlaceholder
                      conversationId={conversationId}
                      onActivate={() => activate(leaf.id, false)}
                      store={store}
                    />
                  )}
                  <div className="conversation-view-cell__composer">
                    {!active && (
                      <ComposerPreview
                        conversationId={conversationId}
                        drafts={drafts}
                        onActivate={() => activate(leaf.id, true)}
                        onOptions={() => {
                          if (!pendingConversationId) optionsFor.current = conversationId;
                          activate(leaf.id, false);
                        }}
                        onStop={() => onStop(conversationId)}
                        running={busyIds.has(conversationId)}
                      />
                    )}
                  </div>
                </>
              )}
              {pending && focused && (
                <PendingChoice
                  onSettled={activateFocused}
                  size={cellSize}
                  store={store}
                  title={getConversationDisplayTitle(pending, t("conversation.defaultTitle"))}
                />
              )}
            </section>
          );
        })}
        {panel && !maximizedLeafId && <ConversationViewDividers layout={layout} onChange={store.resize} panel={panel} />}
      </div>
      {pickerLeafId && shown && (
        <ConversationViewPicker
          initialProjectId={activeProjectId}
          items={listItems()}
          onClose={() => store.setPicker(undefined)}
          onCreate={(projectId) => {
            store.setPicker(undefined);
            onNewConversation(projectId);
          }}
          onSelect={(conversationId) => {
            store.setPicker(undefined);
            onActivate(conversationId, true);
          }}
          placedIds={new Set(conversationViewBoundIds(layout))}
          projects={projects}
        />
      )}
    </>
  );
}
