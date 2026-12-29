import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  FileText,
  Folder,
  FolderOpen,
  GitFork,
  Grid2X2,
  MessageSquarePlus,
  MoreHorizontal,
  PictureInPicture2,
  Pin,
  PinOff,
  Plus,
  RadioTower,
  RefreshCw,
  Server,
  Trash2,
} from "lucide-react";
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  projectChannelLabels,
  type AssistantProject,
  type AssistantSchedule,
  type AssistantTask,
} from "../../shared/assistant-contracts";
import { ChannelIcon } from "./ChannelIcon";
import { getConversationDisplayTitle, type Conversation } from "./chat-conversation";
import type { ConversationActivity } from "./conversation-activity";
import { useConversationList, type ConversationStore } from "./conversation-store";
import { formatMediumDateTime } from "./locale-formatters";
import type { AppNotificationInput } from "./notifications";
import { OverflowMarquee } from "./OverflowMarquee";
import { ProjectActivityCompactCounts, type ProjectActivityCountsProps } from "./ProjectActivity";
import { getProjectDisplayText } from "./project-display";
import { findTaskSchedule } from "./TaskScheduleActions";
import { formatConversationListTime, type TimeFormatLocale } from "./time-format";
import { useCollapsedProjectIds } from "./use-collapsed-projects";
import { useConversationListOrder } from "./use-conversation-list-order";
import { useConversationListWindow } from "./use-conversation-list-window";
import { useSshHostStatuses } from "./use-ssh-host-statuses";
import { DestructiveConfirmActions } from "./WorkspacePrimitives";

/** Delay before searching message text, so typing does not scan every keystroke. */
const conversationSearchSnapshotDelayMs = 250;
/** All-projects view: each project shows all of today's conversations plus this many earlier ones. */
export const projectTreeEarlierCount = 5;
/** The first "Show more" adds this many earlier conversations; the next one shows the rest. */
export const projectTreeMoreCount = 20;
const emptyConversationTasks: AssistantTask[] = [];
const emptyAssistantSchedules: AssistantSchedule[] = [];
const emptyProjects: readonly AssistantProject[] = [];
const emptyProjectActivity: Readonly<Record<string, ProjectActivityCountsProps>> = {};
type SearchMatches = { query: string; ids: ReadonlySet<string> };
const noSearchMatches: SearchMatches = { query: "", ids: new Set() };

type ProjectTreeGroup = {
  /** Project id, or "" for conversations without a project. */
  id: string;
  project: AssistantProject | undefined;
  conversations: Conversation[];
};

function projectTreeRank(project: AssistantProject | undefined): number {
  if (!project) return 3;
  if (project.kind === "channel") return 2;
  return project.executionSpace.kind === "ssh" ? 1 : 0;
}

export function ConversationBranchBadge({
  sourceTitle,
}: {
  sourceTitle: string;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const label = t("conversation.branch.badge", {
    title: sourceTitle,
  });
  return (
    <span
      aria-label={label}
      className="conversation-branch-badge"
      title={label}
    >
      <GitFork aria-hidden="true" size={13} />
    </span>
  );
}

/**
 * Remote conversations are stored as "<channel> · <sender>". Inside a channel
 * project the channel is already the project name, so show only the sender.
 */
function channelScopedTitle(title: string, conversation: Conversation, inChannelProject: boolean): string {
  if (!inChannelProject || !conversation.remote) return title;
  const prefix = `${projectChannelLabels[conversation.remote.channel]} · `;
  if (!title.startsWith(prefix)) return title;
  return title.slice(prefix.length).trim() || title;
}

export type ConversationListRowHandlers = {
  toggleTasks: (conversationId: string) => void;
  select: (conversationId: string) => void;
  toggleActions: (conversationId: string) => void;
  registerActionTrigger: (conversationId: string, element: HTMLButtonElement | null) => void;
  closeActions: (conversationId: string) => void;
  pin: (conversation: Conversation) => void;
  showInPanel: (conversationId: string) => void;
  openInWindow: (conversationId: string) => void;
  branch: (conversation: Conversation, disabledReason: string | undefined) => void;
  startRename: (conversationId: string) => void;
  copy: (conversation: Conversation) => void;
  saveToNote: (conversation: Conversation) => void;
  exportConversation: (conversation: Conversation) => void;
  cancelDelete: () => void;
  confirmDelete: (conversationId: string) => void;
  requestDelete: (conversationId: string) => void;
  saveTitle: (conversationId: string, title: string, restoreFocus?: boolean) => void;
  cancelRename: (conversationId: string, restoreFocus?: boolean) => void;
  openTask: (task: AssistantTask) => void;
  viewAllTasks: (conversationId: string, firstTaskId: string | undefined) => void;
};

function ConversationTitleInput({ conversation, conversationTitle, handlers }: {
  conversation: Conversation;
  conversationTitle: string;
  handlers: ConversationListRowHandlers;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const finished = useRef(false);
  const finish = (value: string, cancel: boolean, restoreFocus: boolean): void => {
    if (finished.current) return;
    finished.current = true;
    if (cancel || !value.trim()) handlers.cancelRename(conversation.id, restoreFocus);
    else handlers.saveTitle(conversation.id, value, restoreFocus);
  };
  return (
    <input
      aria-label={t("conversation.renameAria", { title: conversationTitle })}
      autoFocus
      className="field-control conversation-rename"
      defaultValue={conversation.title}
      maxLength={80}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={(event) => finish(event.currentTarget.value, false, false)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Enter" || event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finish(event.currentTarget.value, event.key === "Escape", true);
        }
      }}
    />
  );
}

