import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Settings } from 'lucide-react'
import type {
  MarketplaceRuntimeId,
  MarketplaceRuntimeInventory,
  MarketplaceRuntimeItem
} from '../../shared/marketplace-runtime-contracts'
import { marketplaceRuntimeIds } from '../../shared/marketplace-runtime-contracts'
import type { AppNotificationInput } from './notifications'
import { formatModelPackageBytes } from './model-download-presentation'
import { RuntimeBrandIcon } from './RuntimeBrandIcon'

const runtimeNames: Record<MarketplaceRuntimeId, string> = { pi: 'Pi' }

type Action = 'install' | 'import' | 'export' | 'uninstall'

/** Installable Runtimes such as Pi, listed in the Application Center "Runtime" tab. */
export function MarketplaceRuntimesSection({
  onNotify,
  onOpenSettings,
  defaultRuntimeId
}: {
  onNotify?: (notification: AppNotificationInput) => void
  /** Opens the Runtime's settings in the Application Center detail view. */
  onOpenSettings?: (runtimeId: MarketplaceRuntimeId) => void
  defaultRuntimeId?: MarketplaceRuntimeId
}): React.JSX.Element {
  const { t } = useTranslation('app')
  const bridge = window.goodbuddy.marketplaceRuntimes
  const [inventory, setInventory] = useState<MarketplaceRuntimeInventory>()
  const [loadError, setLoadError] = useState<string>()
  const [busy, setBusy] = useState<{ runtimeId: MarketplaceRuntimeId; action: Action }>()
  const [confirming, setConfirming] = useState<MarketplaceRuntimeId>()

  useEffect(() => {
    if (!bridge) return
    let active = true
    void bridge.getInventory().then(
      (value) => {
        if (active) setInventory(value)
      },
      (error: unknown) => {
        if (active) setLoadError(error instanceof Error ? error.message : String(error))
      }
    )
    const unsubscribe = bridge.onChanged((value) => setInventory(value))
    return () => {
      active = false
      unsubscribe()
    }
  }, [bridge])

  const run = useCallback(
    async (runtimeId: MarketplaceRuntimeId, action: Action): Promise<void> => {
      if (!bridge) return
      const name = runtimeNames[runtimeId]
      setBusy({ runtimeId, action })
      setConfirming(undefined)
      try {
        if (action === 'install') {
          await bridge.install({ runtimeId })
          onNotify?.({ tone: 'success', message: t('applications.marketplaceRuntimes.notifications.installed', { name }) })
        } else if (action === 'import') {
          if (await bridge.importPackage({ runtimeId })) {
            onNotify?.({ tone: 'success', message: t('applications.marketplaceRuntimes.notifications.installed', { name }) })
          }
        } else if (action === 'export') {
          if (await bridge.exportPackage({ runtimeId })) {
            onNotify?.({ tone: 'success', message: t('applications.marketplaceRuntimes.notifications.exported') })
          }
        } else {
          await bridge.uninstall({ runtimeId })
          onNotify?.({ tone: 'success', message: t('applications.marketplaceRuntimes.notifications.uninstalled', { name }) })
        }
      } catch (error) {
        // Install and import failures are kept on the item; export and uninstall report here.
        if (action === 'export' || action === 'uninstall') {
          onNotify?.({
            tone: 'error',
            message: t('applications.marketplaceRuntimes.notifications.failed', {
              name,
              detail: error instanceof Error ? error.message : String(error)
            })
          })
        }
      } finally {
        setBusy(undefined)
        setInventory(await bridge.getInventory().catch(() => inventory))
      }
    },
    [bridge, inventory, onNotify, t]
  )

  const settingsButton = (runtimeId: MarketplaceRuntimeId): React.JSX.Element | null =>
    onOpenSettings ? (
      <button
        className="icon-button"
        type="button"
        title={t('applications.settings')}
        aria-label={`${runtimeNames[runtimeId]} ${t('applications.settings')}`}
        onClick={() => onOpenSettings(runtimeId)}
      >
        <Settings size={16} aria-hidden="true" />
      </button>
    ) : null

  // Without an install inventory (service unavailable or failed), still list the
  // Runtimes so their settings stay reachable; their install state is unknown.
  if (!bridge || loadError) {
    return (
      <section className="application-center__group" aria-labelledby="application-center-runtimes-unknown">
        <h2 id="application-center-runtimes-unknown">{t('applications.runtimes.unknownGroup')}</h2>
      <div className="application-center__cards" role="list">
        {marketplaceRuntimeIds.map((runtimeId) => (
          <div role="listitem" key={runtimeId}>
            <article className="application-card marketplace-runtime-card">
              <div className="application-card__body">
                <span className="application-card__icon"><RuntimeBrandIcon provider={runtimeId} /></span>
                <div className="application-card__copy">
                  <strong>{runtimeNames[runtimeId]}</strong>
                  <p>{t(`applications.marketplaceRuntimes.${runtimeId}.description`)}</p>
                  <p role="alert" className="marketplace-runtime-card__error">
                    {t('applications.marketplaceRuntimes.inventoryUnavailable')}
                    {loadError ? ` ${loadError}` : ''}
                  </p>
                </div>
              </div>
              <footer className="application-card__footer">
                <span className="application-card__spacer" />
                {settingsButton(runtimeId)}
              </footer>
            </article>
          </div>
        ))}
      </div>
      </section>
    )
  }
  if (!inventory) return <p role="status">{t('route.loading')}</p>

  const card = (item: MarketplaceRuntimeItem): React.JSX.Element => {
    const name = runtimeNames[item.runtimeId]
    const working = busy?.runtimeId === item.runtimeId || item.state === 'installing'
    const progress = item.progress
    const installed = item.state === 'installed'
    const progressText = progress
      ? progress.phase === 'downloading'
        ? t('applications.marketplaceRuntimes.progress.downloading', {
            completed: formatModelPackageBytes(progress.completedBytes),
            total: formatModelPackageBytes(progress.totalBytes)
          })
        : t(`applications.marketplaceRuntimes.progress.${progress.phase}`)
      : undefined
    return (
      <article className="application-card marketplace-runtime-card" key={item.runtimeId} aria-busy={working}>
        <div className="application-card__body">
          <span className="application-card__icon"><RuntimeBrandIcon provider={item.runtimeId} /></span>
          <div className="application-card__copy">
            <strong>
              {name}{' '}
              <span className="marketplace-runtime-card__state">
                {t(`applications.marketplaceRuntimes.states.${item.state}`)}
              </span>
              {defaultRuntimeId === item.runtimeId && (
                <>
                  {' '}
                  <span className="marketplace-runtime-card__state">{t('applications.runtimes.default')}</span>
                </>
              )}
            </strong>
            <p>{t(`applications.marketplaceRuntimes.${item.runtimeId}.description`)}</p>
            <p className="marketplace-runtime-card__meta">
              {[
                item.installedVersion
                  ? t('applications.marketplaceRuntimes.installedVersion', { version: item.installedVersion })
                  : t('applications.marketplaceRuntimes.version', { version: item.version }),
                item.installedBytes !== null
                  ? t('applications.marketplaceRuntimes.installedSize', { size: formatModelPackageBytes(item.installedBytes) })
                  : t('applications.marketplaceRuntimes.downloadSize', { size: formatModelPackageBytes(item.downloadBytes) }),
                ...(item.source === 'bundled' ? [t('applications.marketplaceRuntimes.bundled')] : []),
                t('applications.marketplaceRuntimes.localOnly'),
                ...(item.inUse ? [t('applications.marketplaceRuntimes.inUse')] : [])
              ].join(' · ')}
            </p>
            {progressText && (
              <p role="status" className="marketplace-runtime-card__progress">
                {progressText}
                {progress?.phase === 'downloading' && progress.totalBytes > 0 && (
                  <progress max={progress.totalBytes} value={progress.completedBytes} />
                )}
              </p>
            )}
            {item.error && !working && (
              <p role="alert" className="marketplace-runtime-card__error">
                {t('applications.marketplaceRuntimes.errorPrefix')}{item.error}
              </p>
            )}
            {confirming === item.runtimeId && (
              <div className="marketplace-runtime-card__confirm" role="group">
                <p>
                  {t(
                    item.bundledVersion
                      ? 'applications.marketplaceRuntimes.confirmUninstallToBundled'
                      : 'applications.marketplaceRuntimes.confirmUninstall',
                    { name, version: item.bundledVersion }
                  )}
                </p>
                <button type="button" className="danger-button" onClick={() => void run(item.runtimeId, 'uninstall')}>
                  {t('applications.marketplaceRuntimes.confirm')}
                </button>
                <button type="button" className="secondary-button" onClick={() => setConfirming(undefined)}>
                  {t('applications.marketplaceRuntimes.cancel')}
                </button>
              </div>
            )}
          </div>
        </div>
        <footer className="application-card__footer">
          {!installed && (
            <button
              type="button"
              className="primary-button"
              disabled={working}
              onClick={() => void run(item.runtimeId, 'install')}
            >
              {item.state === 'update-available'
                ? t('applications.marketplaceRuntimes.update', { version: item.version })
                : item.state === 'broken'
                  ? t('applications.marketplaceRuntimes.reinstall')
                  : t('applications.marketplaceRuntimes.install')}
            </button>
          )}
          <button
            type="button"
            className="secondary-button"
            disabled={working}
            onClick={() => void run(item.runtimeId, 'import')}
          >
            {t('applications.marketplaceRuntimes.importPackage')}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={working}
            onClick={() => void run(item.runtimeId, 'export')}
          >
            {t('applications.marketplaceRuntimes.exportPackage')}
          </button>
          <span className="application-card__spacer" />
          {/* Only a user installation can be removed; the bundled copy stays with GoodBuddy. */}
          {item.source === 'user' && (
            <button
              type="button"
              className="secondary-button"
              disabled={working || item.inUse}
              aria-label={`${t('applications.marketplaceRuntimes.uninstall')} ${name}`}
              onClick={() => setConfirming(item.runtimeId)}
            >
              {t('applications.marketplaceRuntimes.uninstall')}
            </button>
          )}
          {settingsButton(item.runtimeId)}
        </footer>
      </article>
    )
  }

  // An installed copy (bundled or user) puts a Runtime under "Installed"; one being
  // installed for the first time stays under "Available" until it is ready.
  const groups = [
    { id: 'installed', items: inventory.runtimes.filter((item) => item.installedVersion) },
    { id: 'available', items: inventory.runtimes.filter((item) => !item.installedVersion) }
  ] as const
  return (
    <>
      {groups.map(({ id, items }) => items.length > 0 && (
        <section className="application-center__group" aria-labelledby={`application-center-runtimes-${id}`} key={id}>
          <h2 id={`application-center-runtimes-${id}`}>{t(`applications.runtimes.${id}Group`)}</h2>
          <div className="application-center__cards" role="list">
            {items.map((item) => (
              <div role="listitem" key={item.runtimeId}>
                {card(item)}
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  )
}
