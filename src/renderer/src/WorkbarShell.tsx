import {
  ChevronLeft,
  ChevronRight,
  X
} from 'lucide-react'
import {
  Activity,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { WorkbarAppIcon } from './WorkbarAppIcon'
import './workbar-catalog.css'
import {
  WORKBAR_APP_DEFINITIONS,
  orderWorkbarInstances,
  type WorkbarAppDefinition,
  type WorkbarAppId,
  type WorkbarTabInstance,
  type WorkbarTargetRef
} from '../../shared/workbar-contracts'

const DEFAULT_INSTANCE_IDS = {
  tasks: '10000000-0000-4000-8000-000000000001',
  workspace: '10000000-0000-4000-8000-000000000002',
  browser: '10000000-0000-4000-8000-000000000003'
} as const

export const DEFAULT_WORKBAR_INSTANCES: readonly WorkbarTabInstance[] =
  WORKBAR_APP_DEFINITIONS.filter(
    (definition) => definition.defaultOpen
  ).map((definition) => ({
    id: DEFAULT_INSTANCE_IDS[definition.id],
    appId: definition.id,
    title: definition.label
  }))

export type WorkbarInstanceCreateRequest = {
  appId: WorkbarAppId
  insertAfterInstanceId: string | null
  targetRef?: WorkbarTargetRef
}

export type WorkbarShellProps = {
  instances: readonly WorkbarTabInstance[]
  activeInstanceId: string | null
  renderPanel: (instance: WorkbarTabInstance) => ReactNode
  renderTabAdornment?: (instance: WorkbarTabInstance) => ReactNode
  onActiveInstanceChange: (instanceId: string | null) => void
  onCreateInstance: (request: WorkbarInstanceCreateRequest) => void
  onCloseInstance: (
    instance: WorkbarTabInstance
  ) => boolean | void | Promise<boolean | void>
  onResolveTerminalTarget: () =>
    | WorkbarTargetRef
    | Promise<WorkbarTargetRef>
  appDefinitions?: readonly WorkbarAppDefinition[]
  onResolveUnavailableApp?: (definition: WorkbarAppDefinition) => void
  className?: string
  /** Takes in the tab row when the workbar shares a cell with a conversation. */
  tabContainer?: HTMLElement
  /** With `tabContainer`: the conversation is in front, so no tab is selected. */
  collapsed?: boolean
  onCollapsedChange?: (collapsed: boolean) => void
  /** Leaves tabs out of the row; their panels stay mounted. */
  isTabVisible?: (instance: WorkbarTabInstance) => boolean
}

type WorkbarPanelProps = {
  instance: WorkbarTabInstance
  renderPanel: (instance: WorkbarTabInstance) => ReactNode
}

function WorkbarPanel({ instance, renderPanel }: WorkbarPanelProps): React.JSX.Element {
  return <>{renderPanel(instance)}</>
}

function joinClassNames(...values: (string | false | undefined)[]): string {
  return values.filter(Boolean).join(' ')
}

function adjacentIndex(
  key: string,
  currentIndex: number,
  itemCount: number
): number | undefined {
  if (key === 'Home') {
    return 0
  }
  if (key === 'End') {
    return itemCount - 1
  }
  if (key === 'ArrowRight') {
    return (currentIndex + 1) % itemCount
  }
  if (key === 'ArrowLeft') {
    return (currentIndex - 1 + itemCount) % itemCount
  }
  return undefined
}

export function WorkbarShell({
  activeInstanceId,
  appDefinitions = WORKBAR_APP_DEFINITIONS,
  className,
  collapsed = false,
  instances: unorderedInstances,
  isTabVisible,
  onActiveInstanceChange,
  onCloseInstance,
  onCollapsedChange,
  onCreateInstance,
  onResolveUnavailableApp,
  onResolveTerminalTarget,
  renderPanel,
  renderTabAdornment,
  tabContainer
}: WorkbarShellProps): React.JSX.Element {
  const instances = orderWorkbarInstances(unorderedInstances)
  const tabInstances = isTabVisible
    ? instances.filter((instance) => isTabVisible(instance) || (!collapsed && instance.id === activeInstanceId))
    : instances
  const { t } = useTranslation('workspace')
  const idPrefix = useId()
  const addButtonRef = useRef<HTMLButtonElement>(null)
  const tabRowRef = useRef<HTMLDivElement>(null)
  const tabScrollRef = useRef<HTMLDivElement>(null)
  const tabListRef = useRef<HTMLDivElement>(null)
  const [tabOverflow, setTabOverflow] = useState({
    visible: false,
    left: false,
    right: false
  })
  const catalogRef = useRef<HTMLDivElement>(null)
  const returnInstanceIdRef = useRef<string | null>(null)
  const pendingTabFocusRef = useRef<string | null | undefined>(undefined)
  const currentActiveRef = useRef(activeInstanceId)
  const currentInstancesRef = useRef(tabInstances)
  useEffect(() => {
    currentActiveRef.current = activeInstanceId
    currentInstancesRef.current = tabInstances
  }, [activeInstanceId, tabInstances])
  const focusCreatedInstanceRef = useRef(false)
  const [catalogOpen, setCatalogOpen] = useState(false)
  // Set while the catalog was opened from a collapsed workbar, to return there on cancel.
  const catalogExpandedRef = useRef(false)
  if (collapsed && catalogOpen) setCatalogOpen(false)
  const [creatingAppId, setCreatingAppId] =
    useState<WorkbarAppId | null>(null)
  const [targetError, setTargetError] = useState<string | null>(null)

  const activeInstance =
    instances.find((instance) => instance.id === activeInstanceId) ??
    null

  const tabId = useCallback(
    (instanceId: string): string =>
      `${idPrefix}-tab-${instanceId}`,
    [idPrefix]
  )
  const panelId = (instanceId: string): string =>
    `${idPrefix}-panel-${instanceId}`

  const updateTabOverflow = useCallback(() => {
    const row = tabRowRef.current
    const scroll = tabScrollRef.current
    const list = tabListRef.current
    if (!row || !scroll || !list) return
    const style = getComputedStyle(row)
    // Measure without the arrows so their appearance cannot sustain overflow.
    const available = row.clientWidth -
      (parseFloat(style.paddingLeft) || 0) -
      (parseFloat(style.paddingRight) || 0)
    const next = {
      visible: list.scrollWidth > available + 1,
      left: scroll.scrollLeft > 1,
      right: scroll.scrollLeft + scroll.clientWidth < scroll.scrollWidth - 1
    }
    setTabOverflow((current) =>
      current.visible === next.visible && current.left === next.left &&
      current.right === next.right ? current : next
    )
  }, [])

  useEffect(() => {
    const observer = new ResizeObserver(updateTabOverflow)
    for (const element of [tabRowRef.current, tabScrollRef.current, tabListRef.current]) {
      if (element) observer.observe(element)
    }
    updateTabOverflow()
    return () => observer.disconnect()
  }, [tabContainer, updateTabOverflow])

  useEffect(() => {
    const scroll = tabScrollRef.current
    const tab = activeInstanceId && !catalogOpen
      ? document.getElementById(tabId(activeInstanceId))?.parentElement
      : null
    if (scroll && tab) {
      const viewport = scroll.getBoundingClientRect()
      const bounds = tab.getBoundingClientRect()
      const delta = bounds.left < viewport.left
        ? bounds.left - viewport.left
        : Math.max(0, bounds.right - viewport.right)
      if (delta) scroll.scrollLeft += delta
    }
    updateTabOverflow()
  }, [activeInstanceId, catalogOpen, collapsed, unorderedInstances, tabContainer, tabId, tabOverflow.visible, updateTabOverflow])

  const scrollTabs = (direction: number): void => {
    const scroll = tabScrollRef.current
    if (!scroll) return
    scroll.scrollLeft += direction * scroll.clientWidth * 0.8
    updateTabOverflow()
  }

  useEffect(() => {
    if (!catalogOpen) {
      return
    }
    const firstAvailable =
      catalogRef.current?.querySelector<HTMLButtonElement>(
        '[data-workbar-app-choice]:not(:disabled)'
      )
    firstAvailable?.focus()
  }, [catalogOpen])

  useEffect(() => {
    if (
      focusCreatedInstanceRef.current &&
      !catalogOpen &&
      activeInstanceId
    ) {
      const activeTab = document.getElementById(tabId(activeInstanceId))
      if (activeTab instanceof HTMLButtonElement) {
        activeTab.focus()
        focusCreatedInstanceRef.current = false
      }
    }

    const pendingId = pendingTabFocusRef.current
    if (pendingId === undefined) {
      return
    }
    if (pendingId === null) {
      addButtonRef.current?.focus()
      pendingTabFocusRef.current = undefined
      return
    }
    const tab = document.getElementById(tabId(pendingId))
    if (tab instanceof HTMLButtonElement) {
      tab.focus()
      pendingTabFocusRef.current = undefined
    }
  }, [activeInstanceId, catalogOpen, instances, tabId])

  const focusAndActivate = (instanceId: string): void => {
    onActiveInstanceChange(instanceId)
    const tab = document.getElementById(tabId(instanceId))
    if (tab instanceof HTMLButtonElement) {
      tab.focus()
    }
  }

  const closeCatalog = (restoreToAddButton: boolean): void => {
    setCatalogOpen(false)
    setCreatingAppId(null)
    setTargetError(null)
    const returnInstanceId = returnInstanceIdRef.current
    if (
      returnInstanceId &&
      instances.some((instance) => instance.id === returnInstanceId)
    ) {
      onActiveInstanceChange(returnInstanceId)
    }
    if (catalogExpandedRef.current) {
      onCollapsedChange?.(true)
    }
    if (restoreToAddButton) {
      queueMicrotask(() => addButtonRef.current?.focus())
    }
  }

  const openCatalog = (): void => {
    returnInstanceIdRef.current = activeInstanceId
    catalogExpandedRef.current = collapsed
    setTargetError(null)
    if (collapsed) onCollapsedChange?.(false)
    setCatalogOpen(true)
  }

  const chooseApp = async (
    definition: WorkbarAppDefinition
  ): Promise<void> => {
    const openExisting = definition.instancePolicy === 'single' &&
      instances.some((instance) => instance.appId === definition.id)
    if (definition.availability.state === 'unavailable' && !openExisting) {
      return
    }

    if (definition.instancePolicy === 'single') {
      const existing = instances.find(
        (instance) => instance.appId === definition.id
      )
      if (existing) {
        setCatalogOpen(false)
        setTargetError(null)
        pendingTabFocusRef.current = existing.id
        onActiveInstanceChange(existing.id)
        return
      }
    }

    const insertAfterInstanceId = activeInstanceId
    if (definition.id !== 'terminal') {
      focusCreatedInstanceRef.current = true
      setCatalogOpen(false)
      onCreateInstance({
        appId: definition.id,
        insertAfterInstanceId
      })
      return
    }

    setCreatingAppId('terminal')
    setTargetError(null)
    try {
      const targetRef = await onResolveTerminalTarget()
      focusCreatedInstanceRef.current = true
      setCatalogOpen(false)
      onCreateInstance({
        appId: 'terminal',
        insertAfterInstanceId,
        targetRef
      })
    } catch (error) {
      setTargetError(
        error instanceof Error
          ? error.message
          : t('sidebar.workbar.targetError')
      )
    } finally {
      setCreatingAppId(null)
    }
  }

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
  ): void => {
    // Alt with an arrow moves between the cells of the conversation view panel.
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return
    }
    if (event.key === 'Escape') {
      if (collapsed) {
        return
      }
      event.preventDefault()
      if (catalogOpen) {
        closeCatalog(false)
      }
      focusAndActivate(activeInstance?.id ?? tabInstances[index]!.id)
      return
    }
    const nextIndex = adjacentIndex(
      event.key,
      index,
      tabInstances.length
    )
    if (nextIndex === undefined) {
      return
    }
    event.preventDefault()
    if (collapsed) {
      document.getElementById(tabId(tabInstances[nextIndex]!.id))?.focus()
      return
    }
    focusAndActivate(tabInstances[nextIndex]!.id)
  }

  const handleClose = async (
    instance: WorkbarTabInstance
  ): Promise<void> => {
    const definition = appDefinitions.find(
      (candidate) => candidate.id === instance.appId
    )
    if (definition?.closable !== true) {
      return
    }
    let closeAccepted: boolean | void
    try {
      closeAccepted = await onCloseInstance(instance)
    } catch {
      return
    }
    if (closeAccepted === false) {
      return
    }
    if (currentActiveRef.current === instance.id) {
      const current = currentInstancesRef.current
      const closingIndex = current.findIndex(candidate => candidate.id === instance.id)
      const adjacent = closingIndex < 0 ? current[0] : current[closingIndex + 1] ?? current[closingIndex - 1]
      pendingTabFocusRef.current = adjacent?.id ?? null
      onActiveInstanceChange(adjacent?.id ?? null)
    } else if (currentActiveRef.current === activeInstanceId) {
      pendingTabFocusRef.current = currentActiveRef.current
    }
  }

  const tabRow = (
      <div className="workbar-shell__tab-row">
        <div className="workbar-shell__tab-navigation" ref={tabRowRef}>
          {tabOverflow.visible && !tabContainer && (
            <button
              aria-label={t('sidebar.workbar.scrollLeft')}
              title={t('sidebar.workbar.scrollLeft')}
              className="workbar-shell__scroll-button"
              disabled={!tabOverflow.left}
              onClick={() => scrollTabs(-1)}
              type="button"
            >
              <ChevronLeft aria-hidden="true" />
            </button>
          )}
          <div className="workbar-shell__tab-scroll" ref={tabScrollRef} onScroll={updateTabOverflow}>
            <div className="workbar-shell__tab-strip" ref={tabListRef}>
              <div
                aria-label={t('sidebar.workbar.tablist')}
                className="workbar-shell__tablist"
                role="tablist"
              >
                {tabInstances.map((instance, index) => {
                  const selected =
                    !collapsed && !catalogOpen && instance.id === activeInstanceId
                  // In a cell only the tab in front has room for its close button.
                  const closable =
                    (!tabContainer || selected) &&
                    appDefinitions.find(
                      (definition) => definition.id === instance.appId
                    )?.closable === true
                  return (
                    <div
                      className={joinClassNames(
                        'workbar-shell__tab-item',
                        selected && 'workbar-shell__tab-item--active'
                      )}
                      key={instance.id}
                    >
                      <button
                        aria-controls={panelId(instance.id)}
                        aria-selected={selected}
                        className={joinClassNames(
                          'workbar-shell__tab',
                          selected && 'workbar-shell__tab--active'
                        )}
                        data-workbar-tab={instance.id}
                        id={tabId(instance.id)}
                        onClick={() => {
                          setCatalogOpen(false)
                          setTargetError(null)
                          onActiveInstanceChange(instance.id)
                          if (collapsed) onCollapsedChange?.(false)
                        }}
                        onKeyDown={(event) =>
                          handleTabKeyDown(event, index)
                        }
                        role="tab"
                        tabIndex={selected || (collapsed && index === 0) ? 0 : -1}
                        title={
                          tabContainer ? instance.title : appDefinitions.find(
                            (application) =>
                              application.id === instance.appId
                          )?.description ?? instance.title
                        }
                        type="button"
                      >
                        <span
                          aria-hidden="true"
                          className="workbar-shell__tab-icon"
                        >
                          <WorkbarAppIcon appId={instance.appId} />
                        </span>
                        <span className="workbar-shell__tab-label">
                          {instance.title}
                        </span>
                        {renderTabAdornment?.(instance)}
                      </button>
                      {closable ? (
                        <button
                          aria-label={t('sidebar.workbar.close', {
                            title: instance.title
                          })}
                          className="workbar-shell__tab-close"
                          onClick={() => void handleClose(instance)}
                          title={t('sidebar.workbar.close', {
                            title: instance.title
                          })}
                          type="button"
                        >
                          <X aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
          {tabOverflow.visible && !tabContainer && (
            <button
              aria-label={t('sidebar.workbar.scrollRight')}
              title={t('sidebar.workbar.scrollRight')}
              className="workbar-shell__scroll-button"
              disabled={!tabOverflow.right}
              onClick={() => scrollTabs(1)}
              type="button"
            >
              <ChevronRight aria-hidden="true" />
            </button>
          )}
        </div>
        <button
          aria-expanded={catalogOpen}
          aria-label={t('sidebar.workbar.add')}
          className={joinClassNames(
            'workbar-shell__add',
            catalogOpen && 'workbar-shell__add--active'
          )}
          onClick={() =>
            catalogOpen ? closeCatalog(true) : openCatalog()
          }
          ref={addButtonRef}
          title={t('sidebar.workbar.add')}
          type="button"
        >
          <span aria-hidden="true">+</span>
        </button>
      </div>
  )

  return (
    <section
      aria-label={t('sidebar.workbar.ariaLabel')}
      className={joinClassNames('workbar-shell', className)}
    >
      {tabContainer ? createPortal(tabRow, tabContainer) : tabRow}

      <div className="workbar-shell__content">
        {instances.map((instance) => (
          <div
            aria-labelledby={tabId(instance.id)}
            className="workbar-shell__tabpanel"
            hidden={catalogOpen || instance.id !== activeInstanceId}
            id={panelId(instance.id)}
            key={instance.id}
            role="tabpanel"
            tabIndex={0}
          >
            {instance.appId === 'tasks' ? (
              <Activity mode={!catalogOpen && instance.id === activeInstanceId ? 'visible' : 'hidden'}>
                <WorkbarPanel instance={instance} renderPanel={renderPanel} />
              </Activity>
            ) : <WorkbarPanel instance={instance} renderPanel={renderPanel} />}
          </div>
        ))}

        {catalogOpen ? (
          <div
            className="workbar-shell__catalog"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                closeCatalog(true)
              }
            }}
            ref={catalogRef}
          >
            <div className="workbar-shell__catalog-header">
              <div>
                <h2>{t('sidebar.workbar.catalogTitle')}</h2>
                <p>{t('sidebar.workbar.catalogDescription')}</p>
              </div>
              <button
                className="secondary-button"
                onClick={() => closeCatalog(true)}
                type="button"
              >
                {t('sidebar.workbar.cancel')}
              </button>
            </div>
            {targetError ? (
              <p className="workbar-shell__catalog-error" role="alert">
                {targetError}
              </p>
            ) : null}
            <ul
              aria-label={t('sidebar.workbar.catalog')}
              className="workbar-shell__catalog-list"
            >
              {appDefinitions.map((definition) => {
                if (definition.required) return null
                const existing =
                  definition.instancePolicy === 'single' &&
                  instances.some(
                    (instance) => instance.appId === definition.id
                  )
                const availability = definition.availability
                const unavailable =
                  availability.state === 'unavailable'
                // An open tab stays reachable even when the app is unavailable.
                const disabled =
                  (unavailable && !existing) ||
                  creatingAppId !== null
                return (
                  <li
                    className="workbar-shell__catalog-item"
                    key={definition.id}
                  >
                    <button
                      className="workbar-shell__catalog-choice"
                      data-workbar-app-choice
                      disabled={disabled}
                      onClick={() => void chooseApp(definition)}
                      type="button"
                    >
                      <span
                        aria-hidden="true"
                        className={`workbar-shell__app-icon workbar-shell__app-icon--${definition.icon}`}
                      >
                        <WorkbarAppIcon appId={definition.id} />
                      </span>
                      <span className="workbar-shell__catalog-copy">
                        <strong>{definition.label}</strong>
                        <span>{definition.description}</span>
                      </span>
                    </button>
                    {availability.state === 'unavailable' ? (
                      <div className="workbar-shell__unavailable" role="note">
                        <span className="workbar-shell__unavailable-reason">{availability.reason}</span>
                        {onResolveUnavailableApp ? (
                          <button
                            className="secondary-button workbar-shell__unavailable-action"
                            onClick={() =>
                              onResolveUnavailableApp(definition)
                            }
                            type="button"
                          >
                            {t('sidebar.workbar.resolve')}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </div>
        ) : instances.length === 0 ? (
          <div className="workbar-shell__empty">
            <strong>{t('sidebar.workbar.emptyTitle')}</strong>
            <p>{t('sidebar.workbar.emptyDescription')}</p>
            <button
              className="primary-button"
              onClick={openCatalog}
              type="button"
            >
              {t('sidebar.workbar.open')}
            </button>
          </div>
        ) : null}
      </div>
    </section>
  )
}
