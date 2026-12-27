import { Bot } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssistantProject } from '../../shared/assistant-contracts'
import type { RuntimeSettings } from '../../shared/contracts'
import type { RuntimeSelectionLayer } from '../../shared/runtime-selection-contracts'
import { displayErrorMessage } from './error-message'
import { ProjectRuntimeSelector } from './ProjectRuntimeSelector'

/** The assistant's Agent is that of its own project, which is created when first needed. */
export function VoiceAssistantAgentSection({ onProjectUpdated, project, runtimeSettings }: {
  onProjectUpdated: (project: AssistantProject) => void
  project: AssistantProject | undefined
  runtimeSettings: RuntimeSettings
}): React.JSX.Element {
  const { t } = useTranslation('settingsSections')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const changeRuntime = async (runtimeSelection: RuntimeSelectionLayer | undefined): Promise<void> => {
    setError('')
    setSaving(true)
    try {
      const current = project ?? (await window.goodbuddy.voiceAssistant!.prepare()).project
      // Reported even when this page was closed meanwhile: the window sends messages with these settings.
      onProjectUpdated(await window.goodbuddy.projects.update(current.id, {
        name: current.name,
        description: current.description,
        rootPath: current.rootPath,
        ...(runtimeSelection && { runtimeSelection })
      }))
    } catch (reason) {
      setError(displayErrorMessage(reason, t('speech.realtime.saveFailed')))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section aria-labelledby="voice-assistant-agent-heading" className="settings-section">
      <div className="settings-section__title">
        <Bot aria-hidden="true" size={17} />
        <div>
          <strong id="voice-assistant-agent-heading">{t('speech.realtime.thinking')}</strong>
          <small>{t('speech.realtime.thinkingDescription')}</small>
        </div>
      </div>
      <ProjectRuntimeSelector
        disabled={saving}
        help={t('speech.realtime.assistantModelHelp')}
        label={t('speech.realtime.assistantModel')}
        onChange={(selection) => void changeRuntime(selection)}
        runtimeSettings={runtimeSettings}
        selection={project?.runtimeSelection}
        textOnly
      />
      {error && <p className="settings-warning" role="alert">{error}</p>}
    </section>
  )
}
