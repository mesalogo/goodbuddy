import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { LocalToolEnvironmentSettings } from '../../shared/local-tool-environment-contracts'
import { defaultEnvironmentBlacklist, environmentError } from '../../shared/tool-environment-rules'

type Props = {
  settings: LocalToolEnvironmentSettings
  disabled: boolean
  save: (settings: LocalToolEnvironmentSettings) => Promise<boolean>
}

export function EnvironmentVariablesEditor({ settings, disabled, save }: Props): React.JSX.Element {
  const { t } = useTranslation('settingsSections')
  const [variables, setVariables] = useState<string>()
  const [blacklist, setBlacklist] = useState<string>()
  const [error, setError] = useState<{ field: string; message: string }>()
  const environmentVariables = variables ?? settings.environmentVariables ?? ''
  const environmentBlacklist = blacklist ?? settings.environmentBlacklist ?? defaultEnvironmentBlacklist
  const dirty = environmentVariables !== (settings.environmentVariables ?? '') ||
    environmentBlacklist !== (settings.environmentBlacklist ?? defaultEnvironmentBlacklist)

  async function submit() {
    for (const field of ['variables', 'blacklist'] as const) {
      const issue = field === 'variables' ? environmentError(environmentVariables) : environmentError(environmentBlacklist, true)
      if (issue) {
        setError({ field, message: t(`toolEnvironment.env.${issue.reason}`, { line: issue.line }) })
        return
      }
    }
    if (await save({ ...settings, environmentVariables, environmentBlacklist })) {
      setVariables(undefined)
      setBlacklist(undefined)
    }
  }

  return (
    <div className="tool-environment tool-environment__variables">
      {(['variables', 'blacklist'] as const).map(field => {
        const rules = field === 'blacklist'
        const id = `tool-env-${field}`
        const invalid = error?.field === field
        return (
          <section className="settings-section" key={field}>
            <div className="settings-section__title settings-section__title--actions">
              <div>
                <strong>{t(`toolEnvironment.env.${field}`)}</strong>
                <small>{t(`toolEnvironment.env.${field}Hint`)}</small>
              </div>
              {rules && (
                <button
                  className="secondary-button"
                  disabled={disabled}
                  onClick={() => {
                    setBlacklist(defaultEnvironmentBlacklist)
                    setError(undefined)
                  }}
                  type="button"
                >
                  {t('toolEnvironment.env.reset')}
                </button>
              )}
            </div>
            <label className="field" htmlFor={id}>
              <span className="sr-only">{t(`toolEnvironment.env.${field}`)}</span>
              <textarea
                aria-describedby={invalid ? `${id}-error` : undefined}
                aria-invalid={invalid}
                disabled={disabled}
                id={id}
                rows={7}
                spellCheck={false}
                value={rules ? environmentBlacklist : environmentVariables}
                onChange={event => {
                  setError(undefined)
                  if (rules) setBlacklist(event.target.value)
                  else setVariables(event.target.value)
                }}
              />
            </label>
            {invalid && (
              <p className="tool-environment__error" id={`${id}-error`} role="alert">
                {error.message}
              </p>
            )}
          </section>
        )
      })}
      <div className="tool-environment__variables-footer">
        <p className="tool-environment-muted">{t('toolEnvironment.env.scope')}</p>
        <button
          className="primary-button"
          disabled={disabled || !dirty}
          onClick={() => void submit()}
          type="button"
        >
          {t('toolEnvironment.env.save')}
        </button>
      </div>
    </div>
  )
}