type ConversationListRowProps = {
  conversation: Conversation;
  conversationTitle: string;
  conversationTasks: readonly AssistantTask[];
  tasksExpanded: boolean;
  activity: ConversationActivity | undefined;
  branchSourceTitle: string | undefined;
  branchDisabledReason: string | undefined;
  branching: boolean;
  active: boolean;
  unread: boolean;
  actionsOpen: boolean;
  menuVisible: boolean;
  pinDisabled: boolean;
  noteCaptureEnabled: boolean;
  noteCaptureDisabled: boolean;
  noteCaptureWaiting: boolean;
  renaming: boolean;
  confirmingDelete: boolean;
  deleting: boolean;
  selectedTaskId: string | undefined;
  schedules: readonly AssistantSchedule[];
  locale: TimeFormatLocale;
  /** Current calendar day; re-renders rows so "today" times stay correct. */
  listTimeDay: string;
  actionsRef: React.RefObject<HTMLDivElement | null>;
  handlers: ConversationListRowHandlers;
  /** Windowed lists only: measures the row; stable per conversation. */
  rowRef?: (element: HTMLElement | null) => void;
  /** Windowed lists only: 1-based position, since not every row is in the DOM. */
  position?: number;
  setSize?: number;
  /** Hidden inside a channel project, where the project already names the channel. */
  showSourceBadge?: boolean;
};

