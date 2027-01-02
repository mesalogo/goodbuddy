import {
  Fragment,
  lazy,
  Suspense,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  Cpu,
  Gem,
  Headset,
  Network,
  HeartPulse,
  Library,
  Search,
  Server,
  Settings,
  Sparkles,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { InlineHelp } from './InlineHelp'
import {
  applicationDisplayOrder,
  defaultApplicationNavigation,
  isApplicationPinnable,
  isApplicationPinned,
  type ApplicationSettings,
  type ApplicationSettingsUpdate,
  type BuiltInApplicationId,
  type EditableApplicationId,
} from '../../shared/application-settings-contracts'
import {
  projectChannels,
  type AssistantProject,
  type ProjectChannel,
  type ProjectCreateInput,
} from '../../shared/assistant-contracts'
import { marketplaceRuntimeProviders, type MarketplaceRuntimeId } from '../../shared/marketplace-runtime-contracts'
import { connectorBuiltinMcpServerIds } from '../../shared/builtin-mcp-servers'
import { selectedVoiceProvider } from '../../shared/realtime-voice-contracts'
import type { AppNotificationInput } from './notifications'
import { useVoiceSettings } from './voice-settings-store'
import { activateModalFocus, trapTabFocus } from './dialog-focus'
import { PageHeader, PageTabs, SegmentedControl } from './WorkspacePrimitives'
import { ChannelIcon } from './ChannelIcon'
import { RuntimeBrandIcon } from './RuntimeBrandIcon'
import { SourceTag } from './SourceTag'
import { StoreArea } from './StoreArea'
import { UninstallRuntimeDialog } from './RuntimePackageCard'
import { runtimePackageNames, useRuntimePackages } from './runtime-packages'
import { useCapabilitySnapshot } from './capability-snapshot'
import { useMcpPackages } from './mcp-packages'
import { useSkillPackages } from './skill-packages'
import { useStoreCatalog } from './store-catalog'
import {
  agentRuntimeProviders,
  type AgentRuntimeProvider,
} from '../../shared/runtime-selection-contracts'
import './application-center.css'

// Message channel settings pull in QR rendering, so load them on demand.
/** Platforms with work tools first, then message-only platforms. */
const platformApplicationOrder: readonly ProjectChannel[] = ['feishu', 'wecom', 'dingtalk', 'weixin', 'telegram']

const PlatformApplicationRows = lazy(() =>
  import('./ChannelApplicationSettings').then((module) => ({ default: module.PlatformApplicationRows })),
)
const ChannelApplicationSettings = lazy(() =>
  import('./ChannelApplicationSettings').then((module) => ({ default: module.ChannelApplicationSettings })),
)
// Mount these tabs only once visited.
const SkillsSettingsSection = lazy(() =>
  import('./SkillsSettingsSection').then((module) => ({ default: module.SkillsSettingsSection })),
)
const AgentRuntimesSection = lazy(() =>
  import('./AgentRuntimesSection').then((module) => ({ default: module.AgentRuntimesSection })),
)
const AgentRuntimeSettings = lazy(() =>
  import('./AgentRuntimeSettings').then((module) => ({ default: module.AgentRuntimeSettings })),
)
const McpSettingsSection = lazy(() =>
  import('./McpSettingsSection').then((module) => ({ default: module.McpSettingsSection })),
)
const VoiceAssistantSettings = lazy(() =>
  import('./VoiceAssistantSettings').then((module) => ({ default: module.VoiceAssistantSettings })),
)

/** What can be installed, or what is already here and how it is set up. */
type StoreAreaId = 'store' | 'installed'

/** The two areas stay mounted, so skip an element whose area is hidden. */
const inVisibleArea = <T extends HTMLElement>(element: T | null): T | null =>
  element?.closest('[hidden]') ? null : element

export type ApplicationCenterTab = 'builtin' | 'connectors' | 'skills' | 'mcp' | 'runtimes'
/** Detail entry for one Agent Runtime's settings. */
type RuntimeDetailId = `runtime:${AgentRuntimeProvider}`
const runtimeDetailId = (provider: AgentRuntimeProvider): RuntimeDetailId => `runtime:${provider}`
const runtimeOfDetail = (id: string | undefined): AgentRuntimeProvider | undefined =>
  id?.startsWith('runtime:')
    ? (agentRuntimeProviders as readonly string[]).find((provider) => `runtime:${provider}` === id) as AgentRuntimeProvider | undefined
    : undefined

/** Only has settings: it is used from its own button, so it has no page to open or pin. */
const voiceAssistantId = 'voice-assistant'
type ListedApplicationId = BuiltInApplicationId | typeof voiceAssistantId
type ConfigurableApplicationId = EditableApplicationId | typeof voiceAssistantId
const listedApplications = (): readonly ListedApplicationId[] =>
  window.goodbuddy?.voiceAssistant && window.goodbuddy.realtimeVoice
    ? [...applicationDisplayOrder, voiceAssistantId]
    : applicationDisplayOrder

export type PlatformApplicationsProps = {
  projects: AssistantProject[]
  initialChannel?: ProjectChannel
  onNotify?: (notification: AppNotificationInput) => void
  onOpenChannel: (channel: ProjectChannel) => void
  onUpdateProject: (projectId: string, input: ProjectCreateInput) => Promise<AssistantProject>
}

export const applicationDefinitions = {
  'device-sharing': { icon: Network, title: 'sharing.title', enabled: 'deviceSharingEnabled' },
  'magic-notes': {
    icon: Sparkles,
    title: 'navigation.magicNotes',
    enabled: 'magicNotesEnabled',
  },
  knowledge: {
    icon: Library,
    title: 'navigation.knowledge',
  },
  heartbeat: {
    icon: HeartPulse,
    title: 'navigation.heartbeat',
    enabled: 'heartbeatEnabled',
  },
  'local-inference': {
    icon: Cpu,
    title: 'applications.localInference',
    enabled: 'localInferenceEnabled',
  },
  // Shares the remote projects switch: the backend gates hosts on it.
  'remote-hosts': {
    icon: Server,
    title: 'applications.remoteHosts',
    enabled: 'remoteProjectsEnabled',
  },
  [voiceAssistantId]: {
    icon: Headset,
    title: 'applications.voiceAssistant',
    enabled: 'voiceAssistantEnabled',
  },
} as const

export function isApplicationEnabled(
  settings: ApplicationSettings | undefined,
  id: ListedApplicationId,
): boolean {
  if (id === 'knowledge') return true
  if (id === 'device-sharing') return settings?.deviceSharingEnabled === true
  if (id === 'remote-hosts') return settings?.remoteProjectsEnabled === true
  if (id === 'heartbeat') return settings?.heartbeatEnabled === true
  return (
    settings !== undefined &&
    settings[applicationDefinitions[id].enabled] !== false
  )
}

// Hosts stays openable while remote capability is off: Agent packages can be
// prepared ahead of time, and the page offers the switch itself.
export function isApplicationOpenable(
  settings: ApplicationSettings | undefined,
  id: BuiltInApplicationId,
): boolean {
  return id === 'remote-hosts'
    ? settings !== undefined
    : isApplicationEnabled(settings, id)
}

export function ApplicationAvailability({
  enabled,
  children,
}: {
  enabled: boolean
  children: ReactNode
}): React.JSX.Element {
  const { t } = useTranslation('app')
  return (
    <div className="application-page">
      {!enabled && <div className="application-page-controls">
        <strong>{t('applications.disabledPage')}</strong>
      </div>}
      <div
        className="application-page-content"
        hidden={!enabled}
        inert={!enabled}
      >
        {children}
      </div>
    </div>
  )
}

export function ApplicationSettingsView({
  id,
  settings,
  pending,
  onUpdate,
}: {
  id: EditableApplicationId
  settings: ApplicationSettings
  pending: boolean
  onUpdate: (patch: ApplicationSettingsUpdate) => Promise<boolean>
}): React.JSX.Element {
  const { t } = useTranslation(['app', 'settingsSections'])
  const navigation =
    settings.applicationNavigation ?? defaultApplicationNavigation
  return (
    <div className="application-settings">
      <div className="application-settings__group">
        <label className="toggle-row">
          <input
            role="switch"
            type="checkbox"
            checked={isApplicationEnabled(settings, id)}
            disabled={pending}
            onChange={(event) =>
              void onUpdate({
                [applicationDefinitions[id].enabled]: event.target.checked,
              })
            }
          />
          <span>{t(id === 'remote-hosts' ? 'applications.remoteHostsEnable' : 'applications.enable')}</span>
        </label>
        {isApplicationPinnable(id) && (
          <div className="inline-help-label">
            <label className="toggle-row">
              <input
                role="switch"
                type="checkbox"
                checked={isApplicationPinned(navigation, id)}
                aria-describedby="application-pin-help"
                disabled={pending}
                onChange={(event) =>
                  void onUpdate({
                    applicationNavigation: {
                      ...navigation,
                      pinned: { ...navigation.pinned, [id]: event.target.checked },
                    },
                  })
                }
              />
              <span>{t('applications.pin')}</span>
            </label>
            <InlineHelp label={t('applications.pin')} id="application-pin-help">{t('applications.pinHelp')}</InlineHelp>
          </div>
        )}
        <p className="settings-notice">{t(id === 'device-sharing' ? 'applications.deviceSharingHelp' : id === 'remote-hosts' ? 'applications.remoteHostsHelp' : 'applications.disableHelp')}</p>
        {id === 'magic-notes' && (
          <label className="toggle-row">
            <input
              role="switch"
              type="checkbox"
              checked={settings.magicNotesShowIncompleteTodoCount}
              disabled={pending}
              onChange={(event) =>
                void onUpdate({
                  magicNotesShowIncompleteTodoCount: event.target.checked,
                })
              }
            />
            <span>
              {t('platformFeatures.magicNotes.showIncompleteTodoCount', {
                ns: 'settingsSections',
              })}
            </span>
          </label>
        )}
      </div>
      {id === 'magic-notes' && (
        <div className="application-settings__group">
          <div className="platform-feature-option application-settings__compact-option">
            <div className="application-settings__label-with-help">
              <label htmlFor="magic-note-canvas-page-count">{t('platformFeatures.magicNotes.canvasPageCount', { ns: 'settingsSections' })}</label>
              <InlineHelp label={t('platformFeatures.magicNotes.canvasPageCount', { ns: 'settingsSections' })}
                id="magic-note-canvas-page-count-help">
                {t('platformFeatures.magicNotes.canvasPageCountHelp', { ns: 'settingsSections' })}
              </InlineHelp>
            </div>
            <div className="field">
              <select id="magic-note-canvas-page-count" disabled={pending} value={settings.magicNoteCanvasPageCount ?? 1}
                aria-describedby="magic-note-canvas-page-count-help"
                onChange={event => void onUpdate({ magicNoteCanvasPageCount: Number(event.target.value) })}>
                {[1, 2, 3, 4, 5, 6, 7, 8].map(count => <option key={count} value={count}>{count}</option>)}
              </select>
            </div>
          </div>
          <div className="platform-feature-option">
            <span>
              {t('platformFeatures.magicNotes.commentMode', {
                ns: 'settingsSections',
              })}
            </span>
            <SegmentedControl
              ariaLabel={t('platformFeatures.magicNotes.commentModeAria', {
                ns: 'settingsSections',
              })}
              disabled={pending}
              value={settings.magicNoteCommentMode}
              onChange={(magicNoteCommentMode) =>
                void onUpdate({ magicNoteCommentMode })
              }
              options={[
                {
                  value: 'immediate',
                  label: t('platformFeatures.magicNotes.modes.immediate', {
                    ns: 'settingsSections',
                  }),
                },
                {
                  value: 'after-save-auto',
                  label: t('platformFeatures.magicNotes.modes.afterSaveAuto', {
                    ns: 'settingsSections',
                  }),
                },
                {
                  value: 'after-save-manual',
                  label: t(
                    'platformFeatures.magicNotes.modes.afterSaveManual',
                    { ns: 'settingsSections' },
                  ),
                },
              ]}
            />
          </div>
          <div className="platform-feature-option">
            <span>
              {t('platformFeatures.magicNotes.commentFormat', {
                ns: 'settingsSections',
              })}
            </span>
            <SegmentedControl
              ariaLabel={t('platformFeatures.magicNotes.commentFormatAria', {
                ns: 'settingsSections',
              })}
              disabled={pending}
              value={settings.magicNoteCommentFormat}
              onChange={(magicNoteCommentFormat) =>
                void onUpdate({ magicNoteCommentFormat })
              }
              options={[
                {
                  value: 'combined',
                  label: t('platformFeatures.magicNotes.formats.combined', {
                    ns: 'settingsSections',
                  }),
                },
                {
                  value: 'narrative',
                  label: t('platformFeatures.magicNotes.formats.narrative', {
                    ns: 'settingsSections',
                  }),
                },
                {
                  value: 'structured',
                  label: t('platformFeatures.magicNotes.formats.structured', {
                    ns: 'settingsSections',
                  }),
                },
              ]}
            />
          </div>
        </div>
      )}
    </div>
  )
}

export function ApplicationCenter({
  settings,
  pending,
  locked = false,
  error,
  onClose,
  onOpen,
  onUpdate,
  onRetry,
  platform,
  capabilities,
  initialTab,
  initialRuntime,
  initialSettings = false,
  onNotify,
  onVoiceProjectUpdated,
}: {
  settings?: ApplicationSettings
  pending: boolean
  locked?: boolean
  error?: string
  onClose: () => void
  onOpen: (id: BuiltInApplicationId) => void
  onUpdate: (patch: ApplicationSettingsUpdate) => Promise<boolean>
  onRetry: () => void
  platform?: PlatformApplicationsProps
  /** Enables the Store area and the Skills, MCP and Runtime tabs. */
  capabilities?: { magicNotesEnabled: boolean; onOpenImageModelSettings: () => void }
  initialTab?: ApplicationCenterTab
  /** Opens this Runtime's settings directly (Runtime picker, menu shortcuts). */
  initialRuntime?: AgentRuntimeProvider
  /** Opens the settings view directly (Apps menu gear), starting with the first app. */
  initialSettings?: boolean
  onNotify?: (notification: AppNotificationInput) => void
  /** The voice assistant's own project was created or changed. */
  onVoiceProjectUpdated?: (project: AssistantProject) => void
}): React.JSX.Element {
  const { t } = useTranslation(['app', 'integrations'])
  const notify = onNotify ?? platform?.onNotify
  const voice = useVoiceSettings()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<ConfigurableApplicationId | ProjectChannel | 'obsidian' | RuntimeDetailId | undefined>(
    () => platform?.initialChannel
      ?? (capabilities && initialRuntime ? runtimeDetailId(initialRuntime) : undefined)
      ?? (initialSettings ? applicationDisplayOrder.find((id): id is EditableApplicationId => id !== 'knowledge') : undefined),
  )
  const availableTabs = useMemo<ApplicationCenterTab[]>(() => [
    'builtin',
    ...(platform || capabilities ? ['connectors' as const] : []),
    ...(capabilities ? ['skills' as const, 'mcp' as const, 'runtimes' as const] : []),
  ], [platform, capabilities])
  const [area, setArea] = useState<StoreAreaId>('installed')
  const currentArea = capabilities ? area : 'installed'
  const [activeTab, setActiveTab] = useState<ApplicationCenterTab>(() =>
    platform?.initialChannel ? 'connectors' : capabilities && initialRuntime ? 'runtimes' : initialTab ?? 'builtin')
  const currentTab = availableTabs.includes(activeTab) ? activeTab : 'builtin'
  // Keep a visited capability tab mounted so switching tabs keeps its drafts and snapshot.
  const [visitedTabs, setVisitedTabs] = useState<ReadonlySet<ApplicationCenterTab>>(
    () => new Set([currentTab]),
  )
  const selectTab = (tab: ApplicationCenterTab): void => {
    setActiveTab(tab)
    setVisitedTabs((current) => current.has(tab) ? current : new Set([...current, tab]))
  }
  const store = useStoreCatalog(capabilities !== undefined && isApplicationEnabled(settings, 'device-sharing'))
  const runtimes = useRuntimePackages(store.catalog?.offers, store.status === 'loading', notify)
  const installed = useCapabilitySnapshot(
    capabilities !== undefined && (store.status !== 'disabled' || visitedTabs.has('skills') || visitedTabs.has('mcp')),
  )
  const skills = useSkillPackages(installed, store.catalog?.skills, store.status === 'loading', notify)
  const mcp = useMcpPackages(installed, store.catalog, store.status === 'loading', notify)
  /** The installed item that gets focus once its tab shows it. */
  const [focused, setFocused] = useState<{ tab: 'skills' | 'mcp'; id: string }>()
  const openInstalled = (tab: 'skills' | 'mcp', id: string): void => {
    setArea('installed')
    selectTab(tab)
    setFocused({ tab, id })
  }
  const [importMenuOpen, setImportMenuOpen] = useState(false)
  const importSkill = async (kind: 'directory' | 'zip'): Promise<void> => {
    setImportMenuOpen(false)
    if (!window.goodbuddy?.capabilities) return
    await window.goodbuddy.capabilities.importSkill(kind)
    installed.reload()
    setArea('installed')
    selectTab('skills')
  }
  const importRuntime = async (runtimeId: MarketplaceRuntimeId): Promise<void> => {
    setImportMenuOpen(false)
    if (!window.goodbuddy?.marketplaceRuntimes) return
    if (await window.goodbuddy.marketplaceRuntimes.importPackage({ runtimeId })) {
      await installed.reload()
      setArea('installed')
      selectTab('runtimes')
    }
  }
  const openMcpAdd = (): void => {
    setImportMenuOpen(false)
    setArea('installed')
    selectTab('mcp')
  }
  const openStoreSettings = (): void => {
    setImportMenuOpen(false)
    setSelected('device-sharing')
  }
  const refreshStore = (): void => {
    store.reload()
    installed.reload()
  }
  const updateCount = skills.updateCount + runtimes.packages.filter(({ plan }) => plan.action === 'update').length
  const openRuntimeSettings = (runtimeId: MarketplaceRuntimeId): void =>
    setSelected(runtimeDetailId(marketplaceRuntimeProviders[runtimeId]))
  const searchable = currentTab === 'builtin' || currentTab === 'connectors'
  const selectedRuntime = runtimeOfDetail(selected)
  const selectedChannel = selected && (projectChannels as readonly string[]).includes(selected)
    ? selected as ProjectChannel
    : undefined
  const selectedApplication = selectedChannel || selected === 'obsidian' || selectedRuntime
    ? undefined
    : selected as ConfigurableApplicationId | undefined
  const dialog = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  useLayoutEffect(
    () => activateModalFocus(() => inVisibleArea(search.current) ?? close.current),
    [],
  )
  const inDetail = selected !== undefined
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0
    // Runtimes sit at the end of the list; keep the selected entry visible.
    if (selected) document.getElementById(`application-settings-tab-${selected}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [selected])
  useLayoutEffect(() => {
    // Only the application lists have a search field.
    ;((inDetail ? undefined : inVisibleArea(search.current)) ?? close.current)?.focus()
  }, [inDetail])
  const navigation =
    settings?.applicationNavigation ?? defaultApplicationNavigation
  const editingDisabled = pending || locked
  const results = useMemo(
    () =>
      listedApplications().filter((id) =>
        `${t(applicationDefinitions[id].title)} ${t(`applications.descriptions.${id}`)}`
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()),
      ),
    [query, t],
  )
  const platformResults = useMemo(
    () =>
      platform
        ? platformApplicationOrder.filter((channel) =>
            `${t(`channels.tabs.${channel}`, { ns: 'integrations' })} ${t(`applications.descriptions.${channel}`)}`
              .toLocaleLowerCase()
              .includes(query.trim().toLocaleLowerCase()),
          )
        : [],
    [platform, query, t],
  )
  // Local app connectors use compact cards and the shared settings detail.
  const localConnectorVisible = capabilities !== undefined &&
    `Obsidian ${t('applications.descriptions.obsidian')}`
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase())
  const channelProjectIds = useMemo(
    () => new Set(platform?.projects.flatMap((project) =>
      project.kind === 'channel' && project.channel ? [project.channel] : []) ?? []),
    [platform?.projects],
  )
  const setPinned = (id: BuiltInApplicationId, pinned: boolean): void => {
    void onUpdate({ applicationNavigation: { ...navigation, pinned: { ...navigation.pinned, [id]: pinned } } })
  }
  const setEnabled = (id: ConfigurableApplicationId, enabled: boolean): void => {
    void onUpdate({ [applicationDefinitions[id].enabled]: enabled }).then((saved) => {
      // Without an address no icon appears, so the switch alone would seem to do nothing.
      const selected = voice && selectedVoiceProvider(voice)
      const address = selected ? ('gatewayUrl' in selected ? selected.gatewayUrl : selected.realtimeUrl) : ''
      if (saved && enabled && id === voiceAssistantId && voice && address === '') {
        notify?.({ tone: 'info', message: t('voiceSession.addressNeeded') })
      }
    })
  }
  // Settings detail mirrors the system settings dialog: every configurable
  // app in a vertical tab list, the selected app's settings on the right.
  const detailTabs: {
    id: ConfigurableApplicationId | ProjectChannel | 'obsidian' | RuntimeDetailId
    label: string
    group: 'work' | 'local' | 'platform' | 'runtime'
  }[] = [
    ...listedApplications()
      .filter((id): id is ConfigurableApplicationId => id !== 'knowledge')
      .map((id) => ({ id, label: t(applicationDefinitions[id].title), group: 'work' as const })),
    ...(capabilities ? [{ id: 'obsidian' as const, label: 'Obsidian', group: 'local' as const }] : []),
    ...(platform
      ? platformApplicationOrder.map((channel) => ({
          id: channel,
          label: t(`channels.tabs.${channel}`, { ns: 'integrations' }),
          group: 'platform' as const,
        }))
      : []),
    ...(capabilities
      ? agentRuntimeProviders.map((provider) => ({
          id: runtimeDetailId(provider),
          label: t(`runtimeSelection.providers.${provider}`),
          group: 'runtime' as const,
        }))
      : []),
  ]
  const selectedTitle = selected === 'obsidian' ? 'Obsidian' : selectedRuntime
    ? t(`runtimeSelection.providers.${selectedRuntime}`)
    : selectedChannel
      ? t(`channels.tabs.${selectedChannel}`, { ns: 'integrations' })
      : selectedApplication
        ? t(applicationDefinitions[selectedApplication].title)
        : ''
  const selectedDescription = selectedRuntime
    ? t(`applications.runtimes.descriptions.${selectedRuntime}`)
    : selected ? t(`applications.descriptions.${selected}`) : ''
  return createPortal(
    <div className="settings-backdrop" role="presentation">
      <section
        className={`settings-panel application-center${selected ? ' application-center--detail' : ''}${!selected && (currentArea === 'store' || availableTabs.length > 1) ? ' application-center--tabbed' : ''}${!selected && capabilities ? ' application-center--capabilities' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={selected ? 'application-settings-title' : 'application-center-title'}
        id="application-center"
        ref={dialog}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
          trapTabFocus(event, dialog.current)
        }}
      >
        <div className="settings-panel__header">
          {selected && (
            <button
              type="button"
              className="icon-button"
              aria-label={t('applications.back')}
              title={t('applications.back')}
              onClick={() => setSelected(undefined)}
            >
              <ArrowLeft size={19} aria-hidden="true" />
            </button>
          )}
          <PageHeader
            headingId="application-center-title"
            title={t(selected ? 'applications.settingsTitle' : 'applications.title')}
            description={selected ? undefined : t('applications.description')}
            actions={
              <>
                {!selected && capabilities && (
                  <PageTabs
                    ariaLabel={t('applications.areas.ariaLabel')}
                    idPrefix="application-center-area"
                    onChange={(next) => {
                      setImportMenuOpen(false)
                      setArea(next)
                    }}
                    tabs={[
                      {
                        id: 'installed',
                        label: t('applications.areas.installed'),
                        count: updateCount,
                        countLabel: t('applications.areas.updates', { count: updateCount }),
                      },
                      { id: 'store', label: t('applications.areas.store') },
                    ]}
                    value={area}
                    variant="underline"
                  />
                )}
                {!selected && capabilities && (
                  <div className="application-center__header-actions">
                    <button type="button" className="secondary-button" onClick={() => setImportMenuOpen((open) => !open)} aria-expanded={importMenuOpen}>
                      {t('applications.import')}
                    </button>
                    {importMenuOpen && (
                      <div className="application-center__import-menu" role="menu">
                        <button type="button" role="menuitem" onClick={() => void importSkill('zip')}>{t('applications.importSkillZip')}</button>
                        <button type="button" role="menuitem" onClick={() => void importSkill('directory')}>{t('applications.importSkillDirectory')}</button>
                        <button type="button" role="menuitem" onClick={() => void importRuntime('pi')}>{t('applications.importRuntime', { name: 'Pi' })}</button>
                        <button type="button" role="menuitem" onClick={() => void importRuntime('dsh')}>{t('applications.importRuntime', { name: 'DeepSeek Harness' })}</button>
                        <button type="button" role="menuitem" onClick={openMcpAdd}>{t('applications.addMcp')}</button>
                      </div>
                    )}
                    <button type="button" className="secondary-button" onClick={openStoreSettings}>{t('applications.settingsShort')}</button>
                  </div>
                )}
                <button
                  ref={close}
                  type="button"
                  className="icon-button"
                  aria-label={t('applications.close')}
                  title={t('applications.close')}
                  onClick={onClose}
                >
                  <X size={19} />
                </button>
              </>
            }
          />
        </div>
        {selected ? (
          <div className="settings-panel__body application-center__detail" aria-busy={pending}>
            <nav
              aria-label={t('applications.settingsTabs')}
              aria-orientation="vertical"
              className="settings-tabs"
              role="tablist"
            >
              {detailTabs.map((tab, index) => {
                const Icon = tab.group === 'work'
                  ? applicationDefinitions[tab.id as ConfigurableApplicationId].icon
                  : tab.group === 'local' ? Gem : undefined
                const runtime = runtimeOfDetail(tab.id)
                return (
                  <Fragment key={tab.id}>
                    {detailTabs[index - 1]?.group !== tab.group && (
                      <span className="settings-tabs__group-label" aria-hidden="true">
                        {t(
                          tab.group === 'work' ? 'applications.workGroup'
                            : tab.group === 'local' ? 'applications.localConnectorGroup'
                              : tab.group === 'runtime' ? 'applications.tabs.runtimes'
                                : 'applications.platformGroup',
                        )}
                      </span>
                    )}
                    <button
                      aria-controls="application-settings-panel"
                      aria-selected={selected === tab.id}
                      id={`application-settings-tab-${tab.id}`}
                      onClick={() => setSelected(tab.id)}
                      onKeyDown={(event) => {
                        const next = event.key === 'ArrowDown' ? index + 1
                          : event.key === 'ArrowUp' ? index - 1
                          : event.key === 'Home' ? 0
                          : event.key === 'End' ? detailTabs.length - 1 : undefined
                        if (next === undefined) return
                        event.preventDefault()
                        const target = detailTabs[(next + detailTabs.length) % detailTabs.length]!
                        setSelected(target.id)
                        document.getElementById(`application-settings-tab-${target.id}`)?.focus()
                      }}
                      role="tab"
                      tabIndex={selected === tab.id ? 0 : -1}
                      type="button"
                    >
                      {Icon
                        ? <Icon aria-hidden="true" size={16} strokeWidth={1.8} />
                        : runtime
                          ? <RuntimeBrandIcon provider={runtime} />
                          : <ChannelIcon channel={tab.id as ProjectChannel} size={16} />}
                      <strong>{tab.label}</strong>
                    </button>
                  </Fragment>
                )
              })}
            </nav>
            <div
              ref={body}
              aria-labelledby={`application-settings-tab-${selected}`}
              className="settings-panel__content application-center__detail-content"
              id="application-settings-panel"
              role="tabpanel"
            >
              <header className="settings-category-header">
                <div className="settings-category-header__content">
                  <h2 id="application-settings-title">{selectedTitle}</h2>
                  <p>{selectedDescription}</p>
                </div>
              </header>
              {error && !selectedRuntime && (
                <div role="alert" className="settings-warning">
                  {error}{' '}
                  <button type="button" className="secondary-button" disabled={pending} onClick={onRetry}>
                    {t('applications.retry')}
                  </button>
                </div>
              )}
              {selectedRuntime && capabilities ? (
                <Suspense fallback={<p role="status">{t('route.loading')}</p>}>
                  <AgentRuntimeSettings
                    key={selectedRuntime}
                    provider={selectedRuntime}
                    onNotify={notify}
                    onOpenModelSettings={capabilities.onOpenImageModelSettings}
                  />
                </Suspense>
              ) : selected === 'obsidian' && capabilities ? (
                <Suspense fallback={<p role="status">{t('route.loading')}</p>}>
                  <McpSettingsSection
                    connectorServerIds={connectorBuiltinMcpServerIds}
                    magicNotesEnabled={capabilities.magicNotesEnabled}
                    onOpenImageModelSettings={capabilities.onOpenImageModelSettings}
                  />
                </Suspense>
              ) : selectedChannel && platform ? (
                <Suspense fallback={<p role="status">{t('route.loading')}</p>}>
                  <ChannelApplicationSettings
                    key={selectedChannel}
                    channel={selectedChannel}
                    onNotify={platform.onNotify}
                    onUpdateProject={platform.onUpdateProject}
                    projectList={platform.projects}
                  />
                </Suspense>
              ) : !settings ? (
                <p role="status">{t('route.loading')}</p>
              ) : selectedApplication === voiceAssistantId ? (
                <Suspense fallback={<p role="status">{t('route.loading')}</p>}>
                  <VoiceAssistantSettings
                    onManageMcp={capabilities && (() => {
                      setArea('installed')
                      selectTab('mcp')
                      setSelected(undefined)
                    })}
                    onProjectUpdated={onVoiceProjectUpdated}
                    onUpdate={onUpdate}
                    pending={editingDisabled}
                    settings={settings}
                  />
                </Suspense>
              ) : selectedApplication ? (
                <ApplicationSettingsView
                  id={selectedApplication}
                  settings={settings}
                  pending={editingDisabled}
                  onUpdate={onUpdate}
                />
              ) : null}
            </div>
          </div>
        ) : (
        <>
        {capabilities && (
          <div
            aria-labelledby="application-center-area-tab-store"
            className="application-center__area"
            hidden={currentArea !== 'store'}
            id="application-center-area-panel-store"
            role="tabpanel"
          >
            <StoreArea
              store={{ ...store, reload: refreshStore }}
              runtimes={runtimes}
              skills={skills}
              mcp={mcp}
              onOpenRuntimeSettings={openRuntimeSettings}
              onOpenSkillSettings={(skillId) => openInstalled('skills', skillId)}
              onOpenMcpSettings={(serverId) => openInstalled('mcp', serverId)}
              onEnableSharing={() => setSelected('device-sharing')}
              onOpenSharing={() => onOpen('device-sharing')}
            />
          </div>
        )}
        <div
          aria-labelledby={capabilities ? 'application-center-area-tab-installed' : undefined}
          className="application-center__area"
          hidden={currentArea !== 'installed'}
          id="application-center-area-panel-installed"
          role={capabilities ? 'tabpanel' : undefined}
        >
        {availableTabs.length > 1 && (
          <div className="application-center__tabs">
            <PageTabs
              ariaLabel={t('applications.tabs.ariaLabel')}
              idPrefix="application-center"
              onChange={selectTab}
              tabs={availableTabs.map((tab) => ({ id: tab, label: t(`applications.tabs.${tab}`) }))}
              value={currentTab}
              variant="underline"
            />
          </div>
        )}
        <div ref={body} className="application-center__body" aria-busy={pending}>
          {error && (
            <div role="alert" className="settings-warning">
              {error}{' '}
              <button
                type="button"
                className="secondary-button"
                disabled={pending}
                onClick={onRetry}
              >
                {t('applications.retry')}
              </button>
            </div>
          )}
          {searchable && !settings ? (
            <p role="status">{t('route.loading')}</p>
          ) : searchable ? (
            <div
              aria-labelledby={availableTabs.length > 1 ? `application-center-tab-${currentTab}` : undefined}
              className="application-center__panel"
              id={`application-center-panel-${currentTab}`}
              role={availableTabs.length > 1 ? 'tabpanel' : undefined}
            >
              <label className="application-center__search">
                <Search size={16} aria-hidden="true" />
                <input
                  ref={search}
                  type="search"
                  value={query}
                  placeholder={t(currentTab === 'connectors' ? 'applications.searchConnectors' : 'applications.search')}
                  aria-label={t(currentTab === 'connectors' ? 'applications.searchConnectors' : 'applications.search')}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              {(currentTab === 'builtin' ? results.length === 0 : platformResults.length === 0 && !localConnectorVisible) && (
                <div>
                  <p>{t('applications.noResults')}</p>
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={() => setQuery('')}
                  >
                    {t('applications.clear')}
                  </button>
                </div>
              )}
              {currentTab === 'builtin' && results.length > 0 && (
              <section className="application-center__group" aria-labelledby="application-center-builtin-heading">
              {/* The tab already names this group; keep the heading for the region only. */}
              <h2 id="application-center-builtin-heading" className={availableTabs.length > 1 ? 'sr-only' : undefined}>{t('applications.builtinGroup')}</h2>
              <div className="application-center__cards">{results.map((id) => {
                const definition = applicationDefinitions[id]
                const Icon = definition.icon
                const enabled = isApplicationEnabled(settings, id)
                const title = t(definition.title)
                return (
                  <article className={`application-card${enabled ? '' : ' application-card--off'}`} key={id}>
                    <div className="application-card__body">
                      <span className="application-card__icon"><Icon size={20} aria-hidden="true" /></span>
                      <div className="application-card__copy">
                        <div className="application-card__title">
                          <strong>{title}</strong>
                          <SourceTag source="builtin" />
                        </div>
                        <p>{t(`applications.descriptions.${id}`)}</p>
                      </div>
                    </div>
                    <footer className="application-card__footer">
                      {id !== 'knowledge' && (
                        <label className="toggle-row application-card__switch">
                          <input
                            role="switch"
                            type="checkbox"
                            checked={enabled}
                            disabled={editingDisabled}
                            aria-label={t('applications.enableNamed', { name: title })}
                            onChange={(event) => setEnabled(id, event.target.checked)}
                          />
                          <span>{t('applications.enableShort')}</span>
                        </label>
                      )}
                      {id !== voiceAssistantId && isApplicationPinnable(id) && (
                        <label className="toggle-row application-card__switch" title={t('applications.pinHelp')}>
                          <input
                            role="switch"
                            type="checkbox"
                            checked={isApplicationPinned(navigation, id)}
                            disabled={editingDisabled}
                            aria-label={t('applications.pinNamed', { name: title })}
                            onChange={(event) => setPinned(id, event.target.checked)}
                          />
                          <span>{t('applications.pinShort')}</span>
                        </label>
                      )}
                      <span className="application-card__spacer" />
                      {id !== voiceAssistantId && (
                        <button
                          className="secondary-button application-card__open"
                          type="button"
                          disabled={!isApplicationOpenable(settings, id)}
                          aria-label={t('applications.openNamed', { name: title })}
                          onClick={() => onOpen(id)}
                        >
                          {t('applications.open')}
                        </button>
                      )}
                      {id !== 'knowledge' && (
                        <button
                          className="icon-button"
                          type="button"
                          title={t('applications.settings')}
                          aria-label={`${title} ${t('applications.settings')}`}
                          onClick={() => setSelected(id)}
                        >
                          <Settings size={16} aria-hidden="true" />
                        </button>
                      )}
                    </footer>
                  </article>
                )
              })}</div>
              </section>
              )}
              {currentTab === 'connectors' && capabilities && localConnectorVisible && (
                <section
                  className="application-center__group"
                  aria-labelledby="application-center-local-heading"
                >
                  <h2 id="application-center-local-heading">{t('applications.localConnectorGroup')}</h2>
                  <Suspense fallback={<p role="status">{t('route.loading')}</p>}>
                    <McpSettingsSection
                      connectorServerIds={connectorBuiltinMcpServerIds}
                      onOpenConnectorSettings={() => setSelected('obsidian')}
                      magicNotesEnabled={capabilities.magicNotesEnabled}
                      onOpenImageModelSettings={capabilities.onOpenImageModelSettings}
                    />
                  </Suspense>
                </section>
              )}
              {currentTab === 'connectors' && platform && platformResults.length > 0 && (
                <section
                  className="application-center__group"
                  aria-labelledby="application-center-platform-heading"
                >
                  <h2 id="application-center-platform-heading">{t('applications.platformGroup')}</h2>
                  <div className="application-center__cards">
                    <Suspense fallback={<p role="status">{t('route.loading')}</p>}>
                      <PlatformApplicationRows
                        channels={platformResults}
                        canOpen={(channel) => channelProjectIds.has(channel)}
                        onOpen={platform.onOpenChannel}
                        onSettings={setSelected}
                      />
                    </Suspense>
                  </div>
                </section>
              )}
            </div>
          ) : null}
          {capabilities && (['skills', 'mcp', 'runtimes'] as const).map((tab) => visitedTabs.has(tab) && (
            <section
              aria-labelledby={`application-center-tab-${tab}`}
              className="application-center__panel application-center__capability-panel"
              hidden={currentTab !== tab}
              id={`application-center-panel-${tab}`}
              key={tab}
              role="tabpanel"
            >
              <p className="application-center__panel-description">
                {t(`applications.tabDescriptions.${tab}`)}
              </p>
              <Suspense fallback={<p role="status">{t('route.loading')}</p>}>
                {tab === 'skills' ? (
                  <SkillsSettingsSection
                    skills={skills}
                    focusedSkill={focused?.tab === 'skills' ? focused.id : undefined}
                    onFocused={() => setFocused(undefined)}
                  />
                ) : tab === 'runtimes' ? (
                  <AgentRuntimesSection
                    runtimes={runtimes}
                    onNotify={notify}
                    onOpenSettings={(provider) => setSelected(runtimeDetailId(provider))}
                  />
                ) : (
                  <McpSettingsSection
                    capabilities={installed}
                    focusedServer={focused?.tab === 'mcp' ? focused.id : undefined}
                    onFocused={() => setFocused(undefined)}
                    magicNotesEnabled={capabilities.magicNotesEnabled}
                    onOpenImageModelSettings={capabilities.onOpenImageModelSettings}
                  />
                )}
              </Suspense>
            </section>
          ))}
        </div>
        </div>
        </>
        )}
        {runtimes.uninstalling && (
          <UninstallRuntimeDialog
            name={runtimePackageNames[runtimes.uninstalling]}
            onCancel={() => runtimes.setUninstalling(undefined)}
            onConfirm={() => void runtimes.run(runtimes.uninstalling!, 'uninstall')}
          />
        )}
      </section>
    </div>,
    document.body,
  )
}
