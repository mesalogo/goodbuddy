import { ArrowDown, CornerUpLeft, FileText, Sparkles } from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type { AssistantArtifact } from "../../shared/assistant-contracts";
import type {
  AgentQuestionAnswer,
  KnowledgeSearchReference,
} from "../../shared/contracts";
import type { ImageOperation } from "../../shared/image-generation-contracts";
import { ChatMinimap } from "./ChatMinimap";
import { ChatTimeline, type ImageViewerItem, type Message } from "./ChatTimeline";
import { isUnusedConversation, type Conversation } from "./chat-conversation";
import { MessageExpansionProvider } from "./message-expansion";
import {
  buildSegments,
  maxRenderedMessageCount,
  overscanFor,
  rangeAround,
  rangeCovers,
  rowAtOffset,
  rowAtViewportTop,
  rowHeightsFor,
  tailRange,
  type ChatScrollSnapshot,
  type MessageRowHeights,
  type MessageWindowRange,
} from "./chat-message-window";
import type { TimeFormatLocale } from "./time-format";

/**
 * Messages added to the scrollable history per "load earlier" step. Only the
 * rows near the viewport are mounted (PERF-14), so this bounds how far the
 * reader can scroll, not how much DOM exists.
 */
export const messageRenderBatchSize = 80;
const chatBottomProximity = 96;

function reachedPreviousBottom(scrollTop: number, previousBottom: number): boolean {
  return previousBottom > 0 && Math.abs(scrollTop - previousBottom) < 1;
}

/** Rows kept mounted because the user changed their local state. */
const maxInteractedRows = 8;

type ChatQuickAction = {
  title: string;
  description: string;
  prompt: string;
};

type ViewState =
  | { mode: "bottom" }
  | { mode: "range"; start: number; end: number; toEnd: boolean };

const bottomView: ViewState = { mode: "bottom" };

/**
 * A row and its top relative to the reader top, as it was when the scroll
 * container was at `scrollTop`. Until the next commit or resize nothing but
 * scrollTop moves rows, so the row's current position is
 * `top - (container.scrollTop - scrollTop)`: the scroll handler derives the
 * viewport position from this and the cached row heights without reading
 * layout.
 */
type ScrollAnchor = { id: string; top: number; scrollTop: number };

type PaneModel = {
  messages: Message[];
  windowStart: number;
  range: MessageWindowRange;
  view: ViewState;
  keptMessageIds: readonly string[];
};

function sizeAtFor(
  heights: MessageRowHeights,
  messages: readonly Message[],
): (index: number) => number {
  return (index) => heights.size(messages[index]?.id ?? "");
}

function viewAround(
  heights: MessageRowHeights,
  messages: readonly Message[],
  windowStart: number,
  anchorIndex: number,
  anchorOffset: number,
  overscan: number = overscanFor(heights.viewport),
): ViewState {
  const viewportHeight = heights.viewport;
  const range = rangeAround({
    sizeAt: sizeAtFor(heights, messages),
    windowStart,
    count: messages.length,
    viewportHeight,
    overscan,
    anchorIndex,
    anchorOffset,
  });
  return {
    mode: "range",
    start: range.start,
    end: range.end,
    toEnd: range.end >= messages.length,
  };
}

/** Margin past the viewport that must stay mounted before re-windowing. */
const scrollRewindowMargin = 160;

/** Margin mounted on each side when the scroll position re-windows. */
function scrollRenderOverscan(viewportHeight: number): number {
  return Math.max(800, Math.round(viewportHeight * 1.5));
}

function sameView(left: ViewState, right: ViewState): boolean {
  if (left.mode === "bottom" || right.mode === "bottom") return left.mode === right.mode;
  return left.start === right.start && left.end === right.end && left.toEnd === right.toEnd;
}

function sameIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

/** The element at a node or event target. A conversation may live in another window, whose `Element` is a different class. */
function elementAt(target: EventTarget | null | undefined): Element | undefined {
  const node = target as Node | null | undefined;
  return (node?.nodeType === 1 ? node as Element : node?.parentElement) ?? undefined;
}

function contentPaddingTop(container: HTMLElement): number {
  const content = container.querySelector<HTMLElement>(".chat-content");
  if (!content) return 0;
  const padding = Number.parseFloat(getComputedStyle(content).paddingTop);
  return Number.isFinite(padding) ? padding : 0;
}

