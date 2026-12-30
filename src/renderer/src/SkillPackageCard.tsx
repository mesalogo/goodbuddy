import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { ScrollText } from 'lucide-react'
import { formatModelPackageBytes } from './model-download-presentation'
import { skillSource, type SkillPackage, type SkillPackages } from './skill-packages'
import { SourceTag } from './SourceTag'

/** A Skill of the connected ShareServer; its switch and assignments are on the Installed tab. */
export function SkillPackageCard({ item, skills, onOpenSettings }: {
  item: SkillPackage
  skills: SkillPackages
  onOpenSettings: (skillId: string) => void
}): React.JSX.Element {
  const { t } = useTranslation('app')
  const noticeId = useId()
  const { offer, installed, action } = item
  const { skillId, name, description, publisher, version, size, requires } = offer
  // Another Skill already uses this ID, so the store version cannot be installed next to it.
  const conflict = installed && !installed.storeVersion ? installed : undefined
  const installing = skills.busy === `install:${skillId}`
  const label = action === 'settings'
    ? t('applications.settingsShort')
    : t(`applications.marketplaceRuntimes.actions.${action}`, { version })
  return (
    <article className="application-card runtime-card" aria-busy={installing}>
      <div className="application-card__body">
        <span className="application-card__icon"><ScrollText size={20} aria-hidden="true" /></span>
        <div className="application-card__copy">
          <div className="application-card__title">
            <strong>{name}</strong>
            <SourceTag source={conflict ? skillSource(conflict) : 'shareServer'} />
            {installed && <span className="runtime-card__state">{t('applications.marketplaceRuntimes.states.installed')}</span>}
          </div>
          <p className="runtime-card__description" title={description}>{description}</p>
          <p className="runtime-card__version">
            {[
              t('applications.marketplaceRuntimes.version', { version: installed?.storeVersion ?? version }),
              publisher,
              installed ? '' : formatModelPackageBytes(size)
            ].filter(Boolean).join(' · ')}
          </p>
          {requires.length > 0 && !conflict && (
            <p className="runtime-card__notice">{t('applications.store.skills.requires', { items: requires.join(', ') })}</p>
          )}
          {conflict && (
            <p className="runtime-card__notice" id={noticeId}>
              {t(`applications.store.skills.conflict.${conflict.source}`, { name: conflict.name })}
            </p>
          )}
        </div>
      </div>
      <footer className="application-card__footer">
        <span className="application-card__spacer" />
        <button
          type="button"
          className={action === 'settings' ? 'secondary-button' : 'primary-button'}
          disabled={action !== 'settings' && skills.busy !== undefined}
          aria-describedby={conflict ? noticeId : undefined}
          aria-label={action === 'install' ? `${label} ${name}` : `${name} ${label}`}
          onClick={() => action === 'settings' ? onOpenSettings(skillId) : void skills.install(item)}
        >
          {installing ? t('applications.marketplaceRuntimes.states.installing') : label}
        </button>
      </footer>
    </article>
  )
}
