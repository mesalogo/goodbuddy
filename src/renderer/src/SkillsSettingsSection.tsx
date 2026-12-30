import { Download, Trash2 } from 'lucide-react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  CapabilityAssignments,
  RuntimeTarget
} from '../../shared/capability-contracts'
import { skillSource, skillTitle, type SkillPackages } from './skill-packages'
import { SourceTag } from './SourceTag'

const switchId = (skillId: string): string => `skill-enabled-${skillId}`

export function SkillsSettingsSection({ skills, focusedSkill, onFocused }: {
  skills: SkillPackages
  /** Brings this Skill into view and focuses its switch, then calls `onFocused`. */
  focusedSkill?: string
  onFocused?: () => void
}): React.JSX.Element {
  const { t } = useTranslation(['settingsSections', 'app'])
  const { status, error, busy, run } = skills

  useEffect(() => {
    if (!focusedSkill || status !== 'ready') return
    const target = document.getElementById(switchId(focusedSkill))
    target?.closest('article')?.scrollIntoView?.({ block: 'center' })
    target?.focus({ preventScroll: true })
    onFocused?.()
  }, [focusedSkill, onFocused, status])

  const updateAssignment = (
    skillId: string,
    assignments: CapabilityAssignments,
    target: RuntimeTarget,
    enabled: boolean
  ): void => {
    const next = enabled
      ? [...assignments, target]
      : assignments.filter((item) => item !== target)
    void run(`assign:${skillId}`, () =>
      window.goodbuddy.capabilities.setSkillAssignments(skillId, next)
    )
  }

  return (
    <section
        aria-label={t('skills.listLabel')}
        className="settings-section"
      >
      <div className="settings-content-actions">
        <button
          className="secondary-button"
          disabled={Boolean(busy)}
          onClick={() =>
            void run('import', () =>
              window.goodbuddy.capabilities.importSkill('directory')
            )
          }
          type="button"
        >
          <Download aria-hidden="true" size={14} />
          {t('skills.actions.importDirectory')}
        </button>
        <button
          className="secondary-button"
          disabled={Boolean(busy)}
          onClick={() =>
            void run('import', () =>
              window.goodbuddy.capabilities.importSkill('zip')
            )
          }
          type="button"
        >
          <Download aria-hidden="true" size={14} />
          {t('skills.actions.importZip')}
        </button>
      </div>
      {error && <p className="settings-warning" role="alert">{error}</p>}
      <p className="settings-notice">{t('skills.notice')}</p>
      {status === 'loading' && (
        <p className="settings-empty">{t('skills.loading')}</p>
      )}
      <div className="capability-list">
        {skills.installed.map(({ skill, update }) => (
          <article className="capability-card" key={skill.id}>
            <div className="capability-card__header">
              <div>
                <span className="tool-location-title">
                  <strong>{skillTitle(skill)}</strong>
                  <SourceTag source={skillSource(skill)} />
                </span>
                <small>
                  {[
                    skill.storeVersion ?? skill.version ?? t('skills.versionMissing'),
                    skillTitle(skill) === skill.name ? '' : skill.name
                  ].filter(Boolean).join(' · ')}
                </small>
              </div>
              {update && (
                <button
                  aria-label={`${skillTitle(skill)} ${t('app:applications.marketplaceRuntimes.actions.update', { version: update.version })}`}
                  className="primary-button"
                  disabled={Boolean(busy)}
                  onClick={() => void skills.install({ offer: update, installed: skill })}
                  type="button"
                >
                  {busy === `install:${skill.id}`
                    ? t('app:applications.marketplaceRuntimes.states.installing')
                    : t('app:applications.marketplaceRuntimes.actions.update', { version: update.version })}
                </button>
              )}
            </div>
            <label className="toggle-row">
              <input
                aria-label={t('skills.enableAria', {
                  name: skillTitle(skill)
                })}
                checked={skill.enabled}
                disabled={Boolean(busy)}
                id={switchId(skill.id)}
                onChange={(event) =>
                  void run(`toggle:${skill.id}`, () =>
                    window.goodbuddy.capabilities.setSkillEnabled(
                      skill.id,
                      event.target.checked
                    )
                  )
                }
                role="switch"
                type="checkbox"
              />
              <span>
                {skill.enabled
                  ? t('skills.enabled')
                  : t('skills.disabled')}
              </span>
            </label>
            <p>{skill.description}</p>
            <div className="capability-tags">
              {skill.tags.map((tag) => (
                <span key={tag}>{tag}</span>
              ))}
            </div>
            <div className="runtime-assignments">
              <small>{t('skills.assignedTo')}</small>
              {(
                [
                  'model',
                  'opencode',
                  'continue',
                  'deepseek-harness',
                  'pi'
                ] as RuntimeTarget[]
              ).map(
                (target) => (
                  <label key={target}>
                    <input
                      checked={skill.assignments.includes(target)}
                      disabled={Boolean(busy)}
                      onChange={(event) =>
                        updateAssignment(
                          skill.id,
                          skill.assignments,
                          target,
                          event.target.checked
                        )
                      }
                      type="checkbox"
                    />
                    {t(`skills.runtimeLabels.${target}`)}
                  </label>
                )
              )}
              {skill.source === 'imported' && (
                <button
                  aria-label={t('skills.deleteAria', {
                    name: skillTitle(skill)
                  })}
                  className="capability-remove"
                  disabled={Boolean(busy)}
                  onClick={() =>
                    void run(`remove:${skill.id}`, () =>
                      window.goodbuddy.capabilities.removeSkill(skill.id)
                    )
                  }
                  type="button"
                >
                  <Trash2 size={13} />
                  {t('skills.actions.delete')}
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
