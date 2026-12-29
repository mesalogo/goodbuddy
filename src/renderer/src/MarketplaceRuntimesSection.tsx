import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Settings } from 'lucide-react'
import type {
  MarketplaceRuntimeId,
  MarketplaceRuntimeInventory,
  MarketplaceRuntimeItem,
  RuntimeStoreOffer
} from '../../shared/marketplace-runtime-contracts'
import { marketplaceRuntimeIds, marketplaceRuntimeProviders } from '../../shared/marketplace-runtime-contracts'
import { isNewerVersion } from '../../shared/semantic-version'
import { displayErrorMessage } from './error-message'
import type { AppNotificationInput } from './notifications'
import { formatModelPackageBytes } from './model-download-presentation'
import { RuntimeBrandIcon } from './RuntimeBrandIcon'
import { activateModalFocus, trapTabFocus } from './dialog-focus'

const runtimeNames: Record<MarketplaceRuntimeId, string> = { pi: 'Pi', dsh: 'DeepSeek Harness' }

type Action = 'install' | 'store' | 'restore' | 'import' | 'export' | 'uninstall'

/** Modal confirmation shown above the Application Center before uninstalling a Runtime. */
function UninstallDialog({ name, onCancel, onConfirm }: {
  name: string
  onCancel: () => void
  onConfirm: () => void
}): React.JSX.Element {
  const { t } = useTranslation('app')
  const dialogRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  useEffect(() => activateModalFocus(() => cancelRef.current), [])
  return createPortal(
    <div
      aria-describedby={descriptionId}
      aria-labelledby={titleId}
      aria-modal="true"
      className="knowledge-confirm-dialog-backdrop"
      onKeyDown={(event) => {
        // React events bubble through the portal; keep Escape from closing the Application Center.
        event.stopPropagation()
        if (event.key === 'Escape') {
          event.preventDefault()
          onCancel()
          return
        }
        trapTabFocus(event, dialogRef.current)
      }}
      ref={dialogRef}
      role="alertdialog"
    >
      <section className="knowledge-confirm-dialog">
        <AlertCircle aria-hidden="true" size={26} />
        <h2 id={titleId}>{t('applications.marketplaceRuntimes.confirmUninstallTitle', { name })}</h2>
        <p id={descriptionId}>{t('applications.marketplaceRuntimes.confirmUninstall', { name })}</p>
        <div className="knowledge-confirm-dialog__actions">
          <button type="button" className="secondary-button" onClick={onCancel} ref={cancelRef}>
            {t('applications.marketplaceRuntimes.cancel')}
          </button>
          <button type="button" className="danger-button" onClick={onConfirm}>
            {t('applications.marketplaceRuntimes.confirm')}
          </button>
        </div>
      </section>
    </div>,
    document.body
  )
}

/**
 * Installable Runtimes (Pi and DeepSeek Harness), listed in the Application Center
 * "Runtime" tab. Install extracts the archive shipped with GoodBuddy; import and
 * export move offline packages between machines. The connected ShareServer's store
 * can offer a newer version.
 */
