import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Download, Ellipsis, RotateCcw, Settings, Trash2, Upload } from 'lucide-react'
import type { MarketplaceRuntimeId, MarketplaceRuntimeItem } from '../../shared/marketplace-runtime-contracts'
import { marketplaceRuntimeProviders } from '../../shared/marketplace-runtime-contracts'
import type { AgentRuntimeProvider } from '../../shared/runtime-selection-contracts'
import { AnchoredMenu } from './AnchoredMenu'
import { activateModalFocus, trapTabFocus } from './dialog-focus'
import { formatModelPackageBytes } from './model-download-presentation'
import { RuntimeBrandIcon } from './RuntimeBrandIcon'
import {
  runtimePackageNames,
  runtimePackageSource,
  runtimeVersionText,
  type RuntimePackage,
  type RuntimePackages
} from './runtime-packages'
import { SourceTag, type CapabilitySource } from './SourceTag'

/** One Runtime: identity and version on top, its actions at the bottom right. */
export function RuntimeCard({ provider, name, source, state, isDefault = false, description, version, busy, actions, children }: {
  provider: AgentRuntimeProvider
  name: string
  source?: CapabilitySource
  state?: string
  isDefault?: boolean
  description: string
  version?: string
  busy?: boolean
  actions: ReactNode
  children?: ReactNode
}): React.JSX.Element {
  const { t } = useTranslation('app')
  return (
    <article className="application-card runtime-card" aria-busy={busy}>
      <div className="application-card__body">
        <span className="application-card__icon"><RuntimeBrandIcon provider={provider} /></span>
        <div className="application-card__copy">
          <div className="application-card__title">
            <strong>{name}</strong>
            {source && <SourceTag source={source} />}
            {state && <span className="runtime-card__state">{state}</span>}
            {isDefault && <span className="runtime-card__state">{t('applications.runtimes.default')}</span>}
          </div>
          <p className="runtime-card__description" title={description}>{description}</p>
          <p className="runtime-card__version">{version}</p>
          {children}
        </div>
      </div>
      <footer className="application-card__footer">
        <span className="application-card__spacer" />
        {actions}
      </footer>
    </article>
  )
}

export function RuntimeSettingsButton({ name, disabled, onClick }: {
  name: string
  disabled?: boolean
  onClick: () => void
}): React.JSX.Element {
  const { t } = useTranslation('app')
  return (
    <button
      className="secondary-button"
      type="button"
      disabled={disabled}
      aria-label={`${name} ${t('applications.settings')}`}
      onClick={onClick}
    >
      {t('applications.settingsShort')}
    </button>
  )
}

/** Confirmation shown above the Store before uninstalling a Runtime. */
export function UninstallRuntimeDialog({ name, onCancel, onConfirm }: {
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
        // React events bubble through the portal; keep Escape from closing the Store.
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

function MoreMenu({ pack, run, setUninstalling, onOpenSettings }: {
  pack: RuntimePackage
  run: RuntimePackages['run']
  setUninstalling: RuntimePackages['setUninstalling']
  onOpenSettings: () => void
}): React.JSX.Element {
  const { t } = useTranslation('app')
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const id = useId()
  const { item, plan, busy } = pack
  const label = t('applications.marketplaceRuntimes.moreNamed', { name: runtimePackageNames[item.runtimeId] })
  const entry = (icon: ReactNode, text: string, action: () => void): React.JSX.Element => (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        setOpen(false)
        // The menu is closing; a dialog opened by the action returns focus here.
        anchor.current?.focus()
        action()
      }}
    >
      {icon}{text}
    </button>
  )
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="icon-button"
        title={t('applications.marketplaceRuntimes.more')}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open && !busy}
        aria-controls={open && !busy ? id : undefined}
        disabled={busy}
        onClick={() => setOpen((value) => !value)}
      >
        <Ellipsis size={16} aria-hidden="true" />
      </button>
      {open && !busy && (
        <AnchoredMenu anchorRef={anchor} id={id} label={label} width={220} onClose={() => setOpen(false)}>
          {plan.action !== 'settings' &&
            entry(<Settings size={16} aria-hidden="true" />, t('applications.settingsShort'), onOpenSettings)}
          {item.installedVersion && item.source !== 'bundled' && item.bundledVersion &&
            entry(<RotateCcw size={16} aria-hidden="true" />, t('applications.marketplaceRuntimes.restore', { version: item.bundledVersion }),
              () => void run(item.runtimeId, 'restore'))}
          {plan.action !== 'import' &&
            entry(<Download size={16} aria-hidden="true" />, t('applications.marketplaceRuntimes.importPackage'),
              () => void run(item.runtimeId, 'import'))}
          {item.bundledVersion &&
            entry(<Upload size={16} aria-hidden="true" />, t('applications.marketplaceRuntimes.exportPackage'),
              () => void run(item.runtimeId, 'export'))}
          {item.installedVersion && (
            <>
              <div role="separator" />
              {entry(<Trash2 size={16} aria-hidden="true" />, t('applications.marketplaceRuntimes.uninstall'),
                () => setUninstalling(item.runtimeId))}
            </>
          )}
        </AnchoredMenu>
      )}
    </>
  )
}