export const ChatHistoryPane = memo(function ChatHistoryPane({
  onEditMessage,
  onOpenSourceConversation,
  onAddToNote,
  noteMessageNavigation,
  onOpenImageModelSettings,
  onOpenWorkspaceFile,
  onReselectImageSources,
  onEditImage,
  active,
  artifactById,
  conversationHtmlRenderingEnabled,
  chatMinimapEnabled = true,
  conversation,
  locale,
  onCopyMessage,
  onDownloadImage,
  onOpenCitationContext,
  onOpenCitationSource,
  onOpenImage,
  onRespondQuestion,
  onRetry,
  onSetInput,
  onVisibleMessageCountChange,
  quickActions,
  taskStrip,
  visibleMessageCount,
}: {
  onEditMessage?: (conversationId: string, messageId: string) => void;
  onOpenSourceConversation?: (conversationId: string) => void;
  onAddToNote?: (conversationId: string, message: Message, trigger: HTMLElement) => void;
  noteMessageNavigation?: { conversationId: string; messageId: string; requestId: number };
  onOpenImageModelSettings: () => void;
  onOpenWorkspaceFile?: (href: string) => boolean;
  onReselectImageSources: (operation: ImageOperation) => void;
  onEditImage: (artifact: AssistantArtifact) => void;
  active: boolean;
  artifactById: ReadonlyMap<string, AssistantArtifact>;
  conversationHtmlRenderingEnabled: boolean;
  /** Replaces the native scrollbar with the minimap; off restores the scrollbar. */
  chatMinimapEnabled?: boolean;
  conversation: Conversation;
  locale: TimeFormatLocale;
  onCopyMessage: (content: string, kind?: 'tool') => Promise<boolean>;
  onDownloadImage: (item: ImageViewerItem) => void;
  onOpenCitationContext: (reference: KnowledgeSearchReference) => Promise<void>;
  onOpenCitationSource: (reference: KnowledgeSearchReference) => Promise<void>;
  onOpenImage: (item: ImageViewerItem, trigger: HTMLElement) => void;
  onRespondQuestion: (
    conversationId: string,
    messageId: string,
    questionId: string,
    answers?: AgentQuestionAnswer[],
  ) => Promise<void>;
  onRetry: (content: string) => void;
  onSetInput: (value: string) => void;
  onVisibleMessageCountChange: (conversationId: string, count: number) => void;
  quickActions: ChatQuickAction[];
  taskStrip?: ReactNode;
  visibleMessageCount: number;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const headingId = `chat-heading-${conversation.id}`;
  const listId = `chat-message-list-${conversation.id}`;
  const messages = conversation.messages;
  const total = messages.length;
  // Measured row heights and the reading position outlive the pane, so a
  // conversation reopened after keep-alive eviction, or moved into or out of
  // the view panel, lays out with real heights where the reader was.
  const heights = rowHeightsFor(conversation.id);
  const [scrollSnapshot] = useState(() => heights.scroll);
  const [followedNavigation] = useState(() => heights.followedNavigation);
  const scrollRef = useRef<HTMLElement>(null);
  const contextRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const pinnedToBottomRef = useRef(scrollSnapshot?.pinnedToBottom ?? true);
  const lastBottomRef = useRef(0);
  const restorePendingRef = useRef(true);
  const wasActiveRef = useRef(false);
  const followFrameRef = useRef<number | undefined>(undefined);
  const anchorRef = useRef<ScrollAnchor | undefined>(undefined);
  const prependScrollPositionRef = useRef<
    { scrollHeight: number; scrollTop: number; windowStart: number } | undefined
  >(undefined);
  // Set when measured heights re-laid out the spacers; a pinned pane then
  // corrects in the same frame instead of waiting for the follow frame.
  const measuredLayoutRef = useRef(false);
  const finalRevealedMessageIdRef = useRef<string | undefined>(undefined);
  const navigationScrolledRef = useRef<number | undefined>(undefined);
  const messageArticleRefs = useRef(new Map<string, HTMLElement>());
  const rowElementsRef = useRef(new Map<string, HTMLElement>());
  const observerRef = useRef<ResizeObserver | undefined>(undefined);
  const previousMessageCountRef = useRef(total);
  const modelRef = useRef<PaneModel | undefined>(undefined);
  // Pending rAF that processes the scroll events of one frame.
  const scrollFrameRef = useRef<number | undefined>(undefined);
  // Top padding of .chat-content; read once per layout change (resize
  // observer, activation) instead of getComputedStyle per scroll event.
  const paddingTopRef = useRef<number | undefined>(undefined);
  // Layout of the rendered segments at the last positioning pass; commits
  // that leave it unchanged (streaming text below the reader) skip layout reads.
  const layoutKeyRef = useRef<string | undefined>(undefined);
  const [showScrollToBottom, setShowScrollToBottom] = useState(
    scrollSnapshot ? !scrollSnapshot.pinnedToBottom : false,
  );
  const showScrollToBottomRef = useRef(showScrollToBottom);
  // Bumped when new row heights change spacer sizes or the window size.
  const [, setMeasureVersion] = useState(0);
  // Rows kept mounted outside the range: the focused row, the first message
  // after the final "load earlier" step.
  const [keptMessageIds, setKeptMessageIds] = useState<readonly string[]>([]);
  // Keep recent interactions warm (copy feedback, previews, typed answers).
  // Disclosure choices also survive eviction in MessageExpansionProvider.
  const [interactedMessageIds, setInteractedMessageIds] = useState<readonly string[]>([]);
  // Rows holding the start and end of a non-empty text selection.
  const [selectionMessageIds, setSelectionMessageIds] = useState<readonly string[]>([]);
  // Set while the jump-to-bottom button's smooth scroll runs.
  const smoothScrollRef = useRef(false);
  // Ends the glide; `true` pins to the bottom, `false` just stops tracking.
  const endSmoothScrollRef = useRef<((pin: boolean) => void) | undefined>(undefined);
  const messageIndexById = useMemo(
    () => new Map(messages.map((message, index) => [message.id, index])),
    [messages],
  );
  const pendingMessageIndexes = useMemo(() => {
    const indexes: number[] = [];
    messages.forEach((message, index) => {
      if (message.approval || message.pendingQuestions?.length) indexes.push(index);
    });
    return indexes;
  }, [messages]);

  const navigationTarget =
    noteMessageNavigation?.conversationId === conversation.id &&
    noteMessageNavigation.requestId !== followedNavigation
      ? noteMessageNavigation
      : undefined;
  const navigationIndex = navigationTarget
    ? messages.findIndex((message) => message.id === navigationTarget.messageId)
    : -1;
  // The scrollable history: the trailing `visibleMessageCount` messages, plus
  // anything up to a note navigation target.
  let windowStart = Math.max(0, total - visibleMessageCount);
  if (navigationIndex >= 0 && navigationIndex < windowStart) {
    windowStart = navigationIndex;
  }
  const hiddenMessageCount = windowStart;

  const [view, setView] = useState<ViewState>(() => {
    if (navigationIndex >= 0) {
      return viewAround(heights, messages, windowStart, navigationIndex, heights.viewport / 3);
    }
    if (scrollSnapshot && !scrollSnapshot.pinnedToBottom) {
      const anchorIndex = scrollSnapshot.anchorMessageId
        ? messages.findIndex((message) => message.id === scrollSnapshot.anchorMessageId)
        : -1;
      if (anchorIndex >= windowStart) {
        return viewAround(heights, messages, windowStart, anchorIndex, scrollSnapshot.anchorOffset ?? 0);
      }
      const row = rowAtOffset(sizeAtFor(heights, messages), windowStart, total, scrollSnapshot.scrollTop);
      return viewAround(heights, messages, windowStart, row.index, row.top - scrollSnapshot.scrollTop);
    }
    return bottomView;
  });

  // A new note navigation request renders the target before scrolling to it.
  const [handledNavigation, setHandledNavigation] = useState(
    navigationIndex >= 0 ? navigationTarget?.requestId : undefined,
  );
  if (
    navigationTarget &&
    navigationIndex >= 0 &&
    navigationTarget.requestId !== handledNavigation
  ) {
    setHandledNavigation(navigationTarget.requestId);
    setView(viewAround(heights, messages, windowStart, navigationIndex, heights.viewport / 3));
  }

  // A message the user just sent brings the view back to the bottom.
  const [seenMessages, setSeenMessages] = useState(messages);
  if (seenMessages !== messages) {
    setSeenMessages(messages);
    if (
      messages.slice(seenMessages.length).some((message) => message.role === "user") &&
      view.mode !== "bottom"
    ) {
      setView(bottomView);
    }
  }

  const sizeAt = sizeAtFor(heights, messages);
  const viewportHeight = heights.viewport;
  let range: MessageWindowRange;
  if (view.mode === "bottom") {
    range = tailRange({
      sizeAt,
      windowStart,
      count: total,
      viewportHeight,
      overscan: overscanFor(viewportHeight),
    });
  } else {
    const start = Math.min(Math.max(view.start, windowStart), total);
    // A reader scrolled up near the end still sees rows appended below, up
    // to a bound; the next scroll recomputes the range.
    const end = view.toEnd
      ? Math.min(total, start + maxRenderedMessageCount * 2)
      : Math.min(Math.max(view.end, start), total);
    range = end > start
      ? { start, end }
      : tailRange({ sizeAt, windowStart, count: total, viewportHeight, overscan: overscanFor(viewportHeight) });
  }
  const rendered: number[] = [];
  for (let index = range.start; index < range.end; index += 1) rendered.push(index);
  // Rows that hold user state stay mounted wherever the reader scrolls
  // (UX parity with the fully mounted list): focus/navigation, rows the user
  // interacted with (open details, typed answers), the selected text, and
  // pending questions and approvals.
  const keptIndexes = new Set<number>();
  const keepId = (id: string): void => {
    const index = messageIndexById.get(id);
    if (index !== undefined) keptIndexes.add(index);
  };
  keptMessageIds.forEach(keepId);
  interactedMessageIds.forEach(keepId);
  selectionMessageIds.forEach(keepId);
  pendingMessageIndexes.forEach((index) => keptIndexes.add(index));
  for (const index of keptIndexes) {
    if (index >= windowStart && (index < range.start || index >= range.end)) {
      rendered.push(index);
    }
  }
  rendered.sort((left, right) => left - right);
  const segments = buildSegments(heights, messages, windowStart, total, rendered);
  // Everything in the scroll content above or between rows whose size the
  // pane controls; equal keys mean mounted rows only moved through their own
  // resizes, which the resize observer reports.
  const layoutKey = `${hiddenMessageCount > 0 ? 1 : 0}|${isUnusedConversation(conversation) ? 1 : 0}|${segments
    .map((segment) => (segment.kind === "row" ? segment.index : `s${segment.height}`))
    .join(",")}`;

  useLayoutEffect(() => {
    modelRef.current = { messages, windowStart, range, view, keptMessageIds };
  });

  const scrollToBottomNow = useCallback((container: HTMLElement): void => {
    const height = container.scrollHeight;
    lastBottomRef.current = height - container.clientHeight;
    container.scrollTo({ top: height, behavior: "auto" });
  }, []);

  /** Content top padding, cached until the next layout change. */
  const readerPadding = useCallback((container: HTMLElement): number => {
    paddingTopRef.current ??= contentPaddingTop(container);
    return paddingTopRef.current;
  }, []);

  /**
   * Re-anchors on the row at the reader top, given that row `id` currently
   * sits `top` px below the reader top. Pure arithmetic on cached heights.
   * Returns the new anchor's index, or undefined when `id` is not loaded.
   */
  const anchorFrom = useCallback(
    (id: string, top: number, scrollTop: number): number | undefined => {
      const model = modelRef.current;
      if (!model) return undefined;
      const { messages: current, windowStart: start } = model;
      const index = current.findIndex((message) => message.id === id);
      if (index < start) {
        anchorRef.current = undefined;
        return undefined;
      }
      const row = rowAtViewportTop(sizeAtFor(heights, current), start, current.length, index, top);
      const rowId = current[row.index]?.id;
      anchorRef.current = rowId ? { id: rowId, top: row.top, scrollTop } : undefined;
      return rowId ? row.index : undefined;
    },
    [heights],
  );

  /**
   * Captures the anchor from layout: one rect pair (scroller and one mounted
   * row near the viewport), then cached heights to the row at the reader top.
   */
  const captureAnchor = useCallback(
    (preferredId?: string): void => {
      const container = scrollRef.current;
      const model = modelRef.current;
      if (!container || !model) return;
      const rows = rowElementsRef.current;
      let id: string | undefined;
      for (const candidate of [preferredId, anchorRef.current?.id, model.messages[model.range.start]?.id]) {
        if (candidate && rows.has(candidate)) {
          id = candidate;
          break;
        }
      }
      id ??= rows.keys().next().value;
      const element = id ? rows.get(id) : undefined;
      if (!id || !element) return;
      const containerRect = container.getBoundingClientRect();
      if (containerRect.height <= 0) return;
      // Captures are rare (unpin, restore, mount), so refresh the padding
      // here: a style change (frosted glass) may not have reached the resize
      // observer yet.
      paddingTopRef.current = undefined;
      // The walk to the row at the reader top uses cached heights. A capture
      // can run before the resize observer's first report (leaving the bottom
      // right after load); an estimate for a mounted row would then anchor on
      // the wrong row and the next sync would jump by the estimate error.
      let measuredNewRow = false;
      for (const [rowId, row] of rows) {
        if (heights.has(rowId)) continue;
        const height = row.getBoundingClientRect().height;
        if (height > 0 && heights.set(rowId, height) === 'new') measuredNewRow = true;
      }
      if (measuredNewRow) {
        measuredLayoutRef.current = true;
        setMeasureVersion((version) => version + 1);
      }
      const top = element.getBoundingClientRect().top - containerRect.top - readerPadding(container);
      anchorFrom(id, top, container.scrollTop);
    },
    [anchorFrom, heights, readerPadding],
  );

  /**
   * Moves the scroll position so the anchor row stays where the reader saw
   * it (net of their own scrolling since), then re-anchors. Reads one rect
   * pair: the scroller and the anchor row.
   */
  const syncAnchor = useCallback((): void => {
    const container = scrollRef.current;
    const anchor = anchorRef.current;
    const element = anchor ? rowElementsRef.current.get(anchor.id) : undefined;
    if (!container || !anchor || !element) {
      captureAnchor();
      return;
    }
    const containerRect = container.getBoundingClientRect();
    if (containerRect.height <= 0) return;
    const scrollTop = container.scrollTop;
    const expected = anchor.top - (scrollTop - anchor.scrollTop);
    const actual = element.getBoundingClientRect().top - containerRect.top - readerPadding(container);
    if (Math.abs(actual - expected) >= 0.5) container.scrollTop = scrollTop + actual - expected;
    const nextScrollTop = container.scrollTop;
    anchorFrom(anchor.id, actual - (nextScrollTop - scrollTop), nextScrollTop);
  }, [anchorFrom, captureAnchor, readerPadding]);

  useLayoutEffect(() => {
    const context = contextRef.current;
    const scrollContainer = scrollRef.current;
    const content = scrollContainer?.querySelector<HTMLElement>('.chat-content');
    if (!active || !context || !scrollContainer || !content) return;
    const measure = (): void => {
      // The fixed context strip also needs space inside the scrolling content.
      // Only write on change: the variable lives on the shared scroll region,
      // so every write restyles all kept-alive panes.
      const parent = context.parentElement;
      const height = `${context.getBoundingClientRect().height}px`;
      if (parent && parent.style.getPropertyValue('--chat-context-height') !== height) {
        parent.style.setProperty('--chat-context-height', height);
      }
    };
    measure();
    if (typeof ResizeObserver !== 'function') return;
    // Hidden panes have no observer, so they never measure rows.
    const observer = new ResizeObserver((entries) => {
      measure();
      // Frosted glass, the context strip or a window resize may have changed
      // the content padding; re-read it lazily on the next anchor pass.
      paddingTopRef.current = undefined;
      let layoutChanged = false;
      for (const entry of entries) {
        const target = entry.target as HTMLElement;
        if (target === scrollContainer) {
          if (heights.setViewport(scrollContainer.clientHeight)) layoutChanged = true;
          continue;
        }
        const id = target.dataset?.messageId;
        if (!id) continue;
        const height = target.getBoundingClientRect().height;
        if (height > 0 && heights.set(id, height) === 'new') layoutChanged = true;
      }
      if (layoutChanged) {
        measuredLayoutRef.current = true;
        setMeasureVersion((version) => version + 1);
      }
      if (restorePendingRef.current || smoothScrollRef.current) return;
      // ResizeObserver can run before the queued scroll event, too (e.g.
      // minimap End during a frame). Don't replace its destination first.
      if (pinnedToBottomRef.current || reachedPreviousBottom(scrollContainer.scrollTop, lastBottomRef.current)) {
        scrollToBottomNow(scrollContainer);
        return;
      }
      // A row above the reader changed height (image, Mermaid, KaTeX).
      lastBottomRef.current = scrollContainer.scrollHeight - scrollContainer.clientHeight;
      syncAnchor();
    });
    observer.observe(context);
    // Border box, so a padding change (frosted glass) is reported too.
    observer.observe(content, { box: 'border-box' });
    observer.observe(scrollContainer);
    for (const row of rowElementsRef.current.values()) observer.observe(row);
    observerRef.current = observer;
    return () => {
      observer.disconnect();
      observerRef.current = undefined;
    };
  }, [active, heights, scrollToBottomNow, syncAnchor]);

  useLayoutEffect(() => {
    if (!active || !navigationTarget) return;
    if (navigationScrolledRef.current === navigationTarget.requestId) return;
    const element = messageArticleRefs.current.get(navigationTarget.messageId);
    if (!element) return;
    // Position the committed target before a queued scroll frame can replace
    // its virtualized row and leave us focusing a detached element.
    navigationScrolledRef.current = navigationTarget.requestId;
    heights.rememberNavigation(navigationTarget.requestId);
    pinnedToBottomRef.current = false;
    element.scrollIntoView?.({ block: 'center' });
    element.tabIndex = -1;
    element.focus({ preventScroll: true });
    // Keep the target mounted while it has focus, and remember the place.
    setKeptMessageIds([navigationTarget.messageId]);
    captureAnchor(navigationTarget.messageId);
  }, [active, captureAnchor, heights, navigationTarget, view, visibleMessageCount]);

  // Keep a bounded set of recently interacted rows mounted. Disclosure state
  // lives outside the rows, while pending questions are independently pinned.
  useEffect(() => {
    const list = listRef.current;
    if (!active || !list) return;
    const rowIdOf = (target: EventTarget | null): string | undefined =>
      elementAt(target)?.closest<HTMLElement>(".message-window-row")?.dataset.messageId;
    const remember = (event: Event): void => {
      if (event.type === "click" && !elementAt(event.target)?.closest("button, summary, a, input, label")) return;
      const id = rowIdOf(event.target);
      if (!id) return;
      setInteractedMessageIds((ids) =>
        ids.at(-1) === id ? ids : [...ids.filter((item) => item !== id), id].slice(-maxInteractedRows),
      );
    };
    // `toggle` does not bubble; capture sees it on the way down.
    list.addEventListener("toggle", remember, true);
    list.addEventListener("input", remember);
    list.addEventListener("click", remember);
    return () => {
      list.removeEventListener("toggle", remember, true);
      list.removeEventListener("input", remember);
      list.removeEventListener("click", remember);
    };
  }, [active]);

  // A text selection keeps the rows at both of its ends mounted, so dragging
  // a selection across many messages does not lose its start.
  useEffect(() => {
    const list = listRef.current;
    if (!active || !list) return;
    const { ownerDocument } = list;
    const update = (): void => {
      const selection = ownerDocument.getSelection();
      let next: string[] = [];
      if (selection && !selection.isCollapsed && selection.rangeCount > 0) {
        for (const node of [selection.anchorNode, selection.focusNode]) {
          const element = elementAt(node);
          const id = element && list.contains(element)
            ? element.closest<HTMLElement>(".message-window-row")?.dataset.messageId
            : undefined;
          if (id && !next.includes(id)) next.push(id);
        }
      }
      if (next.length === 0) next = [];
      setSelectionMessageIds((ids) => (sameIds(ids, next) ? ids : next));
    };
    ownerDocument.addEventListener("selectionchange", update);
    return () => ownerDocument.removeEventListener("selectionchange", update);
  }, [active]);

  // Copying a selection that spans unmounted rows: the browser would only
  // copy mounted text, so fill the gaps from the message content.
  useEffect(() => {
    const list = listRef.current;
    if (!active || !list) return;
    const { ownerDocument } = list;
    const onCopy = (event: ClipboardEvent): void => {
      const selection = ownerDocument.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0 || !event.clipboardData) return;
      const range = selection.getRangeAt(0);
      if (!range.intersectsNode(list)) return;
      const spacers = [...list.querySelectorAll<HTMLElement>(".message-window-spacer")]
        .filter((spacer) => spacer.offsetHeight > 0 && range.intersectsNode(spacer));
      if (spacers.length === 0) return;
      const model = modelRef.current;
      if (!model) return;
      const indexOfBoundary = (node: Node, offset: number, fallback: number): number => {
        const element = elementAt(node.nodeType === 1 ? node.childNodes[offset] ?? node : node);
        const id = element?.closest<HTMLElement>(".message-window-row")?.dataset.messageId;
        const index = id ? model.messages.findIndex((message) => message.id === id) : -1;
        return index >= 0 ? index : fallback;
      };
      const first = indexOfBoundary(range.startContainer, range.startOffset, model.windowStart);
      const last = indexOfBoundary(range.endContainer, range.endOffset, model.messages.length - 1);
      const parts: string[] = [];
      for (let index = Math.max(first, model.windowStart); index <= last; index += 1) {
        const message = model.messages[index];
        if (!message) continue;
        const row = rowElementsRef.current.get(message.id);
        if (row) {
          const part = ownerDocument.createRange();
          part.selectNodeContents(row);
          if (index === first && row.contains(range.startContainer)) part.setStart(range.startContainer, range.startOffset);
          if (index === last && row.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset);
          const text = part.toString().trim();
          if (text) parts.push(text);
        } else if (message.content.trim()) {
          parts.push(message.content.trim());
        }
      }
      if (parts.length === 0) return;
      event.clipboardData.setData("text/plain", parts.join("\n\n"));
      event.preventDefault();
    };
    ownerDocument.addEventListener("copy", onCopy);
    return () => ownerDocument.removeEventListener("copy", onCopy);
  }, [active]);

  const handleArticleRef = useCallback(
    (messageId: string, element: HTMLElement | null): void => {
      if (element) {
        messageArticleRefs.current.set(messageId, element);
      } else {
        messageArticleRefs.current.delete(messageId);
      }
    },
    [],
  );

  const handleRowRef = useCallback(
    (messageId: string, element: HTMLElement | null): void => {
      const rows = rowElementsRef.current;
      const previous = rows.get(messageId);
      if (previous && previous !== element) {
        observerRef.current?.unobserve(previous);
        rows.delete(messageId);
      }
      if (element && previous !== element) {
        rows.set(messageId, element);
        observerRef.current?.observe(element);
      }
    },
    [],
  );

  const saveScrollPosition = useCallback(
    (
      scrollContainer: HTMLElement,
      pinnedToBottom = scrollContainer.scrollHeight - scrollContainer.scrollTop - scrollContainer.clientHeight <= chatBottomProximity,
    ): void => {
      const anchor = anchorRef.current;
      const scrollTop = scrollContainer.scrollTop;
      // A hidden pane has no layout and would report the bottom.
      if (scrollContainer.scrollHeight > 0) heights.rememberScroll({
        pinnedToBottom,
        scrollTop,
        ...(anchor
          ? { anchorMessageId: anchor.id, anchorOffset: anchor.top - (scrollTop - anchor.scrollTop) }
          : {}),
      });
    },
    [heights],
  );

  /**
   * Once per frame: decides whether the mounted rows still cover the
   * viewport. The viewport position comes from scrollTop and the cached row
   * heights relative to the last anchor, so a steady scroll reads no element
   * geometry and commits only when it re-windows.
   */
  const processScroll = useCallback((): void => {
    scrollFrameRef.current = undefined;
    const scrollContainer = scrollRef.current;
    const model = modelRef.current;
    if (!scrollContainer || !model) return;
    const clientHeight = scrollContainer.clientHeight;
    if (heights.setViewport(clientHeight)) {
      setMeasureVersion((version) => version + 1);
    }
    const { messages: current, windowStart: start, range: currentRange, view: currentView } = model;
    let next: ViewState | undefined;
    if (pinnedToBottomRef.current) {
      next = bottomView;
      // Content keeps moving under a pinned reader; capture afresh on unpin.
      anchorRef.current = undefined;
    } else {
      const scrollTop = scrollContainer.scrollTop;
      if (!anchorRef.current && clientHeight > 0) captureAnchor();
      const anchor = anchorRef.current;
      const anchorIndex = anchor && clientHeight > 0
        ? anchorFrom(anchor.id, anchor.top - (scrollTop - anchor.scrollTop), scrollTop)
        : undefined;
      const viewportAnchor = anchorRef.current;
      if (anchorIndex === undefined || !viewportAnchor) {
        // No layout (hidden pane, tests): keep the mounted rows.
        next = currentView.mode === "bottom"
          ? { mode: "range", start: currentRange.start, end: currentRange.end, toEnd: true }
          : undefined;
      } else {
        // The anchor is relative to the reader top; windowing covers the
        // whole scroller viewport.
        const offset = viewportAnchor.top + readerPadding(scrollContainer);
        // Hysteresis: re-window only when the viewport plus a small margin
        // leaves the mounted rows, then mount a wider margin, so a steady
        // scroll remounts rows every few screens instead of every event.
        const needed = viewAround(heights, current, start, anchorIndex, offset, scrollRewindowMargin);
        if (needed.mode === "range" && !rangeCovers(currentRange, needed)) {
          next = viewAround(
            heights, current, start, anchorIndex, offset,
            scrollRenderOverscan(heights.viewport),
          );
        } else if (currentView.mode === "bottom") {
          next = {
            mode: "range",
            start: currentRange.start,
            end: currentRange.end,
            toEnd: currentRange.end >= current.length,
          };
        }
      }
      saveScrollPosition(scrollContainer);
    }
    if (next && !sameView(next, currentView)) setView(next);
    // Keep the focused row mounted while it scrolls out of the range.
    const focusedRow = scrollContainer.ownerDocument.activeElement?.closest<HTMLElement>(".message-window-row");
    const focusedId =
      focusedRow && listRef.current?.contains(focusedRow)
        ? focusedRow.dataset.messageId
        : undefined;
    const nextKept = focusedId ? [focusedId] : [];
    if (!sameIds(nextKept, model.keptMessageIds)) {
      setKeptMessageIds((kept) => (sameIds(kept, nextKept) ? kept : nextKept));
    }
  }, [anchorFrom, captureAnchor, heights, readerPadding, saveScrollPosition]);

  /**
   * The scroll event: only cheap scroller metrics and state that changes
   * rarely (the bottom pin). Windowing runs at most once per frame.
   */
  const updateScrollPosition = useCallback((): void => {
    const scrollContainer = scrollRef.current;
    if (!scrollContainer) return;
    if (smoothScrollRef.current) {
      // Jump-to-bottom glide: re-window around the moving viewport only.
      // Arriving at the bottom ends it (`scrollend` is not always delivered).
      if (scrollContainer.scrollHeight - scrollContainer.scrollTop - scrollContainer.clientHeight < 1) {
        endSmoothScrollRef.current?.(true);
        return;
      }
      saveScrollPosition(scrollContainer);
      anchorRef.current = undefined;
      scrollFrameRef.current ??= requestAnimationFrame(processScroll);
      return;
    }
    const bottom = scrollContainer.scrollHeight - scrollContainer.clientHeight;
    const top = scrollContainer.scrollTop;
    // Scroll events are queued. A streaming burst can move the bottom after
    // the reader reached it but before this event, ahead of ResizeObserver.
    const previousBottom = lastBottomRef.current;
    lastBottomRef.current = bottom;
    const atBottom = bottom - top <= chatBottomProximity || reachedPreviousBottom(top, previousBottom);
    if (atBottom) {
      // Content keeps moving under a pinned reader; an old anchor is stale.
      anchorRef.current = undefined;
    } else if (pinnedToBottomRef.current || !anchorRef.current) {
      // Leaving the bottom: anchor from layout once, so a snapshot taken
      // before the next frame (switching away) records where the reader is.
      anchorRef.current = undefined;
      captureAnchor();
    }
    saveScrollPosition(scrollContainer, atBottom);
    pinnedToBottomRef.current = atBottom;
    if (showScrollToBottomRef.current === atBottom) {
      showScrollToBottomRef.current = !atBottom;
      setShowScrollToBottom(!atBottom);
    }
    scrollFrameRef.current ??= requestAnimationFrame(processScroll);
  }, [captureAnchor, processScroll, saveScrollPosition]);

  // Runs before the positioning effect below, so a sent message pins first.
  useLayoutEffect(() => {
    const previousMessageCount = previousMessageCountRef.current;
    if (
      messages
        .slice(previousMessageCount)
        .some((message) => message.role === "user")
    ) {
      pinnedToBottomRef.current = true;
    }
    previousMessageCountRef.current = messages.length;
  }, [messages]);

  // Positions the scroll container after every commit: restore on
  // activation, keep the reader's row in place while rows mount, unmount or
  // change size, or follow the bottom.
  useLayoutEffect(() => {
    if (!active) {
      wasActiveRef.current = false;
      return;
    }
    const scrollContainer = scrollRef.current;
    if (!scrollContainer) {
      return;
    }
    const activated = !wasActiveRef.current;
    wasActiveRef.current = true;
    // Any scrollTop write would cancel the jump-to-bottom glide.
    if (smoothScrollRef.current) return;
    // Styles may have changed while hidden (frosted glass toggled).
    if (activated) paddingTopRef.current = undefined;
    const measuredLayout = measuredLayoutRef.current;
    measuredLayoutRef.current = false;
    const layoutChanged = layoutKeyRef.current !== layoutKey;
    layoutKeyRef.current = layoutKey;
    if (
      navigationTarget &&
      navigationIndex >= 0 &&
      navigationScrolledRef.current !== navigationTarget.requestId
    ) {
      // The navigation effect scrolls the target into view; do not follow
      // the bottom or restore an older position meanwhile.
      restorePendingRef.current = false;
      pinnedToBottomRef.current = false;
      return;
    }
    const restore = (snapshot: ChatScrollSnapshot): void => {
      pinnedToBottomRef.current = false;
      scrollContainer.scrollTop = snapshot.scrollTop;
      const anchorElement = snapshot.anchorMessageId
        ? rowElementsRef.current.get(snapshot.anchorMessageId)
        : undefined;
      const containerRect = anchorElement ? scrollContainer.getBoundingClientRect() : undefined;
      if (anchorElement && containerRect && containerRect.height > 0) {
        const delta =
          anchorElement.getBoundingClientRect().top -
          containerRect.top -
          readerPadding(scrollContainer) -
          (snapshot.anchorOffset ?? 0);
        if (Math.abs(delta) >= 0.5) scrollContainer.scrollTop += delta;
      }
      anchorRef.current = undefined;
      captureAnchor(snapshot.anchorMessageId);
    };
    if (restorePendingRef.current) {
      restorePendingRef.current = false;
      if (scrollSnapshot && !scrollSnapshot.pinnedToBottom) {
        restore(scrollSnapshot);
        return;
      }
    } else if (activated && !pinnedToBottomRef.current) {
      // Hidden panes may lose scrollTop when the browser detaches or re-lays
      // them out; restore the reader's last position instead of the top.
      const saved = heights.scroll;
      if (saved && !saved.pinnedToBottom) {
        restore(saved);
        return;
      }
    }
    const prepend = prependScrollPositionRef.current;
    if (prepend && prepend.windowStart !== windowStart) {
      // Earlier messages were added above everything the reader sees.
      prependScrollPositionRef.current = undefined;
      scrollContainer.scrollTop =
        prepend.scrollTop + (scrollContainer.scrollHeight - prepend.scrollHeight);
      const finalRevealedMessageId = finalRevealedMessageIdRef.current;
      finalRevealedMessageIdRef.current = undefined;
      if (finalRevealedMessageId) {
        messageArticleRefs.current
          .get(finalRevealedMessageId)
          ?.focus({ preventScroll: true });
      }
      if (!pinnedToBottomRef.current) {
        // The reader's row is still mounted; read where it landed.
        captureAnchor();
        return;
      }
    }
    if (!pinnedToBottomRef.current) {
      // Only commits that moved rows (mount/unmount, spacer sizes) need the
      // one rect pair; size changes of mounted rows arrive through the
      // resize observer, and streaming text below the reader changes nothing.
      if (layoutChanged || measuredLayout || activated || !anchorRef.current) syncAnchor();
      return;
    }
    if (activated || measuredLayout) {
      scrollToBottomNow(scrollContainer);
      return;
    }
    // Streaming updates commit many times per frame. Reading scrollHeight here
    // would force a synchronous layout per commit, so follow the bottom once
    // per frame instead; rAF still runs before the frame is painted.
    if (followFrameRef.current !== undefined) {
      return;
    }
    followFrameRef.current = requestAnimationFrame(() => {
      followFrameRef.current = undefined;
      const container = scrollRef.current;
      if (!container || !pinnedToBottomRef.current || smoothScrollRef.current) {
        return;
      }
      scrollToBottomNow(container);
    });
  });

  useEffect(
    () => () => {
      if (followFrameRef.current !== undefined) {
        cancelAnimationFrame(followFrameRef.current);
        followFrameRef.current = undefined;
      }
      if (scrollFrameRef.current !== undefined) {
        cancelAnimationFrame(scrollFrameRef.current);
        scrollFrameRef.current = undefined;
      }
    },
    [],
  );

  const revealEarlierMessages = useCallback((): void => {
    const scrollContainer = scrollRef.current;
    if (scrollContainer) {
      prependScrollPositionRef.current = {
        scrollHeight: scrollContainer.scrollHeight,
        scrollTop: scrollContainer.scrollTop,
        windowStart,
      };
    }
    if (visibleMessageCount + messageRenderBatchSize >= messages.length) {
      const firstId = messages[0]?.id;
      finalRevealedMessageIdRef.current = firstId;
      // The control disappears; focus moves to the first message, which
      // must be mounted for that.
      if (firstId) setKeptMessageIds([firstId]);
    }
    onVisibleMessageCountChange(
      conversation.id,
      visibleMessageCount + messageRenderBatchSize,
    );
  }, [
    conversation.id,
    windowStart,
    messages,
    onVisibleMessageCountChange,
    visibleMessageCount,
  ]);

  useEffect(() => () => endSmoothScrollRef.current?.(false), []);

  const scrollToBottom = (): void => {
    const scrollContainer = scrollRef.current;
    if (!scrollContainer) {
      return;
    }
    showScrollToBottomRef.current = false;
    setShowScrollToBottom(false);
    const reduceMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) {
      pinnedToBottomRef.current = true;
      setView(bottomView);
      scrollToBottomNow(scrollContainer);
      return;
    }
    // The glide (UX): rows keep re-windowing around the moving viewport, but
    // nothing writes scrollTop until it ends, because any write would cancel
    // the browser's smooth scroll. At the end it pins to the real bottom.
    endSmoothScrollRef.current?.(false);
    smoothScrollRef.current = true;
    pinnedToBottomRef.current = false;
    const finish = (pin: boolean): void => {
      if (!smoothScrollRef.current) return;
      smoothScrollRef.current = false;
      cleanup();
      const container = scrollRef.current;
      if (!container) return;
      if (pin) {
        pinnedToBottomRef.current = true;
        anchorRef.current = undefined;
        setView(bottomView);
        scrollToBottomNow(container);
      }
      // Re-evaluate the pin and the button from where the glide stopped.
      container.dispatchEvent(new Event("scroll"));
    };
    // The browser clamps the glide to the bottom at launch. Output may
    // grow meanwhile; ignore earlier scrollends short of both destinations.
    const height = scrollContainer.scrollHeight;
    const destination = height - scrollContainer.clientHeight;
    const onEnd = (): void => {
      const remaining = scrollContainer.scrollHeight - scrollContainer.scrollTop - scrollContainer.clientHeight;
      if (remaining <= chatBottomProximity || scrollContainer.scrollTop >= destination - 1) finish(true);
    };
    // The reader takes over: keep wherever they stop.
    const onInterrupt = (): void => finish(false);
    const cleanup = (): void => {
      window.clearTimeout(timer);
      scrollContainer.removeEventListener("scrollend", onEnd);
      scrollContainer.removeEventListener("wheel", onInterrupt);
      scrollContainer.removeEventListener("pointerdown", onInterrupt);
      scrollContainer.removeEventListener("keydown", onInterrupt);
      endSmoothScrollRef.current = undefined;
    };
    endSmoothScrollRef.current = (pin) => {
      if (pin) {
        finish(true);
        return;
      }
      smoothScrollRef.current = false;
      cleanup();
    };
    scrollContainer.addEventListener("scrollend", onEnd);
    scrollContainer.addEventListener("wheel", onInterrupt, { passive: true });
    scrollContainer.addEventListener("pointerdown", onInterrupt);
    scrollContainer.addEventListener("keydown", onInterrupt);
    // No `scrollend` (already at the target, or unsupported): end anyway.
    const timer = window.setTimeout(() => finish(true), 1_500);
    scrollContainer.scrollTo({
      top: height,
      behavior: "smooth",
    });
  };

  return (
    <MessageExpansionProvider messages={messages} messageIndexes={messageIndexById}><div
      aria-hidden={active ? undefined : "true"}
      className="chat-history-pane"
      data-active={active ? "true" : "false"}
      data-conversation-id={conversation.id}
      data-minimap={chatMinimapEnabled ? "true" : undefined}
      hidden={!active}
      inert={!active}
    >
      <h1 className="sr-only" id={headingId}>
        {t("chat.heading")}
      </h1>
      <div className="chat-history-context" ref={contextRef}>{taskStrip}</div>
      <section
        aria-labelledby={headingId}
        className="chat"
        id={listId}
        onScroll={updateScrollPosition}
        ref={scrollRef}
      >
        <div className="chat-content" ref={listRef}>
          {conversation.branch && (
            <div className="chat-branch-source">
              {onOpenSourceConversation
                ? <button className="chat-branch-source__link" type="button" onClick={() => onOpenSourceConversation(conversation.branch!.sourceConversationId)}><CornerUpLeft aria-hidden="true" size={14} />{t('messageEdit.openSource', { title: conversation.branch.sourceTitle })}</button>
                : <p>{t('messageEdit.sourceMissing', { title: conversation.branch.sourceTitle })}</p>}
            </div>
          )}
          {isUnusedConversation(conversation) && (
            <div className="welcome">
              <div className="welcome__badge">
                <Sparkles size={18} />
              </div>
              <h2>{t("chat.welcome.title")}</h2>
              <div className="quick-actions">
                {quickActions.map((action) => (
                  <button
                    key={action.title}
                    onClick={() => onSetInput(action.prompt)}
                    type="button"
                  >
                    <span className="quick-actions__icon">
                      <FileText size={17} />
                    </span>
                    <strong>{action.title}</strong>
                    <small>{action.description}</small>
                  </button>
                ))}
              </div>
            </div>
          )}
          <ChatTimeline
            onEditMessage={conversation.remote ? undefined : onEditMessage}
            onOpenWorkspaceFile={onOpenWorkspaceFile}
            onOpenImageModelSettings={onOpenImageModelSettings}
            onReselectImageSources={onReselectImageSources}
            onEditImage={onEditImage}
            artifactById={artifactById}
            conversationId={conversation.id}
            hiddenMessageCount={hiddenMessageCount}
            isUnusedConversation={isUnusedConversation(conversation)}
            locale={locale}
            messages={messages}
            messageStartIndex={0}
            onArticleRef={handleArticleRef}
            onCopyMessage={onCopyMessage}
            onAddToNote={onAddToNote}
            onDownloadImage={onDownloadImage}
            onOpenCitationContext={onOpenCitationContext}
            onOpenCitationSource={onOpenCitationSource}
            onOpenImage={onOpenImage}
            onRespondQuestion={onRespondQuestion}
            onRetry={onRetry}
            onRevealEarlier={revealEarlierMessages}
            onRowRef={handleRowRef}
            renderAssistantHtml={conversationHtmlRenderingEnabled}
            retryContent={
              messages.at(-2)?.role === "user"
                ? messages.at(-2)?.content
                : undefined
            }
            segments={segments}
            totalMessageCount={total}
          />
        </div>
      </section>
      {active && chatMinimapEnabled && (
        <ChatMinimap
          controls={listId}
          locale={locale}
          messages={messages}
          rowHeights={heights}
          scrollContainerRef={scrollRef}
        />
      )}
      {active && showScrollToBottom && (
        <button
          aria-controls={listId}
          aria-label={t("chat.scrollToBottom")}
          className="chat-scroll-to-bottom"
          onClick={scrollToBottom}
          title={t("chat.scrollToBottom")}
          type="button"
        >
          <ArrowDown aria-hidden="true" size={18} />
        </button>
      )}
    </div></MessageExpansionProvider>
  );
});
