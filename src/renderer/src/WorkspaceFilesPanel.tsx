import {
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  MoreHorizontal,
  RefreshCw,
  FilePlus,
  FolderPlus,
  Copy,
  Edit3,
  ExternalLink,
  FolderInput,
  Info,
  Trash2,
  FileText,
  FolderOpen,
  Upload
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useId,
  useState
} from 'react'
import { useTranslation } from 'react-i18next'
import { createPortal } from 'react-dom'
import { PageTabs, SegmentedControl } from './WorkspacePrimitives'
import { WorkspaceActionDialog } from './WorkspaceActionDialog'
import { WorkspaceGitTools } from './WorkspaceGitTools'
import { useErrorNotification } from './use-error-notification'
import { officeStore } from './office-store'
import { isOfficeFile } from '../../shared/office-contracts'
import { WorkspaceFileIcon } from './WorkspaceFileIcon'
import { useListWindow } from './use-list-window'
import type { AppNotificationInput } from './notifications'
import type {
  WorkspaceChangedFile,
  WorkspaceChanges,
  WorkspaceDirectoryEntry,
  WorkspaceDirectoryListing
} from '../../shared/assistant-contracts'

type WorkspaceFilesPanelProps = {
  notify?: (input: AppNotificationInput) => void
  projectId?: string
  rootPath?: string
  onRefresh?: () => Promise<void>
  changedFiles: WorkspaceChangedFile[]
  gitError?: string
  isRepository?: boolean
  refreshToken?: unknown
  onLoadDiff: (path: string) => Promise<WorkspaceChanges>
  onListDirectory: (path: string) => Promise<WorkspaceDirectoryListing>
  onOpenFile: (path: string) => void
  onOpenEntry?: (
    path: string,
    type: WorkspaceDirectoryEntry['type']
  ) => Promise<void>
}

export function gitStatusLetter(status: string): string {
  if (status === '??') return 'U'
  if (['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'].includes(status)) return 'U'
  return status.trim().replaceAll('.', '').split('').filter((value, index, values) => values.indexOf(value) === index).join('')
}

function changedTree(entries: { path: string; row: React.JSX.Element }[], prefix = ''): React.JSX.Element {
  const groups = new Map<string, typeof entries>()
  const files = entries.filter((entry) => !entry.path.slice(prefix.length).includes('/'))
  for (const entry of entries) {
    const rest = entry.path.slice(prefix.length)
    if (!rest.includes('/')) continue
    const directory = rest.split('/')[0]!
    groups.set(directory, [...(groups.get(directory) ?? []), entry])
  }
  return <>{[...groups].map(([name, children]) => <ChangedDirectory key={name} name={name}>{changedTree(children, `${prefix}${name}/`)}</ChangedDirectory>)}{files.map((entry) => entry.row)}</>
}

function ChangedDirectory({ name, children }: { name: string; children: React.ReactNode }): React.JSX.Element {
  const [expanded, setExpanded] = useState(true)
  return <details open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}>
    <summary><WorkspaceFileIcon path={name} directory expanded={expanded} />{name}</summary>
    <div className="workspace-files__children">{children}</div>
  </details>
}

export type FileTreeRow =
  | { kind: 'entry'; key: string; depth: number; entry: WorkspaceDirectoryEntry }
  | { kind: 'status'; key: string; depth: number; path: string; status: 'loading' | 'error' | 'truncated' }

export function fileRowKey(path: string): string {
  return `entry:${path}`
}

/**
 * The visible tree in display order: each expanded directory is followed by
 * its children, then its reading / error / truncated notes, as before.
 */
export function flattenFileTree(
  entries: readonly WorkspaceDirectoryEntry[],
  listings: Readonly<Record<string, WorkspaceDirectoryListing>>,
  expandedPaths: ReadonlySet<string>,
  loadingPaths: ReadonlySet<string>,
  errors: Readonly<Record<string, string | undefined>>,
  sort: { field: 'name' | 'modifiedAt'; descending: boolean } = { field: 'name', descending: false }
): FileTreeRow[] {
  const rows: FileTreeRow[] = []
  const visit = (items: readonly WorkspaceDirectoryEntry[], depth: number): void => {
    const ordered = [...items].sort((left, right) => {
      if (left.type !== right.type) return left.type === 'directory' ? -1 : 1
      const a = left[sort.field], b = right[sort.field]
      if (!a || !b) return a ? -1 : b ? 1 : left.name.localeCompare(right.name)
      return (a.localeCompare(b) * (sort.descending ? -1 : 1)) || left.name.localeCompare(right.name)
    })
    for (const entry of ordered) {
      rows.push({ kind: 'entry', key: fileRowKey(entry.path), depth, entry })
      if (entry.type !== 'directory' || !expandedPaths.has(entry.path)) continue
      const listing = listings[entry.path]
      const childDepth = depth + 1
      if (listing) visit(listing.entries, childDepth)
      if (loadingPaths.has(entry.path)) rows.push({ kind: 'status', key: `loading:${entry.path}`, depth: childDepth, path: entry.path, status: 'loading' })
      if (errors[entry.path]) rows.push({ kind: 'status', key: `error:${entry.path}`, depth: childDepth, path: entry.path, status: 'error' })
      if (listing?.truncated) rows.push({ kind: 'status', key: `truncated:${entry.path}`, depth: childDepth, path: entry.path, status: 'truncated' })
    }
  }
  visit(entries, 0)
  return rows
}

