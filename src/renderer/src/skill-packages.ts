import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CapabilitySnapshot, SkillSummary } from '../../shared/capability-contracts'
import type { SkillStoreOffer } from '../../shared/marketplace-runtime-contracts'
import { isNewerVersion } from '../../shared/semantic-version'
import type { CapabilityState } from './capability-snapshot'
import { displayErrorMessage, displayNetworkAwareErrorMessage } from './error-message'
import type { AppNotificationInput } from './notifications'
import type { CapabilitySource } from './SourceTag'
import { useSettledRanks } from './store-catalog'

/** A Skill of the store and the installed Skill with the same ID. */
export type SkillPackage = {
  offer: SkillStoreOffer
  installed?: SkillSummary
  action: 'install' | 'update' | 'settings'
}

export function skillPackage(offer: SkillStoreOffer, installed?: SkillSummary): SkillPackage {
  if (!installed) return { offer, action: 'install' }
  // Only a Skill that came from the store is replaced by a newer store version.
  const update = installed.storeVersion !== undefined && isNewerVersion(offer.version, installed.storeVersion)
  return { offer, installed, action: update ? 'update' : 'settings' }
}

export const skillSource = (skill: SkillSummary): CapabilitySource =>
  skill.source === 'builtin' ? 'builtin' : skill.storeVersion ? 'shareServer' : 'custom'

/** The name the user installed it under; Runtimes use the one in SKILL.md. */
export const skillTitle = (skill: SkillSummary): string => skill.storeName ?? skill.name

export type InstalledSkill = { skill: SkillSummary; update?: SkillStoreOffer }

export type SkillPackages = {
  status: 'loading' | 'ready' | 'error'
  /** Why the Skills could not be read, or why the last change on the Installed tab failed. */
  error?: string
  /** Store Skills: updates first, then what is not installed yet, then the rest. */
  packages: readonly SkillPackage[]
  /** Installed Skills: updates first. */
  installed: readonly InstalledSkill[]
  updateCount: number
  /** The running operation; only one runs at a time. */
  busy?: string
  install: (item: Pick<SkillPackage, 'offer' | 'installed'>) => Promise<void>
  run: (key: string, operation: () => Promise<CapabilitySnapshot>) => Promise<void>
}

const NO_OFFERS: readonly SkillStoreOffer[] = []
const actionRank = { update: 0, install: 1, settings: 2 } as const

/** Installed Skills and those of the store, shared by the Store and Installed views. */
export function useSkillPackages(
  state: CapabilityState,
  offers: readonly SkillStoreOffer[] = NO_OFFERS,
  offersLoading: boolean,
  onNotify?: (notification: AppNotificationInput) => void
): SkillPackages {
  const { t } = useTranslation(['app', 'settingsSections'])
  const { snapshot, loadError, busy, perform } = state
  const skills = snapshot?.skills
  const [runError, setRunError] = useState<string>()
  const error = runError ??
    (loadError === undefined ? undefined : displayErrorMessage(loadError, t('settingsSections:skills.errors.readFailed')))

  const run = useCallback<SkillPackages['run']>(async (key, operation) => {
    setRunError(undefined)
    try {
      await perform(key, operation)
    } catch (reason) {
      setRunError(displayErrorMessage(reason, t('settingsSections:skills.errors.operationFailed')))
    }
  }, [perform, t])

  const install = useCallback<SkillPackages['install']>(async ({ offer, installed }) => {
    const { skillId, name, version } = offer
    setRunError(undefined)
    try {
      await perform(`install:${skillId}`, () => window.goodbuddy.capabilities.installStoreSkill({ skillId, version }))
      onNotify?.({
        tone: 'success',
        message: t(`applications.store.skills.${installed ? 'updated' : 'installed'}`, { name, version })
      })
    } catch (reason) {
      const unreachable = t('applications.store.unreachable')
      onNotify?.({
        tone: 'error',
        message: t('applications.store.skills.failed', {
          name,
          detail: displayNetworkAwareErrorMessage(reason, t('settingsSections:skills.errors.operationFailed'), unreachable)
        })
      })
    }
  }, [onNotify, perform, t])

  const planned = useMemo(() => skills && offers.map((offer) =>
    skillPackage(offer, skills.find(({ id }) => id === offer.skillId))), [offers, skills])
  const entries = useMemo(() => planned?.map(({ offer, action }) =>
    [offer.skillId, actionRank[action]] as const), [planned])
  const ranks = useSettledRanks(entries, !offersLoading)
  const packages = useMemo(() => {
    const rank = ({ offer, action }: SkillPackage): number => ranks?.get(offer.skillId) ?? actionRank[action]
    return planned?.toSorted((left, right) => rank(left) - rank(right)) ?? []
  }, [planned, ranks])
  const installed = useMemo(() => {
    const updates = new Map(packages.flatMap(({ offer, action }) =>
      action === 'update' ? [[offer.skillId, offer] as const] : []))
    const rank = ({ skill, update }: InstalledSkill): number => ranks?.get(skill.id) === 0 || update ? 0 : 1
    return skills?.map((skill): InstalledSkill => ({ skill, update: updates.get(skill.id) }))
      .toSorted((left, right) => rank(left) - rank(right)) ?? []
  }, [packages, ranks, skills])

  return {
    status: skills ? 'ready' : error ? 'error' : 'loading',
    error,
    packages,
    installed,
    updateCount: packages.filter(({ action }) => action === 'update').length,
    busy,
    install,
    run
  }
}
