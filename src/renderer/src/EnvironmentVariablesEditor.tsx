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
    <div className="tool-environment">
      {(['variables', 'blacklist'] as const).map(field => {
        const rules = field === 'blacklist'
        const id = `tool-env-${field}`
        const invalid = error?.field === field
        return (
          <div className="field" key={field}>
            <div className="tool-environment-card__header">
              <label htmlFor={id}>{t(`toolEnvironment.env.${field}`)}</label>
              {rules && (
                <button className="secondary-button" type="button" disabled={disabled}
                  onClick={() => { setBlacklist(defaultEnvironmentBlacklist); setError(undefined) }}>
                  {t('toolEnvironment.env.reset')}
                </button>
              )}
            </div>
            <textarea id={id} rows={6} disabled={disabled} spellCheck={false}
              aria-invalid={invalid} aria-describedby={`${id}-hint${invalid ? ` ${id}-error` : ''}`}
              value={rules ? environmentBlacklist : environmentVariables}
              onChange={event => {
                setError(undefined)
                if (rules) setBlacklist(event.target.value)
                else setVariables(event.target.value)
              }} />
            <p className="tool-environment-muted" id={`${id}-hint`}>{t(`toolEnvironment.env.${field}Hint`)}</p>
            {invalid && <p id={`${id}-error`} className="tool-environment__error" role="alert">{error.message}</p>}
          </div>
        )
      })}
      <div className="tool-environment-card__header">
        <p>{t('toolEnvironment.env.scope')}</p>
        <button className="primary-button" type="button" disabled={disabled || !dirty} onClick={() => void submit()}>
          {t('toolEnvironment.env.save')}
        </button>
      </div>
    </div>
  )
}