function DownloadProgress({ item, onCancel }: {
  item: MarketplaceRuntimeItem
  onCancel: () => void
}): React.JSX.Element | null {
  const { t } = useTranslation('app')
  if (!item.progress) return null
  const { phase, completedBytes, totalBytes } = item.progress
  const label = t(`applications.marketplaceRuntimes.progress.${phase}`)
  if (phase !== 'downloading') return <p role="status" className="runtime-card__progress">{label}</p>
  return (
    <div className="runtime-card__progress">
      <span>
        {label}
        {totalBytes > 0 && ` ${formatModelPackageBytes(completedBytes)} / ${formatModelPackageBytes(totalBytes)}`}
      </span>
      <progress aria-label={label} {...(totalBytes > 0 ? { max: totalBytes, value: completedBytes } : {})} />
      <button
        type="button"
        className="secondary-button"
        aria-label={t('applications.marketplaceRuntimes.cancelNamed', { name: runtimePackageNames[item.runtimeId] })}
        onClick={onCancel}
      >
        {t('applications.marketplaceRuntimes.cancel')}
      </button>
    </div>
  )
}

/** An installable Runtime (Pi, DeepSeek Harness), shown the same way in the Store and Installed views. */
export function RuntimePackageCard({ pack, runtimes, isDefault, onOpenSettings }: {
  pack: RuntimePackage
  runtimes: RuntimePackages
  isDefault?: boolean
  onOpenSettings: (runtimeId: MarketplaceRuntimeId) => void
}): React.JSX.Element {
  const { t } = useTranslation('app')
  const noticeId = useId()
  const { item, plan, busy } = pack
  const { runtimeId } = item
  const { target, unavailable } = plan
  const name = runtimePackageNames[runtimeId]
  const primaryLabel = plan.action === 'settings'
    ? ''
    : t(`applications.marketplaceRuntimes.actions.${plan.action}`, { version: target?.version })
  return (
    <RuntimeCard
      provider={marketplaceRuntimeProviders[runtimeId]}
      name={name}
      source={runtimePackageSource(item, plan)}
      state={t(`applications.marketplaceRuntimes.states.${item.state}`)}
      isDefault={isDefault}
      description={t(`applications.marketplaceRuntimes.${runtimeId}.description`)}
      version={[
        runtimeVersionText(t, item, plan),
        !item.installedVersion && target?.origin === 'store' ? formatModelPackageBytes(target.size) : '',
        t('applications.marketplaceRuntimes.localOnly')
      ].filter(Boolean).join(' · ')}
      busy={busy}
      actions={
        <>
          <MoreMenu
            pack={pack}
            run={runtimes.run}
            setUninstalling={runtimes.setUninstalling}
            onOpenSettings={() => onOpenSettings(runtimeId)}
          />
          {plan.action === 'settings' ? (
            <RuntimeSettingsButton name={name} disabled={busy} onClick={() => onOpenSettings(runtimeId)} />
          ) : (
            <button
              type="button"
              className={plan.action === 'import' ? 'secondary-button' : 'primary-button'}
              disabled={busy || plan.action === 'blocked'}
              aria-describedby={plan.action === 'blocked' ? noticeId : undefined}
              aria-label={plan.action === 'update' ? `${name} ${primaryLabel}` : `${primaryLabel} ${name}`}
              onClick={() => void run()}
            >
              {primaryLabel}
            </button>
          )}
        </>
      }
    >
      <DownloadProgress item={item} onCancel={() => runtimes.cancelDownload(runtimeId)} />
      {item.damagedVersion && (
        <p role="alert" className="runtime-card__error">
          {t('applications.marketplaceRuntimes.damaged', { damaged: item.damagedVersion, version: item.version })}
        </p>
      )}
      {unavailable && !busy && (
        <p className="runtime-card__notice" id={noticeId}>
          {unavailable.status === 'requires-app-update'
            ? t('applications.marketplaceRuntimes.requiresAppUpdate', { version: unavailable.version, minAppVersion: unavailable.minAppVersion })
            : t('applications.marketplaceRuntimes.unsupportedPlatform', { version: unavailable.version })}
        </p>
      )}
      {item.error && !busy && (
        <p role="alert" className="runtime-card__error">
          {t('applications.marketplaceRuntimes.errorPrefix')}{item.error}
        </p>
      )}
    </RuntimeCard>
  )

  function run(): Promise<void> {
    if (plan.action === 'import') return runtimes.run(runtimeId, 'import')
    return runtimes.run(runtimeId, target?.origin === 'store' ? 'store' : 'install', target)
  }
}