export function WorkspaceFilesPanel({
  notify,
  projectId,
  rootPath,
  onRefresh,
  changedFiles,
  gitError,
  isRepository,
  refreshToken,
  onLoadDiff,
  onListDirectory,
  onOpenFile,
  onOpenEntry
}: WorkspaceFilesPanelProps): React.JSX.Element {
  const { t } = useTranslation('workspace')
  const viewTabsId = useId()
  const tRef = useRef(t)
  useEffect(() => {
    tRef.current = t
  }, [t])
  const [listingState, setListingState] = useState<{
    projectId?: string
    value: Record<string, WorkspaceDirectoryListing>
  }>({ value: {} })
  const [expandedState, setExpandedState] = useState<{
    projectId?: string
    value: Set<string>
  }>({ value: new Set() })
  const [loadingState, setLoadingState] = useState<{
    projectId?: string
    value: Set<string>
  }>({ value: new Set() })
  const [errorState, setErrorState] = useState<{
    projectId?: string
    value: Record<string, string | undefined>
  }>({ value: {} })
  const [actionError, setActionError] = useState('')
  useErrorNotification(notify, actionError)
  useErrorNotification(notify, gitError && t('sidebar.workspace.gitUnavailable', { error: gitError }))
  const [menu, setMenu] = useState<{ entry: WorkspaceDirectoryEntry; trigger: HTMLButtonElement }>()
  const menuRef = useRef<HTMLDivElement>(null)
  const closeMenu = (restoreFocus = false): void => {
    if (restoreFocus) menu?.trigger.focus({ preventScroll: true })
    setMenu(undefined)
  }
  useLayoutEffect(() => {
    const surface = menuRef.current
    if (!menu || !surface) return
    const position = (): void => {
      const anchor = menu.trigger.getBoundingClientRect()
      const bounds = surface.getBoundingClientRect()
      surface.style.left = `${Math.max(8, Math.min(anchor.right - bounds.width, window.innerWidth - bounds.width - 8))}px`
      surface.style.top = `${Math.max(8, Math.min(anchor.bottom + 4, window.innerHeight - bounds.height - 8))}px`
    }
    position()
    surface.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
    const dismiss = (event: Event): void => {
      if (event.target instanceof Node && !surface.contains(event.target) && !menu.trigger.contains(event.target)) setMenu(undefined)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
    }
  }, [menu])
  const [view, setView] = useState<'files' | 'changes'>('files')
  const [browsedPath, setBrowsedPath] = useState('')
  const [createTarget, setCreateTarget] = useState('')
  const [dialog, setDialog] = useState<{ kind: 'rename' | 'move' | 'delete' | 'properties' | 'createFile' | 'createDirectory'; path: string }>()
  const [changeView, setChangeView] = useState<'list' | 'tree'>('list')
  const [refreshing, setRefreshing] = useState(false)
  const [importing, setImporting] = useState(false)
  const importingRef = useRef(false)
  const [sort, setSort] = useState<{ field: 'name' | 'modifiedAt'; descending: boolean }>({ field: 'name', descending: false })
  const [knownRepository, setKnownRepository] = useState({ projectId, available: !gitError && isRepository === true })
  if (!gitError && isRepository !== undefined &&
      (knownRepository.projectId !== projectId || knownRepository.available !== isRepository)) {
    setKnownRepository({ projectId, available: isRepository })
  }
  const showGit = isRepository === true || (Boolean(gitError) && knownRepository.projectId === projectId && knownRepository.available)
  const activeView = showGit ? view : 'files'
  const [selected, setSelected] = useState<{ projectId?: string; path: string }>()
  const panelRef = useRef<HTMLDivElement>(null)
  const treeRef = useRef<HTMLDivElement>(null)
  const refreshRef = useRef<HTMLButtonElement>(null)
  const backRef = useRef<HTMLButtonElement>(null)
  const returnContext = useRef<{ scrollTop: number; scrollLeft: number; trigger: HTMLButtonElement } | undefined>(undefined)
  const requestGeneration = useRef(0)
  const inFlightPaths = useRef(new Set<string>())
  const removedPaths = useRef(new Set<string>())
  const [diffState, setDiff] = useState<{ projectId?: string; path: string; value?: WorkspaceChanges; error?: string }>()
  const diff = diffState?.projectId === projectId ? diffState : undefined
  useErrorNotification(notify, diff?.error)
  const diffRequest = useRef(0)
  const [visibleChangeCount, setVisibleChangeCount] = useState(50)
  const openDiff = (path: string): void => {
    const request = ++diffRequest.current
    setDiff({ projectId, path })
    void onLoadDiff(path).then((value) => {
      if (request === diffRequest.current) setDiff({ projectId, path, value, error: value.error })
    }).catch((reason: unknown) => {
      if (request === diffRequest.current) setDiff({ projectId, path, error: reason instanceof Error ? reason.message : t('files.errors.read') })
    })
  }
  const showingDiff = Boolean(diff)
  useLayoutEffect(() => {
    const scroller = panelRef.current?.closest<HTMLElement>('.assistant-sidebar__body')
    if (showingDiff) {
      if (scroller) {
        scroller.scrollTop = 0
        scroller.scrollLeft = 0
      }
      backRef.current?.focus({ preventScroll: true })
    } else if (returnContext.current) {
      const context = returnContext.current
      if (context.trigger.isConnected) {
        context.trigger.focus({ preventScroll: true })
        if (scroller) {
          scroller.scrollTop = context.scrollTop
          scroller.scrollLeft = context.scrollLeft
        }
      }
      returnContext.current = undefined
    }
  }, [showingDiff])

  const copyPath = async (path: string): Promise<void> => {
    setActionError('')
    try {
      await window.goodbuddy.clipboard.writeText(path)
    } catch (reason) {
      setActionError(reason instanceof Error ? `${t('sidebar.workspace.copyError')} ${reason.message}` : t('sidebar.workspace.copyError'))
    }
  }

  const discardDirectory = useCallback((path: string, parent: string) => {
    removedPaths.current.add(path)
    const inside = (candidate: string): boolean => candidate === path || candidate.startsWith(`${path}/`)
    setListingState(current => ({ projectId, value: Object.fromEntries(
      Object.entries(current.projectId === projectId ? current.value : {}).filter(([key]) => !inside(key))
    ) }))
    setErrorState(current => ({ projectId, value: Object.fromEntries(
      Object.entries(current.projectId === projectId ? current.value : {}).filter(([key]) => !inside(key))
    ) }))
    setExpandedState(current => ({ projectId, value: new Set(
      [...(current.projectId === projectId ? current.value : [])].filter(key => !inside(key))
    ) }))
    setLoadingState(current => ({ projectId, value: new Set(
      [...(current.projectId === projectId ? current.value : [])].filter(key => !inside(key))
    ) }))
    setBrowsedPath(current => inside(current) ? parent : current)
    setCreateTarget(current => inside(current) ? parent : current)
    setSelected(current => current && current.projectId === projectId && inside(current.path) ? undefined : current)
    setMenu(current => current && inside(current.entry.path) ? undefined : current)
  }, [projectId])

  const loadDirectory = useCallback(
    async (path: string, generation: number): Promise<WorkspaceDirectoryListing | undefined> => {
      const removed = (): boolean => [...removedPaths.current].some(root => path === root || path.startsWith(`${root}/`))
      if (!projectId || requestGeneration.current !== generation || removed() || inFlightPaths.current.has(path)) {
        return
      }
      inFlightPaths.current.add(path)
      setLoadingState((current) => {
        const next = new Set(
          current.projectId === projectId ? current.value : []
        )
        next.add(path)
        return { projectId, value: next }
      })
      try {
        const listing = await onListDirectory(path)
        if (requestGeneration.current !== generation || removed()) {
          return
        }
        setListingState((current) => ({
          projectId,
          value: {
            ...(current.projectId === projectId ? current.value : {}),
            [path]: listing
          }
        }))
        setErrorState((current) => ({ projectId, value: {
          ...(current.projectId === projectId ? current.value : {}), [path]: undefined
        } }))
        return listing
      } catch (reason) {
        // A failed child read can mean a move between the parent listing and
        // this request. Confirm disappearance from a complete ancestor listing;
        // never infer deletion from a permission/network error or a truncated page.
        let child = path
        while (child && requestGeneration.current === generation && !removed()) {
          const parent = child.includes('/') ? child.slice(0, child.lastIndexOf('/')) : ''
          let listing: WorkspaceDirectoryListing
          try { listing = await onListDirectory(parent) } catch { child = parent; continue }
          if (requestGeneration.current !== generation || removed()) return
          if (!listing.truncated && !listing.entries.some(entry => entry.path === child && entry.type === 'directory')) {
            discardDirectory(child, parent)
            setListingState(current => ({ projectId, value: {
              ...(current.projectId === projectId ? current.value : {}), [parent]: listing
            } }))
            return
          }
          break
        }
        if (requestGeneration.current === generation && !removed()) {
          const message = reason instanceof Error ? reason.message : tRef.current('files.errors.read')
          notify?.({ tone: 'error', message: `${path || '/'}: ${message}` })
          setErrorState((current) => ({
            projectId,
            value: { ...(current.projectId === projectId ? current.value : {}), [path]: message }
          }))
        }
      } finally {
        if (requestGeneration.current === generation) {
          inFlightPaths.current.delete(path)
          setLoadingState((current) => {
            const next = new Set(
              current.projectId === projectId ? current.value : []
            )
            next.delete(path)
            return { projectId, value: next }
          })
        }
      }
    },
    [onListDirectory, projectId, notify, discardDirectory]
  )

  const refreshDirectoryPaths = async (generation: number): Promise<void> => {
    const paths = new Set(['', browsedPath, ...(expandedState.projectId === projectId ? expandedState.value : [])])
    // Include ancestors of the browsed directory even if their tree rows are collapsed.
    for (const path of paths) {
      let parent = path
      while (parent.includes('/')) {
        parent = parent.slice(0, parent.lastIndexOf('/'))
        paths.add(parent)
      }
    }
    const fresh = new Map<string, WorkspaceDirectoryListing>()
    const levels = new Map<number, string[]>()
    for (const path of paths) {
      const depth = path ? path.split('/').length : 0
      levels.set(depth, [...(levels.get(depth) ?? []), path])
    }
    for (const [, level] of [...levels].sort(([a], [b]) => a - b)) {
      if (requestGeneration.current !== generation) return
      await Promise.all(level.map(async path => {
        if ([...removedPaths.current].some(root => path === root || path.startsWith(`${root}/`))) return
        const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
        const listing = fresh.get(parent)
        if (path && listing && !listing.truncated && !listing.entries.some(entry => entry.path === path && entry.type === 'directory')) {
          discardDirectory(path, parent)
          return
        }
        const result = await loadDirectory(path, generation)
        if (result) fresh.set(path, result)
      }))
    }
  }
  const refreshDirectories = useEffectEvent((generation: number) => {
    setLoadingState({ projectId, value: new Set() })
    void refreshDirectoryPaths(generation)
    if (diff) openDiff(diff.path)
  })
  useEffect(() => {
    requestGeneration.current += 1
    const generation = requestGeneration.current
    inFlightPaths.current.clear()
    removedPaths.current.clear()
    if (!projectId) {
      return
    }
    const timeout = setTimeout(() => {
      refreshDirectories(generation)
    }, 0)
    return () => {
      clearTimeout(timeout)
      requestGeneration.current += 1
      diffRequest.current += 1
    }
  }, [loadDirectory, projectId, refreshToken])

  const changedByPath = useMemo(
    () =>
      new Map(
        changedFiles.map((file) => [
          file.path.replaceAll('\\', '/'),
          file
        ])
      ),
    [changedFiles]
  )
  const emptyPaths = useMemo(() => new Set<string>(), [])
  const emptyRecord = useMemo(() => ({}), [])
  const listings: Record<string, WorkspaceDirectoryListing> =
    listingState.projectId === projectId ? listingState.value : emptyRecord
  const expandedPaths =
    expandedState.projectId === projectId
      ? expandedState.value
      : emptyPaths
  const loadingPaths =
    loadingState.projectId === projectId
      ? loadingState.value
      : emptyPaths
  const errors: Record<string, string | undefined> = errorState.projectId === projectId ? errorState.value : emptyRecord
  const renderDirectoryError = (path: string): React.JSX.Element | null => !notify && errors[path] ? (
    <p className="workspace-files__error" role="alert">
      {errors[path]}
      <button type="button" disabled={loadingPaths.has(path)} onClick={() => void loadDirectory(path, requestGeneration.current)}>
        {t('files.retry')}
      </button>
    </p>
  ) : null

  const toggleDirectory = (path: string): void => {
    setCreateTarget(path)
    const expanding = !expandedPaths.has(path)
    setExpandedState((current) => {
      const next = new Set(
        current.projectId === projectId ? current.value : []
      )
      if (expanding) {
        next.add(path)
      } else {
        next.delete(path)
      }
      return { projectId, value: next }
    })
    if (expanding) {
      void loadDirectory(path, requestGeneration.current)
    }
  }

  const openEntry = (entry: WorkspaceDirectoryEntry): void => {
    setActionError('')
    void onOpenEntry?.(entry.path, entry.type).catch((reason: unknown) => {
      setActionError(
          reason instanceof Error
            ? reason.message
            : entry.type === 'directory'
              ? t('files.errors.openFolder')
              : t('files.errors.openFile')
      )
    })
  }

  const refresh = async (): Promise<void> => {
    setRefreshing(true)
    try {
      await onRefresh?.()
      const generation = ++requestGeneration.current
      inFlightPaths.current.clear()
      removedPaths.current.clear()
      setLoadingState({ projectId, value: new Set() })
      await refreshDirectoryPaths(generation)
    } catch (reason) { setActionError(String(reason)) }
    finally { setRefreshing(false) }
  }
  const browse = (path: string): void => {
    setBrowsedPath(path); setCreateTarget(path)
    void loadDirectory(path, requestGeneration.current)
    if (!path) refreshRef.current?.focus({ preventScroll: true })
  }
  const entryMenu = (entry: WorkspaceDirectoryEntry): React.JSX.Element => (
    <button className="icon-button workspace-files__more" type="button"
      aria-label={t('management.more', { name: entry.name })}
      title={t('management.more', { name: entry.name })}
      aria-haspopup="menu" aria-expanded={menu?.entry.path === entry.path}
      onClick={(event) => setMenu(menu?.entry.path === entry.path ? undefined : { entry, trigger: event.currentTarget })}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          setMenu({ entry, trigger: event.currentTarget })
        }
      }}><MoreHorizontal size={14} aria-hidden="true" /></button>
  )

  const importFiles = async (): Promise<void> => {
    if (!projectId || importingRef.current) return
    importingRef.current = true
    setImporting(true)
    const directory = createTarget
    try {
      const result = await window.goodbuddy.workspace.importFiles(projectId, directory)
      if (result.imported.length || result.failed.length) {
        notify?.({ tone: result.failed.length ? 'error' : 'success', message:
          `${t('management.imported', { count: result.imported.length, path: directory || '/' })}${result.failed.length ? ` ${result.failed.map(file => `${file.name}: ${file.error}`).join('; ')}` : ''}` })
        await refresh()
      }
    } catch (reason) {
      notify?.({ tone: 'error', message: String(reason) })
    } finally { importingRef.current = false; setImporting(false) }
  }

  const renderTreeRow = (
    row: FileTreeRow,
    rowProps: Record<string, unknown>
  ): React.JSX.Element => {
    // Nesting is drawn by indentation; the rows themselves are flat, so they
    // keep their identity whether or not the tree is windowed.
    const indent = row.depth ? { marginLeft: `calc(${row.depth} * var(--space-4))` } : undefined
    if (row.kind === 'status') {
      return (
        <div key={row.key} style={indent} {...rowProps}>
          {row.status === 'error' ? renderDirectoryError(row.path) : (
            <p className="workspace-files__status">
              {t(row.status === 'loading' ? 'files.reading' : 'files.directoryTruncated')}
            </p>
          )}
        </div>
      )
    }
    const { entry } = row
    const expanded = expandedPaths.has(entry.path)
    const changed = changedByPath.get(entry.path)
    if (entry.type === 'directory') {
      return (
        <div className="workspace-files__entry" key={row.key} {...rowProps}>
          <button
            aria-expanded={expanded}
            className="workspace-files__row"
            style={row.depth ? { paddingLeft: `calc(${row.depth} * var(--space-4) + var(--space-2))` } : undefined}
            onClick={() => toggleDirectory(entry.path)}
            type="button"
          >
            {expanded ? (
              <ChevronDown size={13} />
            ) : (
              <ChevronRight size={13} />
            )}
            <WorkspaceFileIcon path={entry.path} directory expanded={expanded} />
            <span title={entry.path}>{entry.name}</span>
          </button>
          {renderModifiedTime(entry)}
          {entryMenu(entry)}
        </div>
      )
    }
    return (
      <div className="workspace-files__entry" key={row.key} {...rowProps}>
        <button
          className="workspace-files__row"
          style={row.depth ? { paddingLeft: `calc(${row.depth} * var(--space-4) + var(--space-2))` } : undefined}
          aria-current={selected?.projectId === projectId && selected?.path === entry.path ? 'true' : undefined}
          onClick={() => {
            setSelected({ projectId, path: entry.path })
            setCreateTarget(entry.path.split('/').slice(0, -1).join('/'))
            onOpenFile(entry.path)
          }}
          title={entry.path}
          type="button"
        >
          <span className="workspace-files__indent" />
          <WorkspaceFileIcon path={entry.path} />
          <span>{entry.name}</span>
          {changed && (
            <small className="workspace-files__change" data-status={gitStatusLetter(changed.status)} title={changed.status}>
              {gitStatusLetter(changed.status)}
            </small>
          )}
        </button>
        {renderModifiedTime(entry)}
        {entryMenu(entry)}
      </div>
    )
  }

  const root = listings[browsedPath]
  const renderModifiedTime = (entry: WorkspaceDirectoryEntry): React.JSX.Element => (
    <time className="workspace-files__time" dateTime={entry.modifiedAt} title={entry.modifiedAt ? new Date(entry.modifiedAt).toLocaleString() : undefined}>
      {entry.modifiedAt ? new Date(entry.modifiedAt).toLocaleString(undefined, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '-'}
    </time>
  )
  const treeRows = useMemo(
    () => flattenFileTree(root?.entries ?? [], listings, expandedPaths, loadingPaths, notify ? emptyRecord : errors, sort),
    [emptyRecord, errors, expandedPaths, listings, loadingPaths, notify, root, sort]
  )
  const treeRowKeysKey = treeRows.map((row) => row.key).join('\n')
  const treeRowKeys = useMemo(() => (treeRowKeysKey ? treeRowKeysKey.split('\n') : []), [treeRowKeysKey])
  const selectedPath = selected && selected.projectId === projectId ? selected.path : undefined
  // P5: a large workspace (500 entries per directory, many expanded) mounts
  // only the rows near the viewport. The docked files view is the scroller;
  // the sidebar body only scrolls where that view is not bounded.
  const treeWindow = useListWindow({
    ids: treeRowKeys,
    scope: `${projectId ?? ''}\n${browsedPath}`,
    listRef: treeRef,
    scrollParent: (tree) =>
      tree.closest<HTMLElement>('.workspace-files__files-view') ?? tree.closest<HTMLElement>('.assistant-sidebar__body'),
    // The open file, the menu's and the dialog's entry keep their rows (focus returns there).
    keepIds: [selectedPath, menu?.entry.path, dialog?.path].map((path) => (path === undefined ? undefined : fileRowKey(path))),
    // Stays on while the Git view or a diff hides the tree, so hiding it never mounts every row.
    enabled: true,
    active: activeView === 'files' && !showingDiff,
    estimatedRowHeight: 32,
    rowAttribute: 'data-workspace-file-row'
  })

  if (!projectId) {
    return (
      <p className="assistant-sidebar__empty">
        {t('files.selectProject')}
      </p>
    )
  }

  const rootName = rootPath?.replaceAll('\\', '/').split('/').filter(Boolean).at(-1) || t('files.currentWorkspace')
  const renderPatch = (patch: string): React.JSX.Element => (
    <pre className="assistant-sidebar__diff workspace-files__diff">
      {patch.split('\n').map((line, index) => (
        <span key={index} data-line={
          line.startsWith('+++') || line.startsWith('---') ? 'header'
            : line.startsWith('+') ? 'added'
              : line.startsWith('-') ? 'deleted'
                : line.startsWith('@@') ? 'hunk' : undefined
        }>{line}{'\n'}</span>
      ))}
    </pre>
  )
  return (
    <div ref={panelRef} className="workspace-files">
    {diff && <section className="assistant-sidebar__preview" aria-busy={!diff.value && !diff.error}>
      <header>
        <button ref={backRef} className="assistant-sidebar__back" type="button" onClick={() => {
          diffRequest.current += 1
          setDiff(undefined)
          setActionError('')
        }}><ChevronLeft size={14} />{t('files.backToChanges')}</button>
        <div className="workspace-files__diff-heading">
          <strong>{diff.path}</strong>
          <div className="workspace-files__toolbar">
            {!changedByPath.get(diff.path)?.status.includes('D') && <button type="button" className="secondary-button" onClick={() => onOpenFile(diff.path)}>{t('files.viewCurrentFile')}</button>}
            <button type="button" className="secondary-button" disabled={!diff.value && !diff.error} onClick={() => openDiff(diff.path)}>{t(!diff.value && !diff.error ? 'sidebar.workspace.refreshing' : 'sidebar.workspace.refresh')}</button>
            <button type="button" className="secondary-button" onClick={() => void copyPath(diff.path)}>{t('sidebar.workspace.copyPath')}</button>
          </div>
        </div>
      </header>
       {diff.error ? !notify && <p role="alert">{diff.error}<button type="button" onClick={() => openDiff(diff.path)}>{t('files.retry')}</button></p>
        : !diff.value ? <p>{t('files.reading')}</p> : <>
          {diff.value.stagedPatch && <><h4>{t('files.staged')}</h4>{renderPatch(diff.value.stagedPatch)}</>}
          {diff.value.patch && <>{diff.value.stagedPatch && <h4>{t('files.unstaged')}</h4>}{renderPatch(diff.value.patch)}</>}
          {!diff.value.patch && !diff.value.stagedPatch && <p>{t('files.noDiff')}</p>}
          {diff.value.truncated && <p>{t('files.diffTruncated')}</p>}
        </>}
    </section>}
    <div className="workspace-files__list" hidden={showingDiff}>
      <div className="workspace-files__header">
        <div className="workspace-files__view-switch"><PageTabs idPrefix={viewTabsId} variant="segmented" ariaLabel={t('files.view')} value={activeView} onChange={setView} tabs={[
          { id: 'files', label: t('files.filesView') },
          ...(showGit ? [{ id: 'changes' as const, label: t('management.gitWorkspace') }] : [])
        ]} /></div>
        <button ref={refreshRef} className="icon-button" type="button" disabled={refreshing} aria-label={t('sidebar.workspace.refreshAriaLabel')} title={t('sidebar.workspace.refresh')} onClick={() => void refresh()}><RefreshCw size={14} aria-hidden="true" /></button>
      </div>
      <div className="workspace-files__view-panel" role="tabpanel" id={`${viewTabsId}-panel-${activeView}`} aria-labelledby={`${viewTabsId}-tab-${activeView}`} tabIndex={0}>
      {activeView === 'files' && root && <div className="workspace-files__toolbar workspace-files__actions">
        <span className="workspace-files__destination" title={createTarget || '/'}>{t('management.importTarget', { path: createTarget || '/' })}</span>
        <button className="icon-button" type="button" aria-label={t('management.createFile')} title={`${t('management.createFile')}: ${createTarget || '/'}`} onClick={() => setDialog({ kind: 'createFile', path: createTarget })}><FilePlus size={14} aria-hidden="true" /></button>
        <button className="icon-button" type="button" disabled={importing} aria-label={t(importing ? 'management.importing' : 'management.importFiles')} title={`${t(importing ? 'management.importing' : 'management.importFiles')}: ${createTarget || '/'}`} onClick={() => void importFiles()}><Upload size={14} aria-hidden="true" /></button>
        <button className="icon-button" type="button" aria-label={t('management.createDirectory')} title={`${t('management.createDirectory')}: ${createTarget || '/'}`} onClick={() => setDialog({ kind: 'createDirectory', path: createTarget })}><FolderPlus size={14} aria-hidden="true" /></button>
      </div>}
      {activeView === 'files' && browsedPath && <nav className="workspace-files__breadcrumbs" aria-label={t('management.path')}>
        <button className="icon-button" type="button" aria-label={t('management.parent')} title={t('management.parent')} onClick={() => browse(browsedPath.split('/').slice(0, -1).join('/'))}><ChevronLeft size={14} aria-hidden="true" /></button>
        <div className="workspace-files__breadcrumb-parts">
        <button type="button" onClick={() => browse('')} title={rootPath || t('files.currentWorkspace')}>{rootName}</button>
        {browsedPath.split('/').filter(Boolean).map((part, index, parts) => <button type="button" key={index} title={parts.slice(0, index + 1).join('/')} aria-current={index === parts.length - 1 ? 'location' : undefined} onClick={() => browse(parts.slice(0, index + 1).join('/'))}>{part}</button>)}
        </div>
      </nav>}
        <div className="workspace-files__git-view" hidden={activeView !== 'changes'}>
         {showGit && <WorkspaceGitTools key={projectId} notify={notify} projectId={projectId} refreshToken={refreshToken} onRefresh={refresh} viewControl={
          <SegmentedControl ariaLabel={t('management.changedView')} value={changeView} onChange={setChangeView} options={[{ value: 'list', label: t('management.list') }, { value: 'tree', label: t('management.tree') }]} />
        }>
        {gitError ? !notify && <p className="workspace-files__status" role="status">{t('sidebar.workspace.gitUnavailable', { error: gitError })}</p>
          : isRepository === false ? <p className="assistant-sidebar__empty">{t('files.notRepository')}</p>
            : changedFiles.length === 0 ? <p className="assistant-sidebar__empty">{t('files.noChanges')}</p> : null}
         <div className="workspace-files__changed" data-view={changeView}>
          {((entries: { path: string; row: React.JSX.Element }[]) => changeView === 'tree' ? changedTree(entries) : entries.map((entry) => entry.row))(changedFiles.slice(0, visibleChangeCount).map((file) => {
            return { path: file.path, row: (
              <button
                className="workspace-files__changed-row"
                key={file.path}
                aria-current={selected?.projectId === projectId && selected?.path === file.path ? 'true' : undefined}
                onClick={(event) => {
                  const scroller = panelRef.current?.closest<HTMLElement>('.assistant-sidebar__body')
                  returnContext.current = { scrollTop: scroller?.scrollTop ?? 0, scrollLeft: scroller?.scrollLeft ?? 0, trigger: event.currentTarget }
                  setSelected({ projectId, path: file.path })
                  setActionError('')
                  openDiff(file.path)
                }}
                title={`${file.previousPath ? `${file.previousPath} -> ` : ''}${file.path} (${file.status})`}
                type="button"
              >
                <WorkspaceFileIcon path={file.path} />
                <span>{changeView === 'tree' ? file.path.split('/').at(-1) : file.path}</span>
                <small data-status={gitStatusLetter(file.status)} data-conflict={['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'].includes(file.status)} aria-label={file.status}>
                  {gitStatusLetter(file.status)}
                </small>
              </button>
            ) }
          }))}
          {changedFiles.length > visibleChangeCount && (
            <button
              className="secondary-button"
              type="button"
              onClick={() => setVisibleChangeCount((count) => count + 50)}
            >
              {t('files.loadMoreChanges', {
                count: changedFiles.length - visibleChangeCount
              })}
            </button>
          )}
        </div>
        </WorkspaceGitTools>}
        </div>
      <div className={treeWindow.windowed ? 'workspace-files__files-view workspace-files__files-view--windowed' : 'workspace-files__files-view'} hidden={activeView !== 'files'}>
      {loadingPaths.has(browsedPath) && !root ? (
        <p className="assistant-sidebar__empty">
          {t('files.readingWorkspace')}
        </p>
      ) : errors[browsedPath] && !root ? null : root?.entries.length ? (
        <>
          <div ref={treeRef} className="workspace-files__tree" onBlur={treeWindow.onBlur} onFocus={treeWindow.onFocus}>
            <div className="workspace-files__columns">
              {(['name', 'modifiedAt'] as const).map(field => <button className={field === 'modifiedAt' ? 'workspace-files__modified-column' : undefined} type="button" key={field} aria-pressed={sort.field === field} onClick={() => setSort(current => ({ field, descending: current.field === field ? !current.descending : field !== 'name' }))}>
                {t(field === 'name' ? 'management.name' : 'management.modified')}{sort.field === field ? (sort.descending ? ' ↓' : ' ↑') : ''}
              </button>)}
            </div>
            {treeWindow.segments.map((segment) => {
              if (segment.kind === 'spacer') {
                return <div aria-hidden="true" className="workspace-files__spacer" key={`spacer:${segment.key}`} style={{ height: `${segment.height}px` }} />
              }
              const row = treeRows[segment.index]!
              return renderTreeRow(row, treeWindow.windowed
                ? { 'data-workspace-file-row': row.key, ref: treeWindow.rowRef(row.key) }
                : {})
            })}
          </div>
          {root.truncated && (
            <p className="workspace-files__status">
              {t('files.rootTruncated')}
            </p>
          )}
        </>
      ) : (
        <p className="assistant-sidebar__empty">
          {t('files.empty')}
        </p>
      )}
      {renderDirectoryError(browsedPath)}
      </div>
      </div>
    </div>
    {!notify && actionError && <p className="workspace-files__error" role="alert">{actionError}</p>}
    {menu && createPortal(<div ref={menuRef} className="workspace-files__menu" role="menu" aria-label={menu.entry.name} onKeyDown={(event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(true); return }
      const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      const current = items.indexOf(document.activeElement as HTMLButtonElement)
      const next = event.key === 'ArrowDown' ? (current + 1) % items.length : event.key === 'ArrowUp' ? (current - 1 + items.length) % items.length : event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : undefined
      if (next !== undefined) { event.preventDefault(); items[next]?.focus() }
    }}>
      {menu.entry.type === 'directory' && <button role="menuitem" type="button" onClick={() => { closeMenu(true); browse(menu.entry.path) }}><FolderOpen size={14} />{t('management.browse')}</button>}
      {(['rename', 'move', 'properties'] as const).map((kind) => {
        const Icon = { rename: Edit3, move: FolderInput, properties: Info }[kind]
        return <button key={kind} role="menuitem" type="button" onClick={() => { closeMenu(true); setDialog({ kind, path: menu.entry.path }) }}><Icon size={14} />{t(`management.${kind}`)}</button>
      })}
      <button role="menuitem" type="button" onClick={() => { closeMenu(true); void copyPath(menu.entry.path) }}><Copy size={14} />{t('sidebar.workspace.copyPath')}</button>
      {onOpenEntry && <button role="menuitem" type="button" onClick={() => { closeMenu(true); openEntry(menu.entry) }}><ExternalLink size={14} />{t('management.defaultOpen')}</button>}
      {projectId && menu.entry.type === 'file' && isOfficeFile(menu.entry.name) && <button role="menuitem" type="button" onClick={() => {
        officeStore.requestOpen({ kind: 'workspace', projectId, path: menu.entry.path }, menu.entry.name); closeMenu(true)
      }}><FileText size={14} />{t('office.editInDocumentTab')}</button>}
      <div role="separator" />
      <button role="menuitem" type="button" className="danger-ghost" onClick={() => { closeMenu(true); setDialog({ kind: 'delete', path: menu.entry.path }) }}><Trash2 size={14} />{t('management.delete')}</button>
    </div>, document.body)}
    {dialog && <WorkspaceActionDialog key={projectId} notify={notify} projectId={projectId} rootPath={rootPath} {...dialog} onClose={() => setDialog(undefined)} onComplete={() => { setSelected(undefined); setCreateTarget(browsedPath); void refresh() }} />}
    </div>
  )
}
