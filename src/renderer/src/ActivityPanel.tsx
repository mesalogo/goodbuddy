import { Activity, ChevronRight, RefreshCw, Trash2 } from 'lucide-react'
import { memo, useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { InlineHelp } from './InlineHelp'
import type {
  ActivityHistorySummary,
  AssistantProject,
  TokenUsageSummary
} from '../../shared/assistant-contracts'
import { isUntouchedBuiltInDefaultProject } from '../../shared/assistant-contracts'
import { type ActivityRecord } from './activity-store'
import {
  getTokenUsageTotals,
  groupTokenUsage,
  splitTokenUsage,
  type TokenUsageGroup,
  type TokenUsageGroupRow
} from './token-usage'
import {
  DestructiveConfirmActions,
  EmptyState,
  PageHeader,
  PageTabs,
  ScopeBadge,
  SegmentedControl,
  type WorkspaceScope
} from './WorkspacePrimitives'
import { getProjectDisplayText } from './project-display'

type ActivityFilter = 'all' | 'active' | 'failed'
type ActivityView = 'tasks' | 'timeline' | 'usage' | 'system'
type SystemTokenUsageGroup = Extract<TokenUsageGroup, 'source' | 'model'>
type TokenUsageView = Extract<ActivityView, 'usage' | 'system'>
type ActivityActorKind =
  | 'user'
  | 'assistant'
  | 'subagent'
  | 'tool'
  | 'approval'

const activityRenderBatchSize = 500

export type ActivityPanelProps = {
  projects?: readonly AssistantProject[]
  /**
   * The records to show, newest first. With `paging` they are the loaded
   * pages of `paging.filter`; without, the whole history.
   */
  records: readonly ActivityRecord[]
  /**
   * Paged history (PERF-15): counts, titles and conversation status come
   * from `summary`, computed by Main over the whole history; "load more"
   * and filter changes go through the callbacks.
   */
  paging?: {
    filter: ActivityFilter
    summary?: ActivityHistorySummary
    hasMore: boolean
    onFilterChange: (filter: ActivityFilter) => void
    onLoadMore: () => void
  }
  tokenUsage: TokenUsageSummary
  onClear: () => void
  onOpenConversation: (conversationId: string) => void
  /**
   * Reloads the activity snapshot and token usage. The page does not follow
   * live updates; the header refresh button is hidden when omitted.
   */
  onRefresh?: () => Promise<void>
}

type ConversationActivityGroup = {
  conversationId: string
  title: string
  records: ActivityRecord[]
  latestAt: number
  status: ActivityRecord['status']
}

type ProjectActivityGroup = {
  key: string
  scope: ActivityRecord['scope']
  conversations: ConversationActivityGroup[]
  activityCount: number
}

function isActive(record: ActivityRecord): boolean {
  return record.status === 'pending' || record.status === 'running'
}

function isFailed(record: ActivityRecord): boolean {
  return (
    record.status === 'failed' ||
    record.status === 'denied' ||
    record.status === 'cancelled' ||
    record.status === 'interrupted'
  )
}

function matchesFilter(
  record: ActivityRecord,
  filter: ActivityFilter
): boolean {
  if (filter === 'active') {
    return isActive(record)
  }
  if (filter === 'failed') {
    return isFailed(record)
  }
  return true
}

function formatTime(
  createdAt: number,
  formatter: Intl.DateTimeFormat,
  unknownTime: string
): {
  display: string
  machineReadable?: string
} {
  if (!Number.isFinite(createdAt) || createdAt < 0) {
    return { display: unknownTime }
  }

  const date = new Date(createdAt)
  if (Number.isNaN(date.getTime())) {
    return { display: unknownTime }
  }

  return {
    display: formatter.format(date),
    machineReadable: date.toISOString()
  }
}

function activityWorkspaceScope(
  scope: ActivityRecord['scope'],
  unavailableExplanation: string
): WorkspaceScope {
  if (scope.kind === 'project') {
    return { kind: 'project', projectName: scope.projectName }
  }
  if (scope.kind === 'global') {
    return { kind: 'global' }
  }
  return {
    kind: 'unavailable',
    explanation: unavailableExplanation
  }
}

function activityScopeKey(scope: ActivityRecord['scope']): string {
  if (scope.kind === 'project') {
    return `project:${scope.projectId}`
  }
  return scope.kind
}

function conversationStatus(
  records: readonly ActivityRecord[]
): ActivityRecord['status'] {
  const latestRecord = (
    candidates: readonly ActivityRecord[]
  ): ActivityRecord | undefined =>
    candidates.reduce<ActivityRecord | undefined>(
      (latest, record) =>
        !latest || record.createdAt > latest.createdAt ? record : latest,
      undefined
    )
  const latestRequest = latestRecord(
    records.filter((record) => record.kind === 'request')
  )
  if (latestRequest) {
    const latestResult = latestRecord(
      records.filter(
        (record) =>
          record.kind === 'result' &&
          record.requestId === latestRequest.requestId
      )
    )
    return latestResult?.status ?? latestRequest.status
  }

  return (
    latestRecord(records.filter((record) => record.kind === 'result'))
      ?.status ??
    latestRecord(records)?.status ??
    'completed'
  )
}

function getConversationTitles(
  records: readonly ActivityRecord[]
): Map<string, string> {
  const conversationTitles = new Map<string, string>()
  for (const record of records) {
    if (
      record.kind === 'request' &&
      !conversationTitles.has(record.conversationId)
    ) {
      conversationTitles.set(record.conversationId, record.title)
    }
  }
  return conversationTitles
}

type ConversationFacts = {
  titles: ReadonlyMap<string, string>
  status: (conversationId: string, shown: readonly ActivityRecord[]) => ActivityRecord['status']
}

/** Titles and status from the whole list (unpaged). */
function conversationFactsFromRecords(
  allRecords: readonly ActivityRecord[]
): ConversationFacts {
  const allConversationRecords = new Map<string, ActivityRecord[]>()
  for (const record of allRecords) {
    const conversationRecords =
      allConversationRecords.get(record.conversationId) ?? []
    conversationRecords.push(record)
    allConversationRecords.set(record.conversationId, conversationRecords)
  }
  return {
    titles: getConversationTitles(allRecords),
    status: (conversationId, shown) =>
      conversationStatus(allConversationRecords.get(conversationId) ?? shown)
  }
}

/** Titles and status Main computed over the whole history; loaded records fill gaps. */
function conversationFactsFromSummary(
  summary: ActivityHistorySummary,
  loaded: readonly ActivityRecord[]
): ConversationFacts {
  const fallback = conversationFactsFromRecords(loaded)
  const titles = new Map(fallback.titles)
  for (const [conversationId, facts] of Object.entries(summary.conversations)) {
    if (facts.title !== undefined) titles.set(conversationId, facts.title)
  }
  return {
    titles,
    status: (conversationId, shown) =>
      summary.conversations[conversationId]?.status ?? fallback.status(conversationId, shown)
  }
}

function groupActivityRecordsByProject(
  records: readonly ActivityRecord[],
  facts: ConversationFacts
): ProjectActivityGroup[] {
  const conversationTitles = facts.titles
  const projectGroups = new Map<
    string,
    {
      scope: ActivityRecord['scope']
      conversations: Map<string, ActivityRecord[]>
    }
  >()

  for (const record of records) {
    const projectKey = activityScopeKey(record.scope)
    const projectGroup = projectGroups.get(projectKey) ?? {
      scope: record.scope,
      conversations: new Map<string, ActivityRecord[]>()
    }
    const conversationRecords =
      projectGroup.conversations.get(record.conversationId) ?? []
    conversationRecords.push(record)
    projectGroup.conversations.set(
      record.conversationId,
      conversationRecords
    )
    projectGroups.set(projectKey, projectGroup)
  }

  return [...projectGroups.entries()].map(([key, projectGroup]) => {
    const conversations = [...projectGroup.conversations.entries()].map(
      ([conversationId, items]) => ({
        conversationId,
        title:
          conversationTitles.get(conversationId) ?? items[0]!.title,
        records: items,
        latestAt: Math.max(...items.map((record) => record.createdAt)),
        status: facts.status(conversationId, items)
      })
    )
    return {
      key,
      scope: projectGroup.scope,
      conversations,
      activityCount: conversations.reduce(
        (count, conversation) => count + conversation.records.length,
        0
      )
    }
  })
}

export const ActivityPanel = memo(function ActivityPanel({
  projects = [],
  records,
  tokenUsage,
  onClear,
  onOpenConversation,
  onRefresh,
  paging
}: ActivityPanelProps): React.JSX.Element {
  const { t, i18n } = useTranslation('activity')
  const { t: tWorkspace } = useTranslation('workspace')
  const [activeView, setActiveView] =
    useState<ActivityView>('tasks')
  const [localFilter, setLocalFilter] = useState<ActivityFilter>('all')
  const filter = paging?.filter ?? localFilter
  const onFilterChange = paging?.onFilterChange
  const setFilter = useCallback(
    (next: ActivityFilter): void => {
      if (onFilterChange) onFilterChange(next)
      else setLocalFilter(next)
    },
    [onFilterChange]
  )
  const [tokenGroup, setTokenGroup] =
    useState<Exclude<TokenUsageGroup, 'source'>>('project')
  const [systemTokenGroup, setSystemTokenGroup] =
    useState<SystemTokenUsageGroup>('source')
  const [refreshing, setRefreshing] = useState(false)
  const [expandedTokenRows, setExpandedTokenRows] = useState<Set<string>>(
    () => new Set()
  )
  const [confirmingClear, setConfirmingClear] = useState(false)
  const [selectedTimelineRecordId, setSelectedTimelineRecordId] =
    useState<string>()
  const [visibleRecordCount, setVisibleRecordCount] = useState(
    activityRenderBatchSize
  )
  const dateTimeFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.resolvedLanguage || 'zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      }),
    [i18n.resolvedLanguage]
  )
  const tokenCountFormatter = useMemo(
    () => new Intl.NumberFormat(i18n.resolvedLanguage || 'zh-CN'),
    [i18n.resolvedLanguage]
  )
  const tokenPercentFormatter = useMemo(
    () =>
      new Intl.NumberFormat(i18n.resolvedLanguage || 'zh-CN', {
        style: 'percent',
        maximumFractionDigits: 1
      }),
    [i18n.resolvedLanguage]
  )
  const formatCacheHitRate = (value: number | undefined): string =>
    value === undefined ? '—' : tokenPercentFormatter.format(value)
  const formatCount = (value: number): string =>
    tokenCountFormatter.format(value)
  const statusLabels: Record<ActivityRecord['status'], string> = {
    pending: t('statuses.pending'),
    running: t('statuses.running'),
    completed: t('statuses.completed'),
    failed: t('statuses.failed'),
    denied: t('statuses.denied'),
    cancelled: t('statuses.cancelled'),
    interrupted: t('statuses.interrupted')
  }
  const kindLabels: Record<ActivityRecord['kind'], string> = {
    request: t('kinds.request'),
    tool: t('kinds.tool'),
    approval: t('kinds.approval'),
    subagent: t('kinds.subagent'),
    result: t('kinds.result')
  }
  const views: ReadonlyArray<{
    id: ActivityView
    label: string
  }> = [
    { id: 'tasks', label: t('tabs.tasks') },
    { id: 'timeline', label: t('tabs.timeline') },
    { id: 'usage', label: t('tabs.usage') },
    { id: 'system', label: t('tabs.system') }
  ]
  const systemTokenGroups: ReadonlyArray<{
    value: SystemTokenUsageGroup
    label: string
    columnLabel: string
  }> = [
    {
      value: 'source',
      label: t('systemUsage.groups.source'),
      columnLabel: t('systemUsage.columns.source')
    },
    {
      value: 'model',
      label: t('tokenUsage.groups.model'),
      columnLabel: t('tokenUsage.columns.model')
    }
  ]
  const tokenGroups: ReadonlyArray<{
    value: Exclude<TokenUsageGroup, 'source'>
    label: string
    columnLabel: string
  }> = [
    {
      value: 'project',
      label: t('tokenUsage.groups.project'),
      columnLabel: t('tokenUsage.columns.project')
    },
    {
      value: 'conversation',
      label: t('tokenUsage.groups.conversation'),
      columnLabel: t('tokenUsage.columns.conversation')
    },
    {
      value: 'model',
      label: t('tokenUsage.groups.model'),
      columnLabel: t('tokenUsage.columns.model')
    }
  ]

  const projectDisplayNames = useMemo(
    () =>
      new Map(
        projects.flatMap((project) => {
          const displayName = getProjectDisplayText(
            project,
            tWorkspace
          ).name
          return isUntouchedBuiltInDefaultProject(project) &&
            displayName !== project.name
            ? [[project.id, displayName] as const]
            : []
        })
      ),
    [projects, tWorkspace]
  )
  const displayRecords = useMemo(
    () =>
      records.map((record) => {
        if (record.scope.kind !== 'project') {
          return record
        }
        const projectName = projectDisplayNames.get(
          record.scope.projectId
        )
        return projectName
          ? {
              ...record,
              scope: {
                ...record.scope,
                projectName
              }
            }
          : record
      }),
    [projectDisplayNames, records]
  )
  const displayTokenUsage = useMemo(
    () => ({
      ...tokenUsage,
      records: tokenUsage.records.map((record) => {
        const projectName = record.projectId
          ? projectDisplayNames.get(record.projectId)
          : undefined
        return projectName ? { ...record, projectName } : record
      })
    }),
    [projectDisplayNames, tokenUsage]
  )
  const summary = paging?.summary
  const matchingRecords = useMemo(
    () => displayRecords.filter((record) => matchesFilter(record, filter)),
    [displayRecords, filter]
  )
  const filteredRecords = useMemo(
    () => matchingRecords.slice(0, visibleRecordCount),
    [matchingRecords, visibleRecordCount]
  )
  const conversationFacts = useMemo(
    () =>
      summary
        ? conversationFactsFromSummary(summary, displayRecords)
        : conversationFactsFromRecords(displayRecords),
    [displayRecords, summary]
  )
  const projectGroups = useMemo(
    () => groupActivityRecordsByProject(filteredRecords, conversationFacts),
    [conversationFacts, filteredRecords]
  )
  const timelineBounds = useMemo(() => {
    const timestamps = filteredRecords.map((record) => record.createdAt)
    return {
      start: Math.min(...timestamps),
      end: Math.max(...timestamps)
    }
  }, [filteredRecords])
  const timelineNodePositions = useMemo(() => {
    const chronologicalRecords = [...filteredRecords].sort(
      (left, right) =>
        left.createdAt - right.createdAt || left.id.localeCompare(right.id)
    )
    return new Map(
      chronologicalRecords.map((record, index) => [
        record.id,
        chronologicalRecords.length === 1
          ? 50
          : 5 + (index / (chronologicalRecords.length - 1)) * 90
      ])
    )
  }, [filteredRecords])
  const selectedTimelineRecord = filteredRecords.find(
    (record) => record.id === selectedTimelineRecordId
  )
  const conversationTitles = conversationFacts.titles
  // Before the first summary arrives, the loaded records are the best estimate.
  const totalCount = summary?.counts.all ?? displayRecords.length
  const activeCount =
    summary?.counts.active ?? displayRecords.filter(isActive).length
  const failedCount =
    summary?.counts.failed ?? displayRecords.filter(isFailed).length
  const matchingTotal =
    filter === 'all' ? totalCount : filter === 'active' ? activeCount : failedCount
  // Records of this filter that exist but are not shown yet.
  const remainingCount = paging
    ? Math.max(
        matchingTotal - filteredRecords.length,
        matchingRecords.length - filteredRecords.length,
        paging.hasMore ? 1 : 0
      )
    : matchingRecords.length - filteredRecords.length
  const filters: ReadonlyArray<{
    value: ActivityFilter
    label: string
  }> = [
    {
      value: 'all',
      label: t('filters.all', {
        count: totalCount,
        formattedCount: formatCount(totalCount)
      })
    },
    {
      value: 'active',
      label: t('filters.active', {
        count: activeCount,
        formattedCount: formatCount(activeCount)
      })
    },
    {
      value: 'failed',
      label: t('filters.failed', {
        count: failedCount,
        formattedCount: formatCount(failedCount)
      })
    }
  ]
  const splitUsage = useMemo(
    () => splitTokenUsage(displayTokenUsage),
    [displayTokenUsage]
  )
  const tokenTotals = useMemo(
    () => getTokenUsageTotals(splitUsage.conversation),
    [splitUsage]
  )
  const tokenRows = useMemo(
    () => groupTokenUsage(splitUsage.conversation, tokenGroup),
    [splitUsage, tokenGroup]
  )
  const systemTokenTotals = useMemo(
    () => getTokenUsageTotals(splitUsage.system),
    [splitUsage]
  )
  const systemTokenRows = useMemo(
    () => groupTokenUsage(splitUsage.system, systemTokenGroup),
    [splitUsage, systemTokenGroup]
  )
  const emptyDescription =
    filter === 'active'
      ? t('empty.active')
      : filter === 'failed'
        ? t('empty.failed')
        : t('empty.all')
  const timelineStart = formatTime(
    timelineBounds.start,
    dateTimeFormatter,
    t('records.unknownTime')
  )
  const timelineEnd = formatTime(
    timelineBounds.end,
    dateTimeFormatter,
    t('records.unknownTime')
  )
  const getActivityActor = (
    record: ActivityRecord
  ): {
    kind: ActivityActorKind
    name: string
    abbreviation: string
  } => {
    if (record.kind === 'request') {
      return {
        kind: 'user',
        name: t('timeline.actors.user'),
        abbreviation: t('timeline.nodes.user')
      }
    }
    if (record.kind === 'result') {
      return {
        kind: 'assistant',
        name: t('timeline.actors.assistant'),
        abbreviation: t('timeline.nodes.assistant')
      }
    }
    if (record.kind === 'subagent') {
      return {
        kind: 'subagent',
        name: record.title,
        abbreviation: t('timeline.nodes.subagent')
      }
    }
    if (record.kind === 'tool') {
      return {
        kind: 'tool',
        name: record.title,
        abbreviation: t('timeline.nodes.tool')
      }
    }
    return {
      kind: 'approval',
      name: t('timeline.actors.approval'),
      abbreviation: t('timeline.nodes.approval')
    }
  }
  const timelineLegend: ReadonlyArray<{
    kind: ActivityActorKind
    label: string
  }> = [
    { kind: 'user', label: t('timeline.actors.user') },
    { kind: 'assistant', label: t('timeline.actors.assistant') },
    { kind: 'subagent', label: t('timeline.actors.subagent') },
    { kind: 'tool', label: t('timeline.actors.tool') },
    { kind: 'approval', label: t('timeline.actors.approval') }
  ]
  const systemSourceLabel = (key: string): string => {
    switch (key) {
      case 'source:heartbeat':
        return t('systemUsage.sources.heartbeat')
      case 'source:supervision':
        return t('systemUsage.sources.supervision')
      case 'source:magic-notes':
        return t('systemUsage.sources.magicNotes')
      case 'source:knowledge':
        return t('systemUsage.sources.knowledge')
      case 'source:delegation':
        return t('systemUsage.sources.delegation')
      default:
        return t('systemUsage.sources.unknown')
    }
  }
  const localizeTokenRow = (
    row: TokenUsageGroupRow,
    group: TokenUsageGroup
  ): { label: string } => {
    const modelLabel =
      row.model || t('tokenUsage.fallbacks.unknownModel')
    const runtimeLabel =
      row.runtime === 'model'
        ? t('tokenUsage.runtimes.model')
        : row.runtime === 'opencode'
          ? t('tokenUsage.runtimes.opencode')
          : row.runtime === 'continue'
            ? t('tokenUsage.runtimes.continue')
            : row.runtime === 'deepseek-harness'
              ? t('tokenUsage.runtimes.deepseekHarness')
              : row.runtime === 'pi'
                ? t('tokenUsage.runtimes.pi')
                : row.runtime || t('tokenUsage.fallbacks.unknownRuntime')
    const label =
      group === 'source' && row.children
        ? systemSourceLabel(row.key)
        : group === 'project' &&
            row.key === 'project:unassigned'
          ? t('tokenUsage.fallbacks.unassignedProject')
          : group === 'conversation' &&
              row.key === 'conversation:deleted'
            ? t('tokenUsage.fallbacks.deletedConversation')
            : !row.children
              ? `${runtimeLabel} · ${modelLabel}`
              : row.label
    return { label }
  }
  const refresh = async (): Promise<void> => {
    if (!onRefresh || refreshing) {
      return
    }
    setRefreshing(true)
    try {
      await onRefresh()
    } finally {
      setRefreshing(false)
    }
  }
  const renderRecordCard = (
    record: ActivityRecord,
    showContext: boolean
  ): React.JSX.Element => {
    const time = formatTime(
      record.createdAt,
      dateTimeFormatter,
      t('records.unknownTime')
    )
    const conversationTitle =
      conversationTitles.get(record.conversationId) ?? record.title
    return (
      <article
        className={`activity-item activity-item--${record.status}`}
      >
        <header className="activity-item__header">
          <div className="activity-item__labels">
            <span className="activity-item__kind">
              {kindLabels[record.kind]}
            </span>
            <span
              className={`status-badge activity-item__status activity-item__status--${record.status}`}
            >
              {statusLabels[record.status]}
            </span>
          </div>
          <time dateTime={time.machineReadable}>{time.display}</time>
        </header>
        <h3>{record.title}</h3>
        {record.detail.length > 0 && <p>{record.detail}</p>}
        {showContext && (
          <div className="activity-item__context">
            <span>
              {t('records.conversation', {
                title: conversationTitle
              })}
            </span>
            <ScopeBadge
              scope={activityWorkspaceScope(
                record.scope,
                t('records.unavailableScope')
              )}
            />
          </div>
        )}
        <button
          className="activity-item__conversation"
          onClick={() => onOpenConversation(record.conversationId)}
          type="button"
        >
          {t('records.openConversation')}
        </button>
      </article>
    )
  }
  const recordToolbar = (
    <div className="activity-panel__toolbar">
      <SegmentedControl
        ariaLabel={t('filters.ariaLabel')}
        onChange={setFilter}
        options={filters}
        value={filter}
      />
      <DestructiveConfirmActions
        confirmAriaLabel={t('clear.confirmAriaLabel', {
          count: totalCount,
          formattedCount: formatCount(totalCount)
        })}
        confirmLabel={t('clear.confirmLabel', {
          count: totalCount,
          formattedCount: formatCount(totalCount)
        })}
        confirming={confirmingClear}
        disabled={!confirmingClear && totalCount === 0 && displayRecords.length === 0}
        icon={<Trash2 aria-hidden="true" size={15} />}
        message={t('clear.message', {
          count: totalCount,
          formattedCount: formatCount(totalCount)
        })}
        onCancel={() => setConfirmingClear(false)}
        onConfirm={() => {
          onClear()
          setConfirmingClear(false)
        }}
        onRequestConfirm={() => setConfirmingClear(true)}
        triggerLabel={t('clear.triggerLabel')}
      />
    </div>
  )
  const emptyState = (
    <EmptyState
      action={
        filter === 'all' ? undefined : (
          <button
            className="secondary-button"
            onClick={() => setFilter('all')}
            type="button"
          >
            {t('filters.clear')}
          </button>
        )
      }
      description={emptyDescription}
      icon={<Activity size={24} />}
      level="section"
      title={
        filter === 'all'
          ? t('empty.noRecordsTitle')
          : t('empty.noMatchesTitle')
      }
    />
  )
  const loadMoreRecords =
    remainingCount > 0 ? (
      <button
        className="secondary-button activity-panel__load-more"
        onClick={() => {
          // Show the next loaded batch at once; load another page behind it.
          setVisibleRecordCount(
            (current) => current + activityRenderBatchSize
          )
          if (
            paging?.hasMore &&
            matchingRecords.length <
              visibleRecordCount + 2 * activityRenderBatchSize
          ) {
            paging.onLoadMore()
          }
        }}
        type="button"
      >
        {t('records.loadMore', {
          remaining: formatCount(remainingCount)
        })}
      </button>
    ) : null

  return (
    <section
      aria-labelledby="activity-panel-title"
      className="activity-panel"
    >
      <PageHeader
        actions={
          onRefresh && (
            <button
              aria-busy={refreshing}
              className="secondary-button activity-panel__refresh"
              disabled={refreshing}
              onClick={() => void refresh()}
              title={t('refresh.hint')}
              type="button"
            >
              <RefreshCw aria-hidden="true" size={13} />
              {refreshing ? t('refresh.refreshing') : t('refresh.label')}
            </button>
          )
        }
        help={t('header.description')}
        headingId="activity-panel-title"
        icon={<Activity size={20} />}
        title={t('header.title')}
      />
      <PageTabs
        ariaLabel={t('tabs.ariaLabel')}
        idPrefix="activity-view"
        variant="segmented"
        onChange={(view) => {
          setActiveView(view)
          setConfirmingClear(false)
        }}
        tabs={views}
        value={activeView}
      />

      {activeView === 'tasks' && (
        <div
          aria-labelledby="activity-view-tab-tasks"
          className="activity-panel__tab-panel"
          id="activity-view-panel-tasks"
          role="tabpanel"
          tabIndex={0}
        >
          {recordToolbar}
          {filteredRecords.length === 0 ? (
            emptyState
          ) : (
            <div className="activity-projects">
              {projectGroups.map((project) => (
                <section
                  className="activity-project"
                  key={project.key}
                >
                  <header className="activity-project__header">
                    <ScopeBadge
                      scope={activityWorkspaceScope(
                        project.scope,
                        t('records.unavailableScope')
                      )}
                    />
                    <span>
                      {t('records.projectSummary', {
                        conversationCount: formatCount(
                          project.conversations.length
                        ),
                        activityCount: formatCount(
                          project.activityCount
                        )
                      })}
                    </span>
                  </header>
                  <div className="activity-conversations">
                    {project.conversations.map((conversation) => {
                      const groupTime = formatTime(
                        conversation.latestAt,
                        dateTimeFormatter,
                        t('records.unknownTime')
                      )
                      return (
                        <details
                          className="activity-group"
                          key={conversation.conversationId}
                        >
                          <summary>
                            <span>
                              <strong>
                                {t('records.conversation', {
                                  title: conversation.title
                                })}
                              </strong>
                              <small>
                                {t('records.activityCount', {
                                  count: conversation.records.length,
                                  formattedCount: formatCount(
                                    conversation.records.length
                                  )
                                })}
                              </small>
                            </span>
                            <span
                              className={`status-badge activity-item__status activity-item__status--${conversation.status}`}
                            >
                              {statusLabels[conversation.status]}
                            </span>
                            <time dateTime={groupTime.machineReadable}>
                              {groupTime.display}
                            </time>
                          </summary>
                          <ol className="activity-list">
                            {conversation.records.map((record) => (
                              <li
                                className={`activity-list__item activity-item--${record.status}`}
                                key={record.id}
                              >
                                {renderRecordCard(record, false)}
                              </li>
                            ))}
                          </ol>
                        </details>
                      )
                    })}
                  </div>
                </section>
              ))}
              {loadMoreRecords}
            </div>
          )}
        </div>
      )}

      {activeView === 'timeline' && (
        <div
          aria-labelledby="activity-view-tab-timeline"
          className="activity-panel__tab-panel"
          id="activity-view-panel-timeline"
          role="tabpanel"
          tabIndex={0}
        >
          {recordToolbar}
          {filteredRecords.length === 0 ? (
            emptyState
          ) : (
            <div
              aria-label={t('timeline.ariaLabel')}
              className="activity-tracks"
            >
              <div className="inline-help-label">
                <strong>{t('tabs.timeline')}</strong>
                <InlineHelp label={t('tabs.timeline')}>{t('timeline.description')}</InlineHelp>
              </div>
              <ul
                aria-label={t('timeline.legendAriaLabel')}
                className="activity-tracks__legend"
              >
                {timelineLegend.map((item) => (
                  <li key={item.kind}>
                    <span
                      aria-hidden="true"
                      className={`activity-tracks__legend-swatch activity-tracks__legend-swatch--${item.kind}`}
                    />
                    {item.label}
                  </li>
                ))}
              </ul>
              <div className="activity-tracks__scroll">
                <div
                  className="activity-tracks__canvas"
                  style={{
                    minWidth: `${Math.max(
                      760,
                      filteredRecords.length * 64 + 210
                    )}px`
                  }}
                >
                  <div
                    aria-hidden="true"
                    className="activity-tracks__axis"
                  >
                    <strong>{t('timeline.lanes')}</strong>
                    <span>{timelineStart.display}</span>
                    <span>{timelineEnd.display}</span>
                  </div>
                  {projectGroups.map((project) => (
                    <section
                      className="activity-tracks__project"
                      key={project.key}
                    >
                      <header>
                        <ScopeBadge
                          scope={activityWorkspaceScope(
                            project.scope,
                            t('records.unavailableScope')
                          )}
                        />
                        <span>
                          {t('records.projectSummary', {
                            conversationCount: formatCount(
                              project.conversations.length
                            ),
                            activityCount: formatCount(
                              project.activityCount
                            )
                          })}
                        </span>
                      </header>
                      {project.conversations.map((conversation) => (
                        <div
                          aria-label={t('timeline.laneAriaLabel', {
                            title: conversation.title
                          })}
                          className="activity-track"
                          key={conversation.conversationId}
                          role="group"
                        >
                          <div className="activity-track__label">
                            <strong title={conversation.title}>
                              {conversation.title}
                            </strong>
                            <span>
                              <span
                                className={`status-badge activity-item__status activity-item__status--${conversation.status}`}
                              >
                                {statusLabels[conversation.status]}
                              </span>
                              {t('records.activityCount', {
                                count: conversation.records.length,
                                formattedCount: formatCount(
                                  conversation.records.length
                                )
                              })}
                            </span>
                          </div>
                          <div className="activity-track__rail">
                            {conversation.records.map((record) => {
                              const nodeTime = formatTime(
                                record.createdAt,
                                dateTimeFormatter,
                                t('records.unknownTime')
                              )
                              const selected =
                                selectedTimelineRecord?.id === record.id
                              const actor = getActivityActor(record)
                              return (
                                <button
                                  aria-label={t(
                                    'timeline.nodeAriaLabel',
                                    {
                                      kind: kindLabels[record.kind],
                                      actor: actor.name,
                                      status:
                                        statusLabels[record.status],
                                      title: record.title,
                                      time: nodeTime.display
                                    }
                                  )}
                                  aria-pressed={selected}
                                  className={`activity-track__node activity-track__node--actor-${actor.kind} activity-track__node--${record.status}`}
                                  key={record.id}
                                  onClick={() =>
                                    setSelectedTimelineRecordId(
                                      selected ? undefined : record.id
                                    )
                                  }
                                  style={{
                                    left: `${
                                      timelineNodePositions.get(
                                        record.id
                                      ) ?? 50
                                    }%`
                                  }}
                                  title={`${actor.name} · ${kindLabels[record.kind]} · ${record.title} · ${nodeTime.display}`}
                                  type="button"
                                >
                                  <span>{actor.abbreviation}</span>
                                  <small>{actor.name}</small>
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      ))}
                    </section>
                  ))}
                </div>
              </div>
              {selectedTimelineRecord && (
                <aside
                  aria-label={t('timeline.detailAriaLabel')}
                  className="activity-tracks__detail"
                >
                  <button
                    className="secondary-button"
                    onClick={() =>
                      setSelectedTimelineRecordId(undefined)
                    }
                    type="button"
                  >
                    {t('timeline.closeDetail')}
                  </button>
                  {renderRecordCard(selectedTimelineRecord, true)}
                </aside>
              )}
              {loadMoreRecords}
            </div>
          )}
        </div>
      )}

      {activeView === 'usage' &&
        renderTokenUsagePanel({
          view: 'usage',
          title: t('tokenUsage.title'),
          description: undefined,
          group: tokenGroup,
          groups: tokenGroups,
          onGroupChange: setTokenGroup,
          totals: tokenTotals,
          rows: tokenRows,
          empty: t('tokenUsage.empty')
        })}

      {activeView === 'system' &&
        renderTokenUsagePanel({
          view: 'system',
          title: t('systemUsage.title'),
          description: t('systemUsage.description'),
          group: systemTokenGroup,
          groups: systemTokenGroups,
          onGroupChange: setSystemTokenGroup,
          totals: systemTokenTotals,
          rows: systemTokenRows,
          empty: t('systemUsage.empty')
        })}
    </section>
  )

  function renderTokenUsagePanel<Group extends TokenUsageGroup>({
    view,
    title,
    description,
    group,
    groups,
    onGroupChange,
    totals,
    rows,
    empty
  }: {
    view: TokenUsageView
    title: string
    description: string | undefined
    group: Group
    groups: ReadonlyArray<{ value: Group; label: string; columnLabel: string }>
    onGroupChange: (group: Group) => void
    totals: ReturnType<typeof getTokenUsageTotals>
    rows: TokenUsageGroupRow[]
    empty: string
  }): React.JSX.Element {
    const titleId = view === 'usage' ? 'token-usage-title' : 'system-usage-title'
    const groupLabel =
      groups.find((item) => item.value === group)?.columnLabel ??
      groups[0]!.columnLabel
    const expansionPrefix = `${view}:`
    return (
      <div
        aria-labelledby={`activity-view-tab-${view}`}
        className="activity-panel__tab-panel"
        id={`activity-view-panel-${view}`}
        role="tabpanel"
        tabIndex={0}
      >
        <section aria-labelledby={titleId} className="token-usage">
          <header className="token-usage__header">
            <h2 id={titleId}>{title}</h2>
            <SegmentedControl
              ariaLabel={
                view === 'usage'
                  ? t('tokenUsage.groupAriaLabel')
                  : t('systemUsage.groupAriaLabel')
              }
              onChange={onGroupChange}
              options={groups}
              value={group}
            />
          </header>
          {description && (
            <p className="token-usage__description">{description}</p>
          )}

          <dl
            aria-label={
              view === 'usage'
                ? t('tokenUsage.statsAriaLabel')
                : t('systemUsage.statsAriaLabel')
            }
            className="token-usage__stats"
          >
            <div>
              <dt>{t('tokenUsage.columns.input')}</dt>
              <dd>{tokenCountFormatter.format(totals.inputTokens)}</dd>
            </div>
            <div>
              <dt>{t('tokenUsage.columns.output')}</dt>
              <dd>{tokenCountFormatter.format(totals.outputTokens)}</dd>
            </div>
            <div>
              <dt>{t('tokenUsage.columns.cacheWrite')}</dt>
              <dd>{tokenCountFormatter.format(totals.cacheWriteTokens)}</dd>
            </div>
            <div>
              <dt>{t('tokenUsage.columns.cacheRead')}</dt>
              <dd>{tokenCountFormatter.format(totals.cacheReadTokens)}</dd>
            </div>
            <div>
              <dt>{t('tokenUsage.columns.cacheHitRate')}</dt>
              <dd>{formatCacheHitRate(totals.cacheHitRate)}</dd>
            </div>
            <div>
              <dt>{t('tokenUsage.columns.total')}</dt>
              <dd>{tokenCountFormatter.format(totals.totalTokens)}</dd>
            </div>
          </dl>

          <div className="token-usage__table-scroll">
            <table
              aria-label={t('tokenUsage.detailAriaLabel', {
                group: groupLabel
              })}
            >
              <thead>
                <tr>
                  <th scope="col">{groupLabel}</th>
                  <th scope="col">{t('tokenUsage.columns.input')}</th>
                  <th scope="col">{t('tokenUsage.columns.output')}</th>
                  <th scope="col">{t('tokenUsage.columns.cacheWrite')}</th>
                  <th scope="col">{t('tokenUsage.columns.cacheRead')}</th>
                  <th scope="col">{t('tokenUsage.columns.cacheHitRate')}</th>
                  <th scope="col">{t('tokenUsage.columns.total')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td className="token-usage__empty" colSpan={7}>
                      {empty}
                    </td>
                  </tr>
                ) : (
                  rows
                    .flatMap((parent) => [
                      { row: parent, isChild: false },
                      ...(expandedTokenRows.has(expansionPrefix + parent.key)
                        ? (parent.children ?? []).map((row) => ({
                            row: { ...row, key: `${parent.key}:${row.key}` },
                            isChild: true
                          }))
                        : [])
                    ])
                    .map(({ row, isChild }) => {
                      const localizedRow = localizeTokenRow(row, group)
                      const expansionKey = expansionPrefix + row.key
                      return (
                        <tr
                          key={row.key}
                          className={
                            isChild ? 'token-usage__model-row' : undefined
                          }
                        >
                          <th scope="row">
                            {row.children ? (
                              <button
                                type="button"
                                className="token-usage__expand"
                                aria-expanded={expandedTokenRows.has(
                                  expansionKey
                                )}
                                onClick={() =>
                                  setExpandedTokenRows((current) => {
                                    const next = new Set(current)
                                    if (next.has(expansionKey)) {
                                      next.delete(expansionKey)
                                    } else {
                                      next.add(expansionKey)
                                    }
                                    return next
                                  })
                                }
                              >
                                <ChevronRight aria-hidden="true" size={14} />
                                <span>{localizedRow.label}</span>
                              </button>
                            ) : (
                              <span>{localizedRow.label}</span>
                            )}
                          </th>
                          <td>{tokenCountFormatter.format(row.inputTokens)}</td>
                          <td>{tokenCountFormatter.format(row.outputTokens)}</td>
                          <td>
                            {tokenCountFormatter.format(row.cacheWriteTokens)}
                          </td>
                          <td>
                            {tokenCountFormatter.format(row.cacheReadTokens)}
                          </td>
                          <td>{formatCacheHitRate(row.cacheHitRate)}</td>
                          <td>{tokenCountFormatter.format(row.totalTokens)}</td>
                        </tr>
                      )
                    })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    )
  }
})