export function MarketplaceRuntimesSection({
  inventory,
  loadError,
  offers = [],
  onInventory,
  onNotify,
  onOpenSettings,
  defaultRuntimeId
}: {
  inventory?: MarketplaceRuntimeInventory
  loadError?: string
  /** Store packages for these Runtimes; empty without a store connection. */
  offers?: readonly RuntimeStoreOffer[]
  onInventory: (inventory: MarketplaceRuntimeInventory) => void
  onNotify?: (notification: AppNotificationInput) => void
  /** Opens the Runtime's settings in the Application Center detail view. */
  onOpenSettings?: (runtimeId: MarketplaceRuntimeId) => void
  defaultRuntimeId?: MarketplaceRuntimeId
}): React.JSX.Element {
  const { t } = useTranslation('app')
  const bridge = window.goodbuddy.marketplaceRuntimes
  const [busy, setBusy] = useState<{ runtimeId: MarketplaceRuntimeId; action: Action }>()
  const [confirming, setConfirming] = useState<MarketplaceRuntimeId>()

  const run = useCallback(
    async (runtimeId: MarketplaceRuntimeId, action: Action, artifactId?: string): Promise<void> => {
      if (!bridge) return
      const name = runtimeNames[runtimeId]
      setBusy({ runtimeId, action })
      setConfirming(undefined)
      try {
        if (action === 'install') {
          await bridge.install({ runtimeId })
          onNotify?.({ tone: 'success', message: t('applications.marketplaceRuntimes.notifications.installed', { name }) })
        } else if (action === 'store') {
          if (artifactId && await bridge.installFromStore({ runtimeId, artifactId })) {
            onNotify?.({ tone: 'success', message: t('applications.marketplaceRuntimes.notifications.installed', { name }) })
          }
        } else if (action === 'restore') {
          await bridge.restoreBundled({ runtimeId })
          onNotify?.({ tone: 'success', message: t('applications.marketplaceRuntimes.notifications.restored', { name }) })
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
        // Installation failures are kept on the item; export and uninstall report here.
        if (action === 'export' || action === 'uninstall') {
          onNotify?.({
            tone: 'error',
            message: t('applications.marketplaceRuntimes.notifications.failed', {
              name,
              detail: displayErrorMessage(error, String(error))
            })
          })
        }
      } finally {
        setBusy(undefined)
        const next = await bridge.getInventory().catch(() => undefined)
        if (next) onInventory(next)
      }
    },
    [bridge, onInventory, onNotify, t]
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
                  <span className="application-card__icon"><RuntimeBrandIcon provider={marketplaceRuntimeProviders[runtimeId]} /></span>
                  <div className="application-card__copy">
                    <strong>{runtimeNames[runtimeId]}</strong>
                    <p className="application-card__description">{t(`applications.marketplaceRuntimes.${runtimeId}.description`)}</p>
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

  /** The store's newer version, or why this machine cannot use it. */
  const storeRow = (item: MarketplaceRuntimeItem): React.JSX.Element | null => {
    const offer = offers.find(({ runtimeId }) => runtimeId === item.runtimeId)
    const base = item.installedVersion ?? item.bundledVersion
    if (!offer || (base && !isNewerVersion(offer.version, base))) return null
    const { artifactId, version } = offer
    if (offer.status !== 'available' || !artifactId) {
      return (
        <div className="marketplace-runtime-card__row">
          <span>
            {offer.status === 'requires-app-update'
              ? t('applications.marketplaceRuntimes.store.requiresAppUpdate', { version, minAppVersion: offer.minAppVersion })
              : t('applications.marketplaceRuntimes.store.unsupportedPlatform', { version })}
          </span>
        </div>
      )
    }
    const action = item.installedVersion ? 'update' : 'install'
    return (
      <div className="marketplace-runtime-card__row">
        <span>
          {t(`applications.marketplaceRuntimes.store.${action}Available`, {
            version,
            size: formatModelPackageBytes(offer.size ?? 0)
          })}
        </span>
        <button
          type="button"
          className={item.installedVersion ? 'primary-button' : 'secondary-button'}
          aria-label={t(`applications.marketplaceRuntimes.store.${action}Named`, { name: runtimeNames[item.runtimeId], version })}
          onClick={() => void run(item.runtimeId, 'store', artifactId)}
        >
          {t(`applications.marketplaceRuntimes.store.${action}`)}
        </button>
      </div>
    )
  }

  const progressRow = ({ runtimeId, progress }: MarketplaceRuntimeItem): React.JSX.Element | null => {
    if (!progress) return null
    const label = t(`applications.marketplaceRuntimes.progress.${progress.phase}`)
    if (progress.phase !== 'downloading') {
      return <p role="status" className="marketplace-runtime-card__progress">{label}</p>
    }
    const { completedBytes, totalBytes } = progress
    return (
      <div className="marketplace-runtime-card__progress">
        <span>
          {label}
          {totalBytes > 0 && ` ${formatModelPackageBytes(completedBytes)} / ${formatModelPackageBytes(totalBytes)}`}
        </span>
        <progress aria-label={label} {...(totalBytes > 0 ? { max: totalBytes, value: completedBytes } : {})} />
        <button
          type="button"
          className="secondary-button"
          aria-label={t('applications.marketplaceRuntimes.store.cancelNamed', { name: runtimeNames[runtimeId] })}
          onClick={() => void bridge.cancelDownload({ runtimeId })}
        >
          {t('applications.marketplaceRuntimes.cancel')}
        </button>
      </div>
    )
  }

  const card = (item: MarketplaceRuntimeItem): React.JSX.Element => {
    const name = runtimeNames[item.runtimeId]
    const working = busy?.runtimeId === item.runtimeId || item.state === 'installing'
    const installed = item.state === 'installed'
    const description = t(`applications.marketplaceRuntimes.${item.runtimeId}.description`)
    const meta = [
      item.installedVersion
        ? t('applications.marketplaceRuntimes.installedVersion', { version: item.installedVersion })
        : item.version
          ? t('applications.marketplaceRuntimes.version', { version: item.version })
          : null,
      item.installedBytes !== null
        ? t('applications.marketplaceRuntimes.installedSize', { size: formatModelPackageBytes(item.installedBytes) })
        : null,
      item.source ? t(`applications.marketplaceRuntimes.${item.source}`) : null,
      t('applications.marketplaceRuntimes.localOnly'),
      ...(item.inUse ? [t('applications.marketplaceRuntimes.inUse')] : [])
    ].filter(Boolean).join(' · ')
    return (
      <article className="application-card marketplace-runtime-card" key={item.runtimeId} aria-busy={working}>
        <div className="application-card__body">
          <span className="application-card__icon"><RuntimeBrandIcon provider={marketplaceRuntimeProviders[item.runtimeId]} /></span>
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
            <p className="application-card__description" title={description}>{description}</p>
            <p className="marketplace-runtime-card__meta" title={meta}>{meta}</p>
            {progressRow(item)}
            {item.damagedVersion && (
              <p role="alert" className="marketplace-runtime-card__error">
                {t('applications.marketplaceRuntimes.damaged', { damaged: item.damagedVersion, version: item.version })}
              </p>
            )}
            {!working && storeRow(item)}
            {!working && item.source === 'user' && item.bundledVersion && (
              <div className="marketplace-runtime-card__row">
                <span>{t('applications.marketplaceRuntimes.bundledVersion', { version: item.bundledVersion })}</span>
                <button
                  type="button"
                  className="secondary-button"
                  aria-label={t('applications.marketplaceRuntimes.restoreNamed', { name })}
                  onClick={() => void run(item.runtimeId, 'restore')}
                >
                  {t('applications.marketplaceRuntimes.restore')}
                </button>
              </div>
            )}
            {item.error && !working && (
              <p role="alert" className="marketplace-runtime-card__error">
                {t('applications.marketplaceRuntimes.errorPrefix')}{item.error}
              </p>
            )}
            {confirming === item.runtimeId && (
              <UninstallDialog
                name={name}
                onCancel={() => setConfirming(undefined)}
                onConfirm={() => void run(item.runtimeId, 'uninstall')}
              />
            )}
          </div>
        </div>
        <footer className="application-card__footer">
          {installed ? (
            <button
              type="button"
              className="secondary-button"
              disabled={working || item.inUse}
              aria-label={`${t('applications.marketplaceRuntimes.uninstall')} ${name}`}
              onClick={() => setConfirming(item.runtimeId)}
            >
              {t('applications.marketplaceRuntimes.uninstall')}
            </button>
          ) : (
            // Without a shipped archive, only an imported offline package can install it.
            item.bundledVersion && (
              <button
                type="button"
                className="primary-button"
                disabled={working}
                aria-label={`${t('applications.marketplaceRuntimes.install')} ${name}`}
                onClick={() => void run(item.runtimeId, 'install')}
              >
                {item.state === 'broken'
                  ? t('applications.marketplaceRuntimes.reinstall')
                  : t('applications.marketplaceRuntimes.install')}
              </button>
            )
          )}
          <button
            type="button"
            className="secondary-button"
            disabled={working}
            title={t('applications.marketplaceRuntimes.importPackage')}
            aria-label={`${t('applications.marketplaceRuntimes.importPackage')} ${name}`}
            onClick={() => void run(item.runtimeId, 'import')}
          >
            {t('applications.marketplaceRuntimes.importShort')}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={working || !item.bundledVersion}
            title={t('applications.marketplaceRuntimes.exportPackage')}
            aria-label={`${t('applications.marketplaceRuntimes.exportPackage')} ${name}`}
            onClick={() => void run(item.runtimeId, 'export')}
          >
            {t('applications.marketplaceRuntimes.exportShort')}
          </button>
          <span className="application-card__spacer" />
          {settingsButton(item.runtimeId)}
        </footer>
      </article>
    )
  }

  // Installed Runtimes are listed next to the built-in ones; uninstalled ones stay
  // available here so they can be installed again.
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
