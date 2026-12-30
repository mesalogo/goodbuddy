import { useTranslation } from 'react-i18next'
import { Plug } from 'lucide-react'
import type { McpPackage, McpPackages } from './mcp-packages'
import { SourceTag } from './SourceTag'

/** An MCP service of the connected ShareServer; its switch and assignments are on the Installed tab. */
export function McpPackageCard({ item, mcp, noticeId, onOpenSettings }: {
  item: McpPackage
  mcp: McpPackages
  /** The text that says why nothing can be installed yet. */
  noticeId?: string
  onOpenSettings: (serverId: string) => void
}): React.JSX.Element {
  const { t } = useTranslation('app')
  const { offer, installed } = item
  const { url, name, description, publisher, toolCount } = offer
  const installing = mcp.busy === `install:${url}`
  const label = installed ? t('applications.settingsShort') : t('applications.marketplaceRuntimes.actions.install')
  return (
    <article className="application-card runtime-card" aria-busy={installing}>
      <div className="application-card__body">
        <span className="application-card__icon"><Plug size={20} aria-hidden="true" /></span>
        <div className="application-card__copy">
          <div className="application-card__title">
            <strong>{name}</strong>
            <SourceTag source="shareServer" />
            {installed && <span className="runtime-card__state">{t('applications.marketplaceRuntimes.states.installed')}</span>}
          </div>
          <p className="runtime-card__description" title={description}>{description}</p>
          <p className="runtime-card__version">
            {[t('applications.store.mcp.tools', { count: toolCount }), publisher].filter(Boolean).join(' · ')}
          </p>
        </div>
      </div>
      <footer className="application-card__footer">
        <span className="application-card__spacer" />
        <button
          type="button"
          className={installed ? 'secondary-button' : 'primary-button'}
          disabled={!installed && (mcp.unregistered || mcp.busy !== undefined)}
          aria-describedby={installed ? undefined : noticeId}
          aria-label={installed ? `${name} ${label}` : `${label} ${name}`}
          onClick={() => installed ? onOpenSettings(installed.id) : void mcp.install(offer)}
        >
          {installing ? t('applications.marketplaceRuntimes.states.installing') : label}
        </button>
      </footer>
    </article>
  )
}