// Rows skip re-rendering unless their own props change, so streaming into one
// conversation re-renders only that row instead of the whole list.
const ConversationListRow = memo(function ConversationListRow({
  conversation,
  conversationTitle,
  conversationTasks,
  tasksExpanded,
  activity,
  branchSourceTitle,
  branchDisabledReason,
  branching,
  active,
  unread,
  actionsOpen,
  menuVisible,
  pinDisabled,
  noteCaptureEnabled,
  noteCaptureDisabled,
  noteCaptureWaiting,
  renaming,
  confirmingDelete,
  deleting,
  selectedTaskId,
  schedules,
  locale,
  listTimeDay,
  actionsRef,
  handlers,
  rowRef,
  position,
  setSize,
  showSourceBadge = true,
}: ConversationListRowProps): React.JSX.Element {
  void listTimeDay;
  const { t } = useTranslation("app");
  const { t: tWorkspace } = useTranslation("workspace");
  const branchDisabledReasonId = `conversation-branch-disabled-${conversation.id}`;
  const editing = renaming && !conversation.remote;
  const Item = editing ? "div" : "button";
  return (
    <div
      aria-posinset={position}
      aria-setsize={setSize}
      className="conversation-entry"
      data-conversation-window-row={conversation.id}
      ref={rowRef}
      role="listitem"
    >
      <div className="conversation-row">
        {conversationTasks.length > 0 && (
          <button
            aria-expanded={tasksExpanded}
            aria-label={t("conversation.tasks.toggle", {
              title: conversationTitle,
              count: conversationTasks.length,
            })}
            className="conversation-task-toggle"
            onClick={() => handlers.toggleTasks(conversation.id)}
            type="button"
          >
            {tasksExpanded ? (
              <ChevronDown aria-hidden="true" size={13} />
            ) : (
              <ChevronRight aria-hidden="true" size={13} />
            )}
          </button>
        )}
        <Item
          className={
            active
              ? "conversation-item conversation-item--active"
              : "conversation-item"
          }
          type={editing ? undefined : "button"}
          onClick={editing ? undefined : () => handlers.select(conversation.id)}
        >
          <span className="conversation-item__primary">
            {conversation.pinned && (
              <span className="conversation-pin">
                <Pin size={13} role="img" aria-label={t("conversation.actions.pinned")}><title>{t("conversation.actions.pinned")}</title></Pin>
              </span>
            )}
            {branchSourceTitle && (
              <ConversationBranchBadge
                sourceTitle={branchSourceTitle}
              />
            )}
            {conversation.remote && showSourceBadge && (
              <b className="conversation-source-badge">
                {projectChannelLabels[conversation.remote.channel]}
              </b>
            )}
            {editing ? (
              <ConversationTitleInput conversation={conversation} conversationTitle={conversationTitle} handlers={handlers} />
            ) : <OverflowMarquee
              className="conversation-item__title"
              text={conversationTitle}
            />}
            {unread && (
              <i
                aria-label={t("conversation.unread")}
                className="conversation-unread"
                title={t("conversation.unreadRemote")}
              />
            )}
          </span>
          <small>
            <time
              dateTime={new Date(
                conversation.updatedAt,
              ).toISOString()}
              title={formatMediumDateTime(
                conversation.updatedAt,
                locale,
              )}
            >
              {formatConversationListTime(
                conversation.updatedAt,
                locale,
              )}
            </time>
          </small>
        </Item>
        {activity && (
          <span
            aria-label={activity.status === "running"
              ? t("conversation.active")
              : tWorkspace(`projectActivity.status.${activity.status}`)}
            className={activity.status === "running"
              ? "conversation-activity-indicator"
              : "conversation-activity-indicator conversation-activity-indicator--attention"}
            role="status"
            title={tWorkspace(`projectActivity.status.${activity.status}`)}
          />
        )}
        <button
          aria-controls={`conversation-actions-${conversation.id}`}
          aria-haspopup="menu"
          aria-expanded={actionsOpen}
          aria-label={t("conversation.actions.more", {
            title: conversationTitle,
          })}
          className="conversation-more"
          onClick={() => handlers.toggleActions(conversation.id)}
          ref={(element) => handlers.registerActionTrigger(conversation.id, element)}
          type="button"
        >
          <MoreHorizontal size={14} />
        </button>
      </div>
      {menuVisible && createPortal(
        <div
          ref={actionsRef}
          role="menu"
          onKeyDown={(event) => {
            if (event.defaultPrevented) return;
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              handlers.closeActions(conversation.id);
              return;
            }
            if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled):not([aria-disabled="true"])'));
            const index = items.indexOf(document.activeElement as HTMLButtonElement);
            const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
            items[next]?.focus();
          }}
          aria-label={t("conversation.actions.region", {
            title: conversationTitle,
          })}
          className="conversation-actions"
          id={`conversation-actions-${conversation.id}`}
        >
          <button role="menuitem" type="button" disabled={pinDisabled} onClick={() => handlers.pin(conversation)}>
            {conversation.pinned ? <PinOff size={14} /> : <Pin size={14} />}
            {t(conversation.pinned ? "conversation.actions.unpin" : "conversation.actions.pin")}
          </button>
          {/* A channel is answered in its own client, so the panel does not take it. */}
          {!conversation.remote && <button
            role="menuitem"
            onClick={() => {
              handlers.closeActions(conversation.id);
              handlers.showInPanel(conversation.id);
            }}
            type="button"
          >
            <Grid2X2 aria-hidden="true" size={14} />
            {t("conversationViewPanel.addToPanel")}
          </button>}
          <button
            role="menuitem"
            onClick={() => {
              handlers.closeActions(conversation.id);
              handlers.openInWindow(conversation.id);
            }}
            type="button"
          >
            <PictureInPicture2 aria-hidden="true" size={14} />
            {t("conversationViewPanel.openInWindow")}
          </button>
          {!conversation.remote && (
            <>
              <button
                role="menuitem"
                aria-describedby={
                  branchDisabledReason
                    ? branchDisabledReasonId
                    : undefined
                }
                aria-disabled={
                  branchDisabledReason ? true : undefined
                }
                onClick={() => handlers.branch(conversation, branchDisabledReason)}
                title={branchDisabledReason}
                type="button"
              >
                <GitFork
                  aria-hidden="true"
                  className="conversation-branch-icon"
                  size={14}
                />
                {branching
                  ? t("conversation.branch.creating")
                  : t("conversation.actions.branch")}
              </button>
              {branchDisabledReason && (
                <span
                  className="sr-only"
                  id={branchDisabledReasonId}
                >
                  {branchDisabledReason}
                </span>
              )}
            </>
          )}
          {!conversation.remote && (
            <button
              role="menuitem"
              onClick={() => handlers.startRename(conversation.id)}
              type="button"
            >
              <Edit3 size={14} />
              {t("conversation.actions.rename")}
            </button>
          )}
          <button
            role="menuitem"
            onClick={() => handlers.copy(conversation)}
            type="button"
          >
            <Copy size={14} />
            {t("conversation.actions.copy")}
          </button>
          {noteCaptureEnabled && (
            <button
              role="menuitem"
              disabled={noteCaptureDisabled || noteCaptureWaiting}
              title={noteCaptureWaiting ? t("magicNotes:capture.wait") : undefined}
              onClick={() => handlers.saveToNote(conversation)}
              type="button"
            >
              <FileText aria-hidden="true" size={14} />
              {t("magicNotes:capture.conversation")}
            </button>
          )}
          <button
            role="menuitem"
            onClick={() => handlers.exportConversation(conversation)}
            type="button"
          >
            <Download size={14} />
            {t("conversation.actions.export")}
          </button>
          {!conversation.remote && (
            <DestructiveConfirmActions
              triggerRole="menuitem"
              cancelAriaLabel={t("conversation.delete.cancelAria", {
                title: conversationTitle,
              })}
              confirmAriaLabel={t(
                "conversation.delete.confirmAria",
                {
                  title: conversationTitle,
                },
              )}
              confirmLabel={t("conversation.delete.confirm")}
              confirming={confirmingDelete}
              disabled={deleting}
              icon={<Trash2 aria-hidden="true" size={14} />}
              onCancel={handlers.cancelDelete}
              onConfirm={() => handlers.confirmDelete(conversation.id)}
              onRequestConfirm={() => handlers.requestDelete(conversation.id)}
              triggerAriaLabel={t(
                "conversation.delete.triggerAria",
                {
                  title: conversationTitle,
                },
              )}
              triggerLabel={t("conversation.delete.trigger")}
            />
          )}
        </div>, document.body
      )}
      {tasksExpanded && conversationTasks.length > 0 && (
        <ul
          aria-label={t("conversation.tasks.list", {
            title: conversationTitle,
          })}
          className="conversation-task-children"
        >
          {conversationTasks.slice(0, 3).map((task) => {
            const schedule = findTaskSchedule(task, schedules);
            const statusLabel = tWorkspace(
              `task.status.${task.status}`,
            );
            const metadata = schedule
              ? [
                  tWorkspace(
                    `sidebar.tasks.schedule.recurrence.${schedule.recurrence}`,
                  ),
                  task.status === "completed"
                    ? undefined
                    : statusLabel,
                ]
                  .filter((value) => value !== undefined)
                  .join(" · ")
              : task.status === "completed"
                ? ""
                : statusLabel;
            return (
              <li key={task.id}>
                <button
                  className={
                    selectedTaskId === task.id
                      ? "conversation-task-child conversation-task-child--active"
                      : "conversation-task-child"
                  }
                  onClick={() => handlers.openTask(task)}
                  type="button"
                >
                  <span className="conversation-task-child__title">
                    {task.title}
                  </span>
                  {metadata && (
                    <small className="conversation-task-child__meta">
                      {metadata}
                    </small>
                  )}
                  {task.status === "completed" ? (
                    <span
                      className="task-status-dot task-status-dot--completed conversation-task-child__completed-status"
                      title={statusLabel}
                    >
                      <Check
                        aria-hidden="true"
                        size={7}
                        strokeWidth={3}
                      />
                      <span className="sr-only">{statusLabel}</span>
                    </span>
                  ) : (
                    <span
                      aria-hidden="true"
                      className={`task-status-dot task-status-dot--${task.status}`}
                    />
                  )}
                </button>
              </li>
            );
          })}
          {conversationTasks.length > 3 && (
            <li>
              <button
                className="conversation-task-view-all"
                onClick={() => handlers.viewAllTasks(conversation.id, conversationTasks[0]?.id)}
                type="button"
              >
                {t("conversation.tasks.viewAll", {
                  count: conversationTasks.length,
                })}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
});

export type ConversationSidebarActions = {
  newConversation: () => void;
  /** All-projects view: starts a conversation in the given project. */
  newProjectConversation: (projectId: string) => void;
  clearSearch: () => void;
  retryLoad: () => void;
  notify: (notification: AppNotificationInput) => void;
};

type ConversationSidebarProps = {
  store: ConversationStore;
  activeId: string;
  activeProjectId: string;
  activeProjectKind: AssistantProject["kind"] | undefined;
  /** Lists every project's conversations grouped by project, instead of the active project's. */
  allProjectsView?: boolean;
  /** All-projects view: projects in display order. */
  projects?: readonly AssistantProject[];
  remoteProjectsEnabled?: boolean;
  activityByProjectId?: Readonly<Record<string, ProjectActivityCountsProps>>;
  searchQuery: string;
  conversationStoreReady: boolean;
  loadError: string | undefined;
  locale: TimeFormatLocale;
  sidebarOpen: boolean;
  tasksByConversation: ReadonlyMap<string, readonly AssistantTask[]>;
  expandedTaskConversationIds: ReadonlySet<string>;
  activityByConversationId: ReadonlyMap<string, ConversationActivity>;
  activeConversationIds: ReadonlySet<string>;
  queuedConversationIds: ReadonlySet<string>;
  unreadConversationIds: ReadonlySet<string>;
  conversationActionsId: string;
  confirmingConversationId: string;
  deletingConversationId: string;
  renamingConversationId: string;
  branchingConversationId: string;
  pinningConversationId: string;
  noteCaptureEnabled: boolean;
  noteCaptureDisabled: boolean;
  assistantSchedules: readonly AssistantSchedule[];
  selectedAssistantTaskId: string | undefined;
  actionsRef: React.RefObject<HTMLDivElement | null>;
  handlers: ConversationListRowHandlers;
  actions: ConversationSidebarActions;
};

/**
 * The sidebar's conversation list. It reads the conversation store itself, so
 * conversation updates re-render this list (and only the changed rows), not
 * App; switching conversations re-renders only the previous and next row.
 */
export const ConversationSidebar = memo(function ConversationSidebar({
  store,
  activeId,
  activeProjectId,
  activeProjectKind,
  allProjectsView: allProjectsRequested = false,
  projects = emptyProjects,
  remoteProjectsEnabled = false,
  activityByProjectId = emptyProjectActivity,
  searchQuery,
  conversationStoreReady,
  loadError,
  locale,
  sidebarOpen,
  tasksByConversation,
  expandedTaskConversationIds,
  activityByConversationId,
  activeConversationIds,
  queuedConversationIds,
  unreadConversationIds,
  conversationActionsId,
  confirmingConversationId,
  deletingConversationId,
  renamingConversationId,
  branchingConversationId,
  pinningConversationId,
  noteCaptureEnabled,
  noteCaptureDisabled,
  assistantSchedules,
  selectedAssistantTaskId,
  actionsRef,
  handlers,
  actions,
}: ConversationSidebarProps): React.JSX.Element {
  const { t } = useTranslation("app");
  const { t: tWorkspace } = useTranslation("workspace");
  const conversations = useConversationList(store);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [localSearchMatches, setLocalSearchMatches] = useState<SearchMatches>(noSearchMatches);
  const [persistedSearchMatches, setPersistedSearchMatches] = useState<SearchMatches>(noSearchMatches);

  useEffect(() => {
    if (!searchQuery.trim()) {
      return;
    }
    const timeout = window.setTimeout(
      () => {
        const query = searchQuery.trim().toLocaleLowerCase();
        setLocalSearchMatches({ query, ids: new Set(conversations.filter(conversation =>
          conversation.messages.some(message => message.content.toLocaleLowerCase().includes(query))
        ).map(conversation => conversation.id)) });
      },
      conversationSearchSnapshotDelayMs,
    );
    return () => window.clearTimeout(timeout);
  }, [conversations, searchQuery]);

  useEffect(() => {
    const query = deferredSearchQuery.trim().toLocaleLowerCase();
    if (!query || !conversationStoreReady) return;
    let active = true;
    const timeout = window.setTimeout(() => {
      void window.goodbuddy.conversations.search(query, store.getState().map(item => item.id)).then(ids => {
        if (active) setPersistedSearchMatches({ query, ids: new Set(ids) });
      }).catch(() => {
        if (active) actions.notify({
          tone: "error", message: t("notices.remoteConversationRefreshFailed"),
          dedupeKey: "conversation-search",
        });
      });
    }, conversationSearchSnapshotDelayMs);
    return () => { active = false; window.clearTimeout(timeout); };
    // Local matches settling reruns the search, as before the extraction.
  }, [deferredSearchQuery, conversationStoreReady, localSearchMatches, store, actions, t]);

  const query = deferredSearchQuery.trim().toLocaleLowerCase();
  const visibleProjects = useMemo(() => allProjectsRequested ? projects.filter((project) =>
    project.status === "active" &&
    (project.kind === "channel" || project.executionSpace.kind !== "ssh" || remoteProjectsEnabled),
  ) : emptyProjects, [allProjectsRequested, projects, remoteProjectsEnabled]);
  // With a single project the grouping adds only a heading, so the list looks like that project's own.
  const allProjectsView = allProjectsRequested && visibleProjects.length > 1;
  const projectById = useMemo(
    () => new Map(visibleProjects.map((project) => [project.id, project])),
    [visibleProjects],
  );
  const matchingConversations = useMemo(() => conversations.filter(
    (conversation) => {
      if (allProjectsView) {
        const project = conversation.projectId ? projectById.get(conversation.projectId) : undefined;
        if (conversation.projectId && !project) return false;
        if (project?.kind === "channel" && conversation.remote === undefined) return false;
      } else if (
        (activeProjectId && conversation.projectId !== activeProjectId) ||
        (activeProjectKind === "channel" && conversation.remote === undefined)
      ) {
        return false;
      }
      return !query ||
        (persistedSearchMatches.query === query && persistedSearchMatches.ids.has(conversation.id)) ||
        conversation.title.toLocaleLowerCase().includes(query) ||
        (localSearchMatches.query === query && localSearchMatches.ids.has(conversation.id));
    },
  ), [allProjectsView, projectById, activeProjectId, activeProjectKind, conversations, query, localSearchMatches, persistedSearchMatches]);
  // Opening another project's conversation in the all-projects view changes the
  // active project; that must not reorder or scroll the list.
  const listScope = JSON.stringify(allProjectsView ? ["all", query] : [activeProjectId, activeProjectKind, query]);
  const { conversations: filteredConversations, listProps } = useConversationListOrder(
    matchingConversations,
    listScope,
    Boolean(conversationActionsId),
  );
  // Same ids keep the same array: conversations change on every streamed
  // update, and a new array would rerun the window's layout effect, which
  // reads scrollTop and forces a synchronous layout mid-stream.
  const filteredIdsKey = filteredConversations.map((conversation) => conversation.id).join("\n");
  const filteredIds = useMemo(
    () => (filteredIdsKey ? filteredIdsKey.split("\n") : []),
    [filteredIdsKey],
  );
  const listWindow = useConversationListWindow({
    ids: filteredIds,
    scope: listScope,
    scrollRef: listProps.ref,
    // Rows holding user state stay mounted while scrolled out of the window.
    keepIds: [
      activeId,
      conversationActionsId,
      confirmingConversationId,
      deletingConversationId,
      renamingConversationId,
    ],
    enabled: !loadError && !allProjectsView,
  });

  const defaultTitle = t("conversation.defaultTitle");
  const conversationById = useMemo(
    () => new Map(conversations.map((item) => [item.id, item])),
    [conversations],
  );
  const titleById = (conversationId: string): string | undefined => {
    const source = conversationById.get(conversationId);
    return source ? getConversationDisplayTitle(source, defaultTitle) : undefined;
  };
  const listTimeDay = new Date().toDateString();
  const hostStatuses = useSshHostStatuses(allProjectsView && remoteProjectsEnabled);
  // Archived projects count as existing, so unarchiving one keeps its collapsed state.
  const projectIds = useMemo(() => projects.map((project) => project.id), [projects]);
  const [collapsedProjectIds, toggleCollapsedProject] = useCollapsedProjectIds(projectIds);
  // "Show more" is a quick look; it resets on restart.
  const [projectExpansion, setProjectExpansion] = useState<ReadonlyMap<string, "more" | "all">>(() => new Map());
  const projectGroups = useMemo((): ProjectTreeGroup[] => {
    if (!allProjectsView) return [];
    const byProject = new Map<string, Conversation[]>();
    for (const conversation of filteredConversations) {
      const key = conversation.projectId ?? "";
      const group = byProject.get(key);
      if (group) group.push(conversation);
      else byProject.set(key, [conversation]);
    }
    // Local projects, then remote projects by SSH Host, then channels, as in the project menu.
    const hostOrder = new Map<string, number>();
    for (const project of visibleProjects) {
      if (project.kind !== "channel" && project.executionSpace.kind === "ssh" && !hostOrder.has(project.executionSpace.hostId)) {
        hostOrder.set(project.executionSpace.hostId, hostOrder.size);
      }
    }
    const hostRank = (project: AssistantProject): number =>
      project.kind !== "channel" && project.executionSpace.kind === "ssh" ? hostOrder.get(project.executionSpace.hostId)! : 0;
    const groups: ProjectTreeGroup[] = visibleProjects
      .map((project, index) => ({ project, index }))
      .sort((a, b) =>
        projectTreeRank(a.project) - projectTreeRank(b.project) ||
        hostRank(a.project) - hostRank(b.project) ||
        a.index - b.index)
      .map(({ project }) => ({ id: project.id, project, conversations: byProject.get(project.id) ?? [] }))
      .filter((group) => !query || group.conversations.length > 0);
    const unassigned = byProject.get("");
    if (unassigned?.length) groups.push({ id: "", project: undefined, conversations: unassigned });
    return groups;
  }, [allProjectsView, filteredConversations, query, visibleProjects]);

  const renderRow = (conversation: Conversation, inChannelProject: boolean, windowIndex?: number): React.JSX.Element => {
    const conversationTasks =
      tasksByConversation.get(conversation.id) ?? emptyConversationTasks;
    const tasksExpanded = expandedTaskConversationIds.has(conversation.id);
    const branchUnavailable =
      activeConversationIds.has(conversation.id) ||
      queuedConversationIds.has(conversation.id);
    const branchDisabledReason = !conversationStoreReady
      ? t("conversation.branch.storageUnavailable")
      : branchingConversationId
        ? branchingConversationId === conversation.id
          ? t("conversation.branch.creating")
          : t("conversation.branch.anotherCreating")
        : branchUnavailable
          ? t("conversation.branch.unavailable")
          : undefined;
    return (
      <ConversationListRow
        key={conversation.id}
        actionsOpen={conversationActionsId === conversation.id}
        actionsRef={actionsRef}
        active={conversation.id === activeId}
        activity={activityByConversationId.get(conversation.id)}
        branchDisabledReason={branchDisabledReason}
        branchSourceTitle={conversation.branch
          ? titleById(conversation.branch.sourceConversationId) ?? conversation.branch.sourceTitle
          : undefined}
        branching={branchingConversationId === conversation.id}
        confirmingDelete={confirmingConversationId === conversation.id}
        conversation={conversation}
        conversationTasks={conversationTasks}
        conversationTitle={channelScopedTitle(
          getConversationDisplayTitle(conversation, defaultTitle),
          conversation,
          inChannelProject,
        )}
        deleting={deletingConversationId === conversation.id}
        handlers={handlers}
        listTimeDay={listTimeDay}
        locale={locale}
        menuVisible={sidebarOpen && conversationActionsId === conversation.id}
        pinDisabled={!conversationStoreReady || Boolean(pinningConversationId)}
        noteCaptureEnabled={noteCaptureEnabled}
        noteCaptureDisabled={noteCaptureDisabled}
        noteCaptureWaiting={branchUnavailable ||
          (activityByConversationId.has(conversation.id) && activityByConversationId.get(conversation.id)?.status !== 'completed') ||
          conversation.messages.some(message => message.state === 'streaming')}
        position={windowIndex !== undefined ? windowIndex + 1 : undefined}
        renaming={renamingConversationId === conversation.id}
        rowRef={windowIndex !== undefined ? listWindow.rowRef(conversation.id) : undefined}
        setSize={windowIndex !== undefined ? filteredConversations.length : undefined}
        showSourceBadge={!inChannelProject}
        schedules={tasksExpanded ? assistantSchedules : emptyAssistantSchedules}
        selectedTaskId={tasksExpanded && conversationTasks.some((task) => task.id === selectedAssistantTaskId) ? selectedAssistantTaskId : undefined}
        tasksExpanded={tasksExpanded}
        unread={unreadConversationIds.has(conversation.id)}
      />
    );
  };

  const showMoreInProject = (projectId: string): void => setProjectExpansion((current) =>
    new Map(current).set(projectId, current.has(projectId) ? "all" : "more"));
  const showLessInProject = (projectId: string): void => setProjectExpansion((current) => {
    const next = new Map(current);
    next.delete(projectId);
    return next;
  });

  const renderProjectGroup = (group: ProjectTreeGroup): React.JSX.Element => {
    const { project } = group;
    const name = project
      ? getProjectDisplayText(project, tWorkspace).name
      : tWorkspace("projectActivity.unassigned");
    const inChannelProject = project?.kind === "channel";
    const collapsed = !query && collapsedProjectIds.has(group.id);
    const expansion = query ? "all" : projectExpansion.get(group.id);
    // Rows that are open, busy or being edited stay visible in the preview.
    const pinnedInPreview = (conversation: Conversation): boolean => {
      const status = activityByConversationId.get(conversation.id)?.status;
      return conversation.id === activeId ||
        conversation.id === conversationActionsId ||
        conversation.id === confirmingConversationId ||
        conversation.id === deletingConversationId ||
        conversation.id === renamingConversationId ||
        (status !== undefined && status !== "completed");
    };
    // Today's conversations all show, plus the most recent earlier ones.
    const previewWith = (earlierLimit: number): Conversation[] => {
      let earlierShown = 0;
      return group.conversations.filter((conversation) => {
        if (new Date(conversation.updatedAt).toDateString() === listTimeDay) return true;
        if (earlierShown < earlierLimit) {
          earlierShown += 1;
          return true;
        }
        return pinnedInPreview(conversation);
      });
    };
    const preview = previewWith(projectTreeEarlierCount);
    const shown = expansion === "all" ? group.conversations
      : expansion === "more" ? previewWith(projectTreeEarlierCount + projectTreeMoreCount)
        : preview;
    const hiddenCount = group.conversations.length - shown.length;
    const canShowLess = !query && expansion !== undefined && preview.length < group.conversations.length;
    const hostId = project && project.kind !== "channel" && project.executionSpace.kind === "ssh"
      ? project.executionSpace.hostId : undefined;
    const host = hostId && hostStatuses.loaded ? {
      name: hostStatuses.hosts.find((candidate) => candidate.id === hostId)?.name ??
        tWorkspace("projectSwitcher.selector.unavailableHost"),
      state: hostStatuses.connectionStates[hostId] ?? "disconnected",
    } : undefined;
    const hostLabel = host && tWorkspace("projectTree.host", {
      host: host.name,
      state: tWorkspace(`projectSwitcher.selector.connectionStates.${host.state}`),
    });
    const activity = project ? activityByProjectId[project.id] : undefined;
    const childrenId = `project-tree-${group.id || "unassigned"}`;
    const ProjectIcon = collapsed ? Folder : FolderOpen;
    return (
      <div className="project-tree__group" key={group.id || "unassigned"}>
        <div className="project-tree__header">
          <button
            aria-controls={collapsed ? undefined : childrenId}
            aria-expanded={!collapsed}
            className="project-tree__toggle"
            onClick={() => toggleCollapsedProject(group.id)}
            title={hostLabel ? `${name}\n${hostLabel}` : name}
            type="button"
          >
            {collapsed
              ? <ChevronRight aria-hidden="true" className="project-tree__chevron" size={14} />
              : <ChevronDown aria-hidden="true" className="project-tree__chevron" size={14} />}
            {inChannelProject
              ? project?.channel ? <ChannelIcon channel={project.channel} size={15} /> : <RadioTower aria-hidden="true" size={15} />
              : <ProjectIcon aria-hidden="true" className="project-tree__icon" size={15} />}
            <span className="project-tree__title">
              <span className="project-tree__name">{name}</span>
              {host && (
                // A caption line under the name. "Ready" is the normal case, so it is just a green dot;
                // other states keep their label because colour alone does not tell them apart.
                <span className={`project-tree__host project-tree__host--${host.state}`}>
                  <Server aria-hidden="true" size={11} />
                  <span className="project-tree__host-name">{host.name}</span>
                  <span aria-hidden="true" className="project-tree__host-state">
                    <i className="project-tree__host-dot" />
                    {host.state !== "ready" && tWorkspace(`projectSwitcher.selector.connectionStates.${host.state}`)}
                  </span>
                </span>
              )}
            </span>{" "}
            <span className="project-tree__meta">
              {/* No completed count: a green dot in this heading means the host is connected. */}
              {activity && <ProjectActivityCompactCounts attention={activity.attention} running={activity.running} />}{" "}
              {group.conversations.length > 0 && (
                <span
                  aria-label={tWorkspace("projectTree.conversationCount", { count: group.conversations.length })}
                  className="project-tree__count"
                  role="img"
                >
                  {group.conversations.length}
                </span>
              )}
            </span>
          </button>
          {project && project.kind !== "channel" && (
            <button
              aria-label={tWorkspace("workspaceMenu.newIn", { name })}
              className="project-tree__new"
              onClick={() => actions.newProjectConversation(project.id)}
              title={tWorkspace("workspaceMenu.newIn", { name })}
              type="button"
            >
              <Plus aria-hidden="true" size={14} />
            </button>
          )}
        </div>
        {!collapsed && (
          <div className="project-tree__children" id={childrenId}>
            {shown.length > 0 ? (
              <div aria-label={name} role="list">
                {shown.map((conversation) => renderRow(conversation, inChannelProject))}
              </div>
            ) : (
              <p className="project-tree__empty">{tWorkspace("projectTree.empty")}</p>
            )}
            {(hiddenCount > 0 || canShowLess) && (
              // Once nothing is hidden, "Show less" takes over the pressed button, so keyboard focus is kept.
              <div className="project-tree__actions">
                {hiddenCount > 0 && (
                  <button className="project-tree__more" key="primary" onClick={() => showMoreInProject(group.id)} type="button">
                    {tWorkspace(expansion === "more" ? "projectTree.showAll" : "projectTree.showMore", { count: hiddenCount })}
                  </button>
                )}
                {canShowLess && (
                  <button className="project-tree__more" key={hiddenCount > 0 ? "less" : "primary"} onClick={() => showLessInProject(group.id)} type="button">
                    {tWorkspace("projectTree.showLess")}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderProjectTree = (): React.JSX.Element => {
    const hasChannels = projectGroups.some((group) => group.project?.kind === "channel");
    const hasProjects = projectGroups.some((group) => group.project?.kind !== "channel");
    const showSections = hasChannels && hasProjects;
    let previousSection: "projects" | "channels" | undefined;
    return (
      <div aria-label={tWorkspace("projectTree.label")} className="project-tree" role="group">
        {projectGroups.map((group) => {
          const section = group.project?.kind === "channel" ? "channels" : "projects";
          const heading = showSections && section !== previousSection;
          previousSection = section;
          return heading ? (
            <div className="project-tree__section-group" key={`section:${group.id || "unassigned"}`}>
              <h3 className="project-tree__section">{tWorkspace(`projectTree.${section}`)}</h3>
              {renderProjectGroup(group)}
            </div>
          ) : renderProjectGroup(group);
        })}
      </div>
    );
  };

  const showEmptyState = filteredConversations.length === 0 && (!allProjectsView || projectGroups.length === 0);

  return (
    <section className="sidebar-conversations" aria-label={t("sidebar.recent")}>
      <div
        className={listWindow.windowed ? "conversation-list conversation-list--windowed" : "conversation-list"}
        {...listProps}
        onBlur={listWindow.onBlur}
        onFocus={listWindow.onFocus}
        onScroll={() => {
          listProps.onScroll();
          listWindow.onScroll();
        }}
        role={!loadError && !allProjectsView && filteredConversations.length > 0 ? "list" : undefined}
      >
        {!loadError && allProjectsView && projectGroups.length > 0 && renderProjectTree()}
        {!loadError && !allProjectsView &&
          listWindow.segments.map((segment) => {
            if (segment.kind === "spacer") {
              return (
                <div
                  aria-hidden="true"
                  className="conversation-list__spacer"
                  key={`spacer:${segment.key}`}
                  style={{ height: `${segment.height}px` }}
                />
              );
            }
            return renderRow(
              filteredConversations[segment.index]!,
              activeProjectKind === "channel",
              listWindow.windowed ? segment.index : undefined,
            );
          })}
        {loadError ? (
          <div className="conversation-empty" role="alert">
            <strong>{t("conversation.loadFailed")}</strong>
            <span>{loadError}</span>
            <button
              className="secondary-button"
              onClick={actions.retryLoad}
              type="button"
            >
              <RefreshCw aria-hidden="true" size={13} />
              {t("conversation.retryLoad")}
            </button>
          </div>
        ) : showEmptyState ? (
          deferredSearchQuery.trim() ? (
            <div className="conversation-empty">
              <strong>{t("conversation.noMatches")}</strong>
              <span>{t("conversation.noMatchesDescription")}</span>
              <button
                className="secondary-button"
                onClick={actions.clearSearch}
                type="button"
              >
                {t("conversation.clearSearch")}
              </button>
            </div>
          ) : !allProjectsView && activeProjectKind === "channel" ? (
            <div className="conversation-empty">
              <strong>{t("conversation.noRemote")}</strong>
              <span>{t("chat.remote.waiting")}</span>
            </div>
          ) : (
            <div className="conversation-empty">
              <strong>{t("conversation.empty")}</strong>
              <span>{t("conversation.emptyDescription")}</span>
              <button
                className="secondary-button"
                onClick={actions.newConversation}
                type="button"
              >
                <MessageSquarePlus aria-hidden="true" size={13} />
                {t("sidebar.newConversation")}
              </button>
            </div>
          )
        ) : null}
      </div>
    </section>
  );
});
