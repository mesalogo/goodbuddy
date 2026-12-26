import { Headset } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssistantProject } from '../../shared/assistant-contracts'
import type { RuntimeSettings } from '../../shared/contracts'
import type { RuntimeSelectionLayer } from '../../shared/runtime-selection-contracts'
import { displayErrorMessage } from './error-message'
import { ProjectRuntimeSelector } from './ProjectRuntimeSelector'

/** The assistant's Agent is that of its own project, which is created when first needed. */
export function VoiceAssistantSettingsSection({
  onProjectUpdated,
  runtimeSettings
}: {
  onProjectUpdated: (project: AssistantProject) => void
  runtimeSettings: RuntimeSettings | undefined
}): React.JSX.Element | null {
  const { t } = useTranslation('settingsSections')
  const api = window.goodbuddy.voiceAssistant
  const [project, setProject] = useState<AssistantProject>()
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    void api?.getProject().then((value) => {
      if (!mounted.current) return
      setProject(value)
      setReady(true)
    }).catch((reason: unknown) => {
      if (mounted.current) setError(displayErrorMessage(reason, t('speech.realtime.readFailed')))
    })
    return () => { mounted.current = false }
  }, [api, t])

  if (!api) return null

  const changeRuntime = async (runtimeSelection: RuntimeSelectionLayer | undefined): Promise<void> => {
    setError('')
    setReady(false)
    try {
      const current = project ?? (await api.prepare()).project
      const saved = await window.goodbuddy.projects.update(current.id, {
        name: current.name,
        description: current.description,
        rootPath: current.rootPath,
        ...(runtimeSelection && { runtimeSelection })
      })
      // Also when this page was closed meanwhile: the window sends messages with these settings.
      onProjectUpdated(saved)
      if (mounted.current) setProject(saved)
    } catch (reason) {
      if (mounted.current) setError(displayErrorMessage(reason, t('speech.realtime.saveFailed')))
    } finally {
      if (mounted.current) setReady(true)
    }
  }

  return (
    <section aria-labelledby="voice-assistant-heading" className="settings-section">
      <div className="settings-section__title">
        <Headset aria-hidden="true" size={17} />
        <div>
          <strong id="voice-assistant-heading">{t('speech.realtime.assistant')}</strong>
          <small>{t('speech.realtime.assistantDescription')}</small>
        </div>
      </div>
      {runtimeSettings && (
        <ProjectRuntimeSelector
          disabled={!ready}
          help={t('speech.realtime.assistantModelHelp')}
          label={t('speech.realtime.assistantModel')}
          onChange={(selection) => void changeRuntime(selection)}
          runtimeSettings={runtimeSettings}
          selection={project?.runtimeSelection}
          textOnly
        />
      )}
      {error && <p className="settings-warning" role="alert">{error}</p>}
    </section>
  )
}
