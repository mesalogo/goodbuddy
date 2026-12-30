import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { SkillStoreOffer } from '../../shared/marketplace-runtime-contracts'
import { SkillsSettingsSection } from './SkillsSettingsSection'
import { useCapabilitySnapshot } from './capability-snapshot'
import { useSkillPackages } from './skill-packages'
import i18n from './i18n'

function Section({ offers, focusedSkill }: { offers?: SkillStoreOffer[]; focusedSkill?: string }): React.JSX.Element {
  return <SkillsSettingsSection skills={useSkillPackages(useCapabilitySnapshot(true), offers, false)} focusedSkill={focusedSkill} />
}

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('keeps skill descriptions visible and places import actions in the content area', async () => {
  vi.stubGlobal('goodbuddy', { capabilities: { getSnapshot: vi.fn().mockResolvedValue({ skills: [
    { id: 'skill', name: 'Skill', source: 'builtin', enabled: true, description: 'Actual skill description', tags: [], assignments: [] }
  ] }) } })
  render(<Section />)
  expect(await screen.findByText('Actual skill description')).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'Skills' })).not.toBeInTheDocument()
  expect(screen.getByText(i18n.t('settingsSections:skills.notice'))).toBeVisible()
  expect(screen.queryByText(i18n.t('settingsSections:skills.description'))).not.toBeInTheDocument()
  expect(
    screen.getByRole('button', {
      name: i18n.t('settingsSections:skills.actions.importDirectory')
    })
  ).toBeVisible()
  expect(
    screen.getByRole('button', {
      name: i18n.t('settingsSections:skills.actions.importZip')
    })
  ).toBeVisible()
})

it('lists updates first, shows where Skills came from, and focuses the requested one', async () => {
  const skill = { source: 'imported', enabled: true, description: 'Text', tags: [], assignments: [] }
  const own = { ...skill, id: 'own', name: 'Own', version: '3.0.0' }
  const store = { ...skill, id: 'store', name: 'store-skill', storeName: 'Store Skill', version: '9', storeVersion: '1.0.0' }
  const installStoreSkill = vi.fn().mockResolvedValue({ skills: [own, { ...store, storeVersion: '1.1.0' }] })
  vi.stubGlobal('goodbuddy', { capabilities: { getSnapshot: vi.fn().mockResolvedValue({ skills: [own, store] }), installStoreSkill } })
  const offer = { name: 'Store Skill', description: 'Text', publisher: 'Ops', version: '1.1.0', size: 10, requires: [] }
  render(<Section focusedSkill="own" offers={[{ ...offer, skillId: 'store' }, { ...offer, skillId: 'own', version: '9.0.0' }]} />)
  const update = await screen.findByRole('button', { name: 'Store Skill 更新到 1.1.0' })
  const cards = () => screen.getAllByRole('article').map((card) => card.querySelector('.capability-card__header')!.textContent)
  expect(cards()).toEqual(['Store SkillShareServer1.0.0 · store-skill更新到 1.1.0', 'Own自行添加3.0.0'])
  expect(screen.getByRole('switch', { name: '启用 Own' })).toHaveFocus()
  fireEvent.click(update)
  await waitFor(() => expect(cards()).toEqual(['Store SkillShareServer1.1.0 · store-skill', 'Own自行添加3.0.0']))
  expect(installStoreSkill).toHaveBeenCalledWith({ skillId: 'store', version: '1.1.0' })
})
