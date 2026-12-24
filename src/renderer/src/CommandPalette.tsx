import {
  Activity,
  Blocks,
  Cpu,
  Folder,
  Gauge,
  HeartPulse,
  Library,
  MessageSquare,
  MessageSquarePlus,
  Network,
  PanelLeft,
  Pin,
  Plug,
  RadioTower,
  Search,
  Server,
  Settings,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { ApplicationSettings } from '../../shared/application-settings-contracts'
import type { AssistantProject } from '../../shared/assistant-contracts'
import type { InAppShortcutAction } from '../../shared/shortcut'
import {
  isApplicationEnabled,
  isApplicationOpenable,
  type ApplicationCenterTab,
} from './ApplicationCenter'
import {
  getConversationDisplayTitle,
  sortConversationsForDisplay,
} from './chat-conversation'
import { useConversationList, type ConversationStore } from './conversation-store'
import { activateModalFocus, trapTabFocus } from './dialog-focus'
import { getProjectDisplayText } from './project-display'
import {
  getSettingsCategoryList,
  settingsCategories,
  type SettingsCategoryId,
} from './settings-categories'
import './command-palette.css'

export type CommandPaletteNavigableView =
  | 'chat'
  | 'magic-notes'
  | 'knowledge'
  | 'heartbeat'
  | 'device-sharing'
  | 'remote-hosts'
  | 'activity'

export type CommandPaletteProps = {
  open: boolean
  onClose: () => void
  store: ConversationStore
  projects: readonly AssistantProject[]
  remoteProjectsEnabled: boolean
  activeConversationId: string
  activeProjectId: string
  applicationSettings: ApplicationSettings | undefined
  conversationColumnAvailable: boolean
  shortcutLabels: Record<InAppShortcutAction, string>
  onSelectConversation: (conversationId: string) => void
  onSelectProject: (projectId: string) => void
  onNavigateView: (view: CommandPaletteNavigableView) => void
  onOpenLocalInference: () => void
  onOpenApplicationCenter: (tab: ApplicationCenterTab) => void
  onOpenSettings: (category?: SettingsCategoryId) => void
  onNewConversation: () => void
  onToggleSidebar: () => void
  onOpenConversationSearch: () => void
}

type CommandGroupId =
  | 'actions'
  | 'conversations'
  | 'projects'
  | 'navigation'
  | 'applicationCenter'
  | 'settings'

type CommandPaletteItem = {
  id: string
  group: CommandGroupId
  title: string
  subtitle?: string
  badge?: string
  shortcut?: string
  keywords?: string
  icon: ReactNode
  run: () => void
}

const defaultConversationLimit = 8
const filteredConversationLimit = 20

function matchScore(item: CommandPaletteItem, tokens: readonly string[], groupLabel: string): number {
  if (tokens.length === 0) return 1
  const title = item.title.toLocaleLowerCase()
  const haystack = `${title} ${(item.subtitle ?? '').toLocaleLowerCase()} ${(item.keywords ?? '').toLocaleLowerCase()} ${groupLabel.toLocaleLowerCase()}`
  for (const token of tokens) {
    if (!haystack.includes(token)) return 0
  }
  const first = tokens[0]!
  if (title === first) return 4
  if (title.startsWith(first)) return 3
  if (title.includes(first)) return 2
  return 1
}

function CommandPaletteDialog({
  onClose,
  store,
  projects,
  remoteProjectsEnabled,
  activeConversationId,
  activeProjectId,
  applicationSettings,
  conversationColumnAvailable,
  shortcutLabels,
  onSelectConversation,
  onSelectProject,
  onNavigateView,
  onOpenLocalInference,
  onOpenApplicationCenter,
  onOpenSettings,
  onNewConversation,
  onToggleSidebar,
  onOpenConversationSearch,
}: Omit<CommandPaletteProps, 'open'>): React.JSX.Element {
  const { t } = useTranslation('app')
  const { t: tWorkspace } = useTranslation('workspace')
  const { t: tSettings } = useTranslation('settings')
  const { t: tSettingsSections } = useTranslation('settingsSections')
  const conversations = useConversationList(store)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const dialogRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])
  const listboxId = useId()
  const titleId = useId()

  useEffect(() => activateModalFocus(() => inputRef.current), [])

  const visibleProjects = useMemo(
    () => projects.filter((project) =>
      project.status === 'active' &&
      (project.kind === 'channel' || project.executionSpace.kind !== 'ssh' || remoteProjectsEnabled),
    ),
    [projects, remoteProjectsEnabled],
  )
  const projectById = useMemo(
    () => new Map(visibleProjects.map((project) => [project.id, project])),
    [visibleProjects],
  )
  const defaultTitle = t('conversation.defaultTitle')
  const currentTag = t('commandPalette.currentTag')

  const groupLabels: Record<CommandGroupId, string> = useMemo(() => ({
    actions: t('commandPalette.groups.actions'),
    conversations: t('commandPalette.groups.conversations'),
    projects: t('commandPalette.groups.projects'),
    navigation: t('commandPalette.groups.navigation'),
    applicationCenter: t('commandPalette.groups.applicationCenter'),
    settings: t('commandPalette.groups.settings'),
  }), [t])

  const allItems = useMemo<CommandPaletteItem[]>(() => {
    const items: CommandPaletteItem[] = []
    items.push({
      id: 'action:new-conversation',
      group: 'actions',
      title: t('sidebar.newConversation'),
      shortcut: shortcutLabels.newConversation,
      keywords: 'new chat conversation 新建 对话',
      icon: <MessageSquarePlus aria-hidden="true" size={15} />,
      run: onNewConversation,
    })
    if (conversationColumnAvailable) {
      items.push({
        id: 'action:search-conversations',
        group: 'actions',
        title: tSettingsSections('platformFeatures.inAppShortcuts.actions.searchConversations'),
        shortcut: shortcutLabels.searchConversations,
        keywords: 'search filter conversation 搜索 对话',
        icon: <Search aria-hidden="true" size={15} />,
        run: onOpenConversationSearch,
      })
      items.push({
        id: 'action:toggle-sidebar',
        group: 'actions',
        title: tSettingsSections('platformFeatures.inAppShortcuts.actions.toggleSidebar'),
        shortcut: shortcutLabels.toggleSidebar,
        keywords: 'sidebar toggle hide show 侧栏',
        icon: <PanelLeft aria-hidden="true" size={15} />,
        run: onToggleSidebar,
      })
    }
    items.push({
      id: 'action:open-settings',
      group: 'actions',
      title: tSettingsSections('platformFeatures.inAppShortcuts.actions.openSettings'),
      shortcut: shortcutLabels.openSettings,
      keywords: 'settings preferences config 设置',
      icon: <Settings aria-hidden="true" size={15} />,
      run: () => onOpenSettings(),
    })

    const sortedConversations = sortConversationsForDisplay(
      conversations.filter((conversation) => {
        const project = conversation.projectId ? projectById.get(conversation.projectId) : undefined
        if (conversation.projectId && !project) return false
        if (project?.kind === 'channel' && conversation.remote === undefined) return false
        return true
      }),
    )
    for (const conversation of sortedConversations) {
      const project = conversation.projectId ? projectById.get(conversation.projectId) : undefined
      const projectName = project ? getProjectDisplayText(project, tWorkspace).name : undefined
      items.push({
        id: `conversation:${conversation.id}`,
        group: 'conversations',
        title: getConversationDisplayTitle(conversation, defaultTitle),
        subtitle: projectName,
        badge: conversation.id === activeConversationId ? currentTag : undefined,
        keywords: 'conversation chat 对话 会话',
        icon: conversation.pinned
          ? <Pin aria-hidden="true" size={14} />
          : <MessageSquare aria-hidden="true" size={14} />,
        run: () => onSelectConversation(conversation.id),
      })
    }

    for (const project of visibleProjects) {
      const display = getProjectDisplayText(project, tWorkspace)
      items.push({
        id: `project:${project.id}`,
        group: 'projects',
        title: display.name,
        subtitle: display.description || undefined,
        badge: project.id === activeProjectId ? currentTag : undefined,
        keywords: project.kind === 'channel'
          ? `project channel ${project.channel} 项目 通道`
          : project.executionSpace.kind === 'ssh'
            ? 'project ssh remote 项目 远程 主机'
            : 'project local 项目 本地',
        icon: project.kind === 'channel'
          ? <RadioTower aria-hidden="true" size={15} />
          : project.executionSpace.kind === 'ssh'
            ? <Server aria-hidden="true" size={15} />
            : <Folder aria-hidden="true" size={15} />,
        run: () => onSelectProject(project.id),
      })
    }

    items.push({
      id: 'nav:chat',
      group: 'navigation',
      title: t('navigation.chat'),
      keywords: 'chat home 对话 聊天',
      icon: <MessageSquare aria-hidden="true" size={15} />,
      run: () => onNavigateView('chat'),
    })
    if (isApplicationOpenable(applicationSettings, 'magic-notes')) {
      items.push({
        id: 'nav:magic-notes',
        group: 'navigation',
        title: t('navigation.magicNotes'),
        keywords: 'magic notes canvas 魔法笔记 笔记 画布',
        icon: <Sparkles aria-hidden="true" size={15} />,
        run: () => onNavigateView('magic-notes'),
      })
    }
    if (isApplicationOpenable(applicationSettings, 'knowledge')) {
      items.push({
        id: 'nav:knowledge',
        group: 'navigation',
        title: t('navigation.knowledge'),
        keywords: 'knowledge rag library graph 知识库 图谱',
        icon: <Library aria-hidden="true" size={15} />,
        run: () => onNavigateView('knowledge'),
      })
    }
    if (isApplicationOpenable(applicationSettings, 'heartbeat')) {
      items.push({
        id: 'nav:heartbeat',
        group: 'navigation',
        title: t('navigation.heartbeat'),
        keywords: 'supervisor heartbeat schedule 监督者 智能心跳',
        icon: <HeartPulse aria-hidden="true" size={15} />,
        run: () => onNavigateView('heartbeat'),
      })
    }
    if (isApplicationOpenable(applicationSettings, 'remote-hosts')) {
      items.push({
        id: 'nav:remote-hosts',
        group: 'navigation',
        title: t('applications.remoteHosts'),
        keywords: 'ssh host remote agent 主机管理 远程',
        icon: <Server aria-hidden="true" size={15} />,
        run: () => onNavigateView('remote-hosts'),
      })
    }
    if (isApplicationOpenable(applicationSettings, 'device-sharing')) {
      items.push({
        id: 'nav:device-sharing',
        group: 'navigation',
        title: t('sharing.title'),
        keywords: 'share device persona shareserver 设备共享 数字分身',
        icon: <Network aria-hidden="true" size={15} />,
        run: () => onNavigateView('device-sharing'),
      })
    }
    if (isApplicationEnabled(applicationSettings, 'local-inference')) {
      items.push({
        id: 'nav:local-inference',
        group: 'navigation',
        title: t('localInference.title'),
        keywords: 'local inference ocr speech monitor 本机推理 监控',
        icon: <Gauge aria-hidden="true" size={15} />,
        run: onOpenLocalInference,
      })
    }
    items.push({
      id: 'nav:activity',
      group: 'navigation',
      title: t('navigation.activity'),
      keywords: 'activity history logs runs 运行记录 活动',
      icon: <Activity aria-hidden="true" size={15} />,
      run: () => onNavigateView('activity'),
    })

    const appCenterEntries: Array<{
      tab: ApplicationCenterTab
      title: string
      keywords: string
      icon: ReactNode
    }> = [
      {
        tab: 'builtin',
        title: t('applications.tabs.builtin'),
        keywords: 'application center apps builtin 应用中心 内置应用',
        icon: <Blocks aria-hidden="true" size={15} />,
      },
      {
        tab: 'connectors',
        title: t('applications.tabs.connectors'),
        keywords: 'connectors channels feishu wecom dingtalk weixin telegram obsidian 连接器 飞书 企业微信 钉钉 微信',
        icon: <Plug aria-hidden="true" size={15} />,
      },
      {
        tab: 'runtimes',
        title: t('applications.tabs.runtimes'),
        keywords: 'runtime opencode continue pi deepseek harness agent 运行时',
        icon: <Cpu aria-hidden="true" size={15} />,
      },
      {
        tab: 'skills',
        title: t('applications.tabs.skills'),
        keywords: 'skills 技能',
        icon: <Sparkles aria-hidden="true" size={15} />,
      },
      {
        tab: 'mcp',
        title: t('applications.tabs.mcp'),
        keywords: 'mcp tools computer use browser 电脑操作 工具',
        icon: <Wrench aria-hidden="true" size={15} />,
      },
    ]
    for (const entry of appCenterEntries) {
      items.push({
        id: `app-center:${entry.tab}`,
        group: 'applicationCenter',
        title: entry.title,
        subtitle: t('applications.title'),
        keywords: entry.keywords,
        icon: entry.icon,
        run: () => onOpenApplicationCenter(entry.tab),
      })
    }

    for (const category of getSettingsCategoryList()) {
      const Icon = category.icon
      const label = settingsCategories[category.id].label
      items.push({
        id: `settings:${category.id}`,
        group: 'settings',
        title: label,
        subtitle: tSettings(`categories.${category.translationKey}.navigationDescription`),
        keywords: `${category.id} settings 设置`,
        icon: <Icon aria-hidden="true" size={15} />,
        run: () => onOpenSettings(category.id),
      })
    }

    return items
  }, [
    activeConversationId,
    activeProjectId,
    applicationSettings,
    conversationColumnAvailable,
    conversations,
    currentTag,
    defaultTitle,
    onNavigateView,
    onNewConversation,
    onOpenApplicationCenter,
    onOpenConversationSearch,
    onOpenLocalInference,
    onOpenSettings,
    onSelectConversation,
    onSelectProject,
    onToggleSidebar,
    projectById,
    shortcutLabels.newConversation,
    shortcutLabels.openSettings,
    shortcutLabels.searchConversations,
    shortcutLabels.toggleSidebar,
    t,
    tSettings,
    tSettingsSections,
    tWorkspace,
    visibleProjects,
  ])

  const visibleGroups = useMemo(() => {
    const trimmed = query.trim().toLocaleLowerCase()
    const tokens = trimmed ? trimmed.split(/\s+/).filter(Boolean) : []
    const groupOrder: CommandGroupId[] = [
      'actions',
      'conversations',
      'projects',
      'navigation',
      'applicationCenter',
      'settings',
    ]
    const grouped: Array<{ id: CommandGroupId; label: string; items: CommandPaletteItem[] }> = []
    for (const groupId of groupOrder) {
      const groupLabel = groupLabels[groupId]
      const scored = allItems
        .filter((item) => item.group === groupId)
        .map((item, index) => ({ item, index, score: matchScore(item, tokens, groupLabel) }))
        .filter((entry) => entry.score > 0)
        .sort((left, right) => right.score - left.score || left.index - right.index)
        .map((entry) => entry.item)
      const limited = groupId === 'conversations'
        ? scored.slice(0, tokens.length > 0 ? filteredConversationLimit : defaultConversationLimit)
        : scored
      if (limited.length > 0) {
        grouped.push({ id: groupId, label: groupLabel, items: limited })
      }
    }
    return grouped
  }, [allItems, groupLabels, query])

  const flatItems = useMemo(
    () => visibleGroups.flatMap((group) => group.items),
    [visibleGroups],
  )
  const clampedActiveIndex = flatItems.length === 0 ? -1 : Math.min(activeIndex, flatItems.length - 1)
  const activeOption = clampedActiveIndex >= 0 ? flatItems[clampedActiveIndex] : undefined

  const execute = (item: CommandPaletteItem): void => {
    onClose()
    item.run()
  }

  useEffect(() => {
    if (clampedActiveIndex < 0) return
    optionRefs.current[clampedActiveIndex]?.scrollIntoView?.({ block: 'nearest' })
  }, [clampedActiveIndex])

  let optionCursor = 0
  return createPortal(
    <div
      className="command-palette-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        aria-labelledby={titleId}
        aria-modal="true"
        className="command-palette"
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onClose()
            return
          }
          trapTabFocus(event, dialogRef.current)
        }}
        ref={dialogRef}
        role="dialog"
      >
        <span className="sr-only" id={titleId}>{t('commandPalette.title')}</span>
        <div className="command-palette__header">
          <Search aria-hidden="true" className="command-palette__search-icon" size={16} />
          <input
            aria-activedescendant={activeOption ? `${listboxId}-${activeOption.id}` : undefined}
            aria-autocomplete="list"
            aria-controls={listboxId}
            aria-expanded="true"
            aria-label={t('commandPalette.title')}
            className="command-palette__input"
            onChange={(event) => {
              setQuery(event.target.value)
              setActiveIndex(0)
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return
              if (flatItems.length === 0) return
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setActiveIndex((current) => (current + 1) % flatItems.length)
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                setActiveIndex((current) => (current - 1 + flatItems.length) % flatItems.length)
              } else if (event.key === 'Home') {
                event.preventDefault()
                setActiveIndex(0)
              } else if (event.key === 'End') {
                event.preventDefault()
                setActiveIndex(flatItems.length - 1)
              } else if (event.key === 'Enter' && activeOption) {
                event.preventDefault()
                execute(activeOption)
              }
            }}
            placeholder={t('commandPalette.placeholder')}
            ref={inputRef}
            role="combobox"
            type="text"
            value={query}
          />
          {query && (
            <button
              aria-label={t('applications.clear')}
              className="icon-button"
              onClick={() => {
                setQuery('')
                setActiveIndex(0)
                inputRef.current?.focus()
              }}
              type="button"
            >
              <X aria-hidden="true" size={14} />
            </button>
          )}
        </div>
        <div
          aria-label={t('commandPalette.title')}
          className="command-palette__list"
          id={listboxId}
          role="listbox"
        >
          {visibleGroups.length === 0 ? (
            <p className="command-palette__empty">{t('commandPalette.empty')}</p>
          ) : visibleGroups.map((group) => (
            <div className="command-palette__group" key={group.id} role="group" aria-label={group.label}>
              <div className="command-palette__group-label">{group.label}</div>
              {group.items.map((item) => {
                const index = optionCursor++
                const selected = index === clampedActiveIndex
                return (
                  <button
                    aria-selected={selected}
                    className={
                      selected
                        ? 'command-palette__option command-palette__option--active'
                        : 'command-palette__option'
                    }
                    id={`${listboxId}-${item.id}`}
                    key={item.id}
                    onClick={() => execute(item)}
                    onMouseEnter={() => setActiveIndex(index)}
                    ref={(element) => { optionRefs.current[index] = element }}
                    role="option"
                    tabIndex={-1}
                    type="button"
                  >
                    <span className="command-palette__option-icon">{item.icon}</span>
                    <span className="command-palette__option-body">
                      <span className="command-palette__option-title">{item.title}</span>
                      {item.subtitle && (
                        <span className="command-palette__option-subtitle">{item.subtitle}</span>
                      )}
                    </span>
                    {item.badge && <span className="command-palette__badge">{item.badge}</span>}
                    {item.shortcut && <kbd className="command-palette__shortcut">{item.shortcut}</kbd>}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
        <div className="command-palette__footer" aria-hidden="true">
          <span>{t('commandPalette.hints.navigate')}</span>
          <span>{t('commandPalette.hints.select')}</span>
          <span>{t('commandPalette.hints.close')}</span>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function CommandPalette(props: CommandPaletteProps): React.JSX.Element | null {
  if (!props.open) return null
  return <CommandPaletteDialog {...props} />
}
