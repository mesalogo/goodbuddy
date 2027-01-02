import { MessagesSquare, Plug } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { appToolNames, appTools } from '../../shared/app-tools'
import type { ApplicationSettings } from '../../shared/application-settings-contracts'
import type { AssistantProject } from '../../shared/assistant-contracts'
import { builtinMcpServers, type BuiltinMcpServerSummary } from '../../shared/builtin-mcp-servers'
import type { CapabilitySnapshot, McpServerSummary, RuntimeTarget } from '../../shared/capability-contracts'
import type { RuntimeSettings } from '../../shared/contracts'
import { compactRuntimeSelectionLayer, resolveRuntimeChoice } from '../../shared/runtime-selection-contracts'
import { displayErrorMessage } from './error-message'
import { useUninstalledRuntimeProviders } from './marketplace-runtime-inventory'
import { runtimeProviderLabel } from './runtime-selection'

/** The same conditions Main applies when it hands MCP servers to a Runtime. GoodBuddy Control has its own section. */
function availableServers(
  snapshot: CapabilitySnapshot,
  target: RuntimeTarget,
  settings: ApplicationSettings
): { builtin: BuiltinMcpServerSummary[]; custom: McpServerSummary[] } {
  const builtin = (builtinMcpServers as readonly BuiltinMcpServerSummary[]).filter((server) => {
    const state = snapshot.builtinMcpServers?.find(({ id }) => id === server.id)
    return server.id !== 'goodbuddy-app' && state?.enabled === true && state.available !== false &&
      state.assignments.includes(target) && server.supportedAssignments.includes(target) &&
      (server.requiresFeature !== 'magic-notes' || settings.magicNotesEnabled) &&
      (server.id !== 'story-graph' || settings.heartbeatEnabled === true) &&
      (!server.computerCapabilityId ||
        snapshot.computerCapabilities?.some(({ id, supported }) => id === server.computerCapabilityId && supported))
  })
  return { builtin, custom: snapshot.mcpServers.filter((server) => server.enabled && server.assignments.includes(target)) }
}

/** Read-only: MCP servers are assigned per Agent, so changing them here would also affect other conversations. */
export function VoiceAssistantMcpSection({ agent, onManage, settings, nativeVoice }: {
  nativeVoice: boolean
  /** Undefined until loaded; its read error is shown by the page. */
  agent: { project?: AssistantProject; runtimeSettings: RuntimeSettings } | undefined
  onManage?: () => void
  settings: ApplicationSettings
}): React.JSX.Element {
  const { t } = useTranslation('settingsSections')
  const { t: tApp } = useTranslation('app')
  const { t: tMcp } = useTranslation('integrations')
  const uninstalled = useUninstalledRuntimeProviders()
  const [snapshot, setSnapshot] = useState<CapabilitySnapshot>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (nativeVoice) return
    void window.goodbuddy.capabilities.getSnapshot().then(setSnapshot).catch((reason: unknown) =>
      setError(displayErrorMessage(reason, t('speech.realtime.mcp.readFailed'))))
  }, [t, nativeVoice])

  const target = agent && resolveRuntimeChoice(
    agent.runtimeSettings,
    { project: compactRuntimeSelectionLayer(agent.project?.runtimeSelection) },
    { uninstalled }
  ).provider
  const available = snapshot && target && availableServers(snapshot, target, settings)
  const servers = available && [
    ...available.builtin.map(({ id }) => ({
      id, name: tMcp(`mcp.servers.${id}.name`), description: tMcp(`mcp.servers.${id}.description`)
    })),
    ...available.custom
  ]
  return (
    <>
      <section aria-labelledby="voice-assistant-tools-heading" className="settings-section">
        <div className="settings-section__title">
          <MessagesSquare aria-hidden="true" size={17} />
          <div>
            <strong id="voice-assistant-tools-heading">{t('speech.realtime.mcp.ownTools')}</strong>
            <small>{t(nativeVoice ? 'speech.realtime.nativeAgentHelp' : 'speech.realtime.mcp.ownToolsDescription')}</small>
          </div>
        </div>
        <ul className="voice-assistant-mcp">
          {(nativeVoice ? appTools.filter(tool => tool.access === 'read').map(tool => tool.name) : appToolNames).map((name) => (
            <li key={name}>
              <strong>{t(`speech.realtime.mcp.tools.${name}.name`)}</strong>
              <small>{t(`speech.realtime.mcp.tools.${name}.description`)}</small>
            </li>
          ))}
        </ul>
      </section>
      {!nativeVoice && <section aria-labelledby="voice-assistant-mcp-heading" className="settings-section">
        <div className="settings-section__title settings-section__title--actions">
          <Plug aria-hidden="true" size={17} />
          <div>
            <strong id="voice-assistant-mcp-heading">
              {target
                ? t('speech.realtime.mcp.title', { agent: runtimeProviderLabel(target, tApp) })
                : t('speech.realtime.mcp.titleUnknown')}
            </strong>
            <small>{t('speech.realtime.mcp.description')}</small>
          </div>
          {onManage && (
            <button className="secondary-button" onClick={onManage} type="button">
              {t('speech.realtime.mcp.manage')}
            </button>
          )}
        </div>
        {error && <p className="settings-warning" role="alert">{error}</p>}
        {servers && (servers.length > 0
          ? <ul className="voice-assistant-mcp">
              {servers.map((server) => (
                <li key={server.id}>
                  <strong>{server.name}</strong>
                  {server.description && <small>{server.description}</small>}
                </li>
              ))}
            </ul>
          : <p className="settings-empty">{t('speech.realtime.mcp.empty')}</p>)}
      </section>}
    </>
  )
}
