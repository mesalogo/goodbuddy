import type { TFunction } from 'i18next'
import type { AssistantProject } from '../../shared/assistant-contracts'
import type { AgentRuntimeStatus, RuntimeSettings } from '../../shared/contracts'
import {
  resolveRuntimeChoice,
  type AgentRuntimeProvider,
  type ResolvedRuntimeChoice,
  type RuntimeModelChoice,
  type RuntimeSelectionLayer,
  type RuntimeSelectionLayerName
} from '../../shared/runtime-selection-contracts'

export type AppTranslate = TFunction<'app'>

export function runtimeProviderLabel(
  provider: AgentRuntimeProvider,
  t: AppTranslate
): string {
  return t(`runtimeSelection.providers.${provider}`)
}

function harnessPlatformModelName(settings: RuntimeSettings): string | undefined {
  const platform = settings.deepseekHarnessPlatformModel
  return platform && platform.source !== 'unavailable'
    ? platform.modelName
    : undefined
}

/** A short model label: connection name, or "own configuration" with the resolved model when known. */
export function runtimeModelLabel(
  provider: AgentRuntimeProvider,
  model: RuntimeModelChoice | undefined,
  settings: RuntimeSettings,
  t: AppTranslate
): string {
  if (!model) return t('runtimeSelection.noModel')
  if (model.kind === 'runtime-config') {
    const detail =
      provider === 'deepseek-harness' ? harnessPlatformModelName(settings) : undefined
    const label = t('runtimeSelection.runtimeConfigShortCompact')
    return detail ? `${label} · ${detail}` : label
  }
  const profile = settings.modelProfiles.find(
    (candidate) => candidate.id === model.profileId
  )
  // A deleted model keeps its provider prefix so the user sees the broken
  // reference still points at that provider.
  return profile?.name ?? `${runtimeProviderLabel(provider, t)} · ${t('runtimeSelection.missingProfile')}`
}

export function runtimeModelDetail(
  provider: AgentRuntimeProvider,
  model: RuntimeModelChoice | undefined,
  settings: RuntimeSettings,
  t: AppTranslate
): string | undefined {
  if (model?.kind === 'runtime-config') {
    return t('runtimeSelection.runtimeConfig', {
      runtime: runtimeProviderLabel(provider, t)
    })
  }
  if (model?.kind !== 'profile') return undefined
  return settings.modelProfiles.find((profile) => profile.id === model.profileId)
    ?.modelName
}

/** The button label: the model; Composer adds the Runtime as a one-letter badge. */
export function runtimeChoiceLabel(
  resolved: ResolvedRuntimeChoice | undefined,
  settings: RuntimeSettings | undefined,
  status: AgentRuntimeStatus | undefined,
  t: AppTranslate
): string {
  if (!resolved || !settings) return status?.label ?? 'Runtime'
  return runtimeModelLabel(resolved.provider, resolved.model, settings, t)
}

type ManagedSshProject = AssistantProject & {
  kind: 'user'
  executionSpace: Extract<AssistantProject['executionSpace'], { kind: 'ssh' }>
}

export function isManagedSshProject(
  project: AssistantProject | undefined
): project is ManagedSshProject {
  return project?.kind === 'user' && project.executionSpace.kind === 'ssh'
}

/** Resolves global → project → conversation layers into the selection a run uses. */
export function resolveConversationRuntime(
  project: AssistantProject | undefined,
  conversationLayer: RuntimeSelectionLayer | undefined,
  settings: RuntimeSettings,
  uninstalled: readonly AgentRuntimeProvider[]
): ResolvedRuntimeChoice {
  return resolveRuntimeChoice(
    settings,
    { project: project?.runtimeSelection, conversation: conversationLayer },
    { remote: isManagedSshProject(project), uninstalled }
  )
}

export function sourceLabel(
  source: RuntimeSelectionLayerName,
  t: AppTranslate
): string {
  return t(`runtimeSelection.sources.${source}`)
}

export function ignoredChoiceMessage(
  resolved: ResolvedRuntimeChoice,
  settings: RuntimeSettings,
  t: AppTranslate
): string | undefined {
  if (!resolved.ignored) return undefined
  const fallback =
    resolved.ignored.kind === 'provider'
      ? runtimeProviderLabel(resolved.provider, t)
      : runtimeModelLabel(resolved.provider, resolved.model, settings, t)
  return resolved.ignored.kind === 'provider'
    ? t(
        resolved.ignored.reason === 'uninstalled'
          ? 'runtimeSelection.ignored.uninstalled'
          : 'runtimeSelection.ignored.provider',
        { fallback }
      )
    : t(`runtimeSelection.ignored.${resolved.ignored.reason}`, { fallback })
}
