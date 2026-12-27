import { describe, expect, it, vi } from 'vitest'
import {
  areShortcutAcceleratorsEquivalent,
  defaultInAppShortcutSettings,
  type GlobalShortcutSettings,
  type InAppShortcutSettings
} from '../shared/shortcut'
import { ShortcutSettingsService } from './shortcut-settings-service'

function createFixture(
  initial: GlobalShortcutSettings = {
    enabled: true,
    accelerator: 'CommandOrControl+Shift+Space'
  },
  platform = 'win32'
) {
  let persisted = { ...initial }
  const store = {
    get: vi.fn(async () => ({ ...persisted })),
    update: vi.fn(async (input: unknown) => {
      persisted = input as GlobalShortcutSettings
      return { ...persisted }
    })
  }
  const registered = new Set<string>()
  const conflicts = new Set<string>()
  const registry = {
    register: vi.fn((accelerator: string) => {
      if (
        conflicts.has(accelerator) ||
        [...registered].some((current) =>
          areShortcutAcceleratorsEquivalent(
            current,
            accelerator,
            platform
          )
        )
      ) {
        return false
      }
      registered.add(accelerator)
      return true
    }),
    unregister: vi.fn((accelerator: string) => {
      registered.delete(accelerator)
    })
  }
  const service = new ShortcutSettingsService(
    store,
    registry,
    vi.fn(),
    platform
  )
  return {
    service,
    store,
    registry,
    registered,
    conflicts,
    getPersisted: () => persisted
  }
}

describe('ShortcutSettingsService', () => {
  it('registers the persisted shortcut at startup and reports display state', async () => {
    const { service, registered } = createFixture()

    await expect(service.initialize()).resolves.toMatchObject({
      registered: true,
      registeredAccelerator: 'CommandOrControl+Shift+Space',
      displayAccelerator: 'Ctrl+Shift+Space',
      status: 'registered'
    })
    expect(registered).toEqual(
      new Set(['CommandOrControl+Shift+Space'])
    )
  })

  it('keeps the old working registration and setting after a conflict', async () => {
    const fixture = createFixture()
    await fixture.service.initialize()
    fixture.conflicts.add('Control+Alt+K')

    await expect(
      fixture.service.update({
        enabled: true,
        accelerator: 'Control+Alt+K'
      })
    ).resolves.toMatchObject({
      ok: false,
      error: 'conflict',
      snapshot: {
        settings: {
          enabled: true,
          accelerator: 'CommandOrControl+Shift+Space'
        },
        registered: true,
        status: 'registered'
      }
    })
    expect(fixture.store.update).not.toHaveBeenCalled()
    expect(fixture.registered).toEqual(
      new Set(['CommandOrControl+Shift+Space'])
    )
  })

  it.each(['disabled', 'conflict', 'failed'] as const)('reports an unavailable shortcut at startup when %s', async (status) => {
    const fixture = createFixture({
      enabled: status !== 'disabled',
      accelerator: 'CommandOrControl+Shift+Space'
    })
    if (status === 'conflict') fixture.registry.register.mockReturnValueOnce(false)
    if (status === 'failed') fixture.registry.register.mockImplementationOnce(() => { throw new Error('Registration failed') })

    await expect(fixture.service.initialize()).resolves.toMatchObject({
      registered: false,
      displayAccelerator: 'Ctrl+Shift+Space',
      status
    })
    expect(fixture.service.getSnapshot().registeredAccelerator).toBeUndefined()
    if (status === 'disabled') expect(fixture.registry.register).not.toHaveBeenCalled()
  })

  it.each([
    [
      'win32',
      'CommandOrControl+Shift+Space',
      'Control+Shift+Space'
    ],
    [
      'linux',
      'CmdOrCtrl+Shift+Space',
      'Control+Shift+Space'
    ],
    [
      'darwin',
      'CommandOrControl+Shift+Space',
      'Command+Shift+Space'
    ]
  ])(
    'updates physically equivalent aliases on %s without self-conflict',
    async (platform, initialAccelerator, nextAccelerator) => {
      const fixture = createFixture(
        {
          enabled: true,
          accelerator: initialAccelerator
        },
        platform
      )
      await fixture.service.initialize()
      fixture.registry.register.mockClear()

      await expect(
        fixture.service.update({
          enabled: true,
          accelerator: nextAccelerator
        })
      ).resolves.toMatchObject({
        ok: true,
        snapshot: {
          settings: { accelerator: nextAccelerator },
          registeredAccelerator: initialAccelerator,
          status: 'registered'
        }
      })
      expect(fixture.registry.register).not.toHaveBeenCalled()
      expect(fixture.getPersisted().accelerator).toBe(nextAccelerator)
      expect(fixture.registered).toEqual(
        new Set([initialAccelerator])
      )
    }
  )

  it('rolls back a newly registered shortcut when persistence fails', async () => {
    const fixture = createFixture()
    await fixture.service.initialize()
    fixture.store.update.mockRejectedValueOnce(new Error('disk full'))

    await expect(
      fixture.service.update({
        enabled: true,
        accelerator: 'Control+Alt+K'
      })
    ).resolves.toMatchObject({
      ok: false,
      error: 'save-failed',
      snapshot: {
        settings: {
          accelerator: 'CommandOrControl+Shift+Space'
        },
        registeredAccelerator: 'CommandOrControl+Shift+Space'
      }
    })
    expect(fixture.registered).toEqual(
      new Set(['CommandOrControl+Shift+Space'])
    )
  })

  it('persists disabling before removing the working registration', async () => {
    const fixture = createFixture()
    await fixture.service.initialize()

    await expect(
      fixture.service.update({
        enabled: false,
        accelerator: 'CommandOrControl+Shift+Space'
      })
    ).resolves.toMatchObject({
      ok: true,
      snapshot: {
        registered: false,
        status: 'disabled'
      }
    })
    expect(fixture.getPersisted().enabled).toBe(false)
    expect(fixture.registered).toEqual(new Set())
  })

  it('registers the saved shortcut only while its feature is available', async () => {
    const fixture = createFixture()
    await expect(fixture.service.initialize(false)).resolves.toMatchObject({
      settings: { enabled: true },
      registered: false,
      status: 'disabled'
    })
    expect(fixture.registry.register).not.toHaveBeenCalled()

    await fixture.service.setAvailable(true)
    expect(fixture.registered).toEqual(new Set(['CommandOrControl+Shift+Space']))
    await fixture.service.setAvailable(false)
    expect(fixture.registered).toEqual(new Set())

    // A shortcut chosen meanwhile is checked and saved, and registered later.
    fixture.conflicts.add('Control+Alt+K')
    await expect(fixture.service.update({ enabled: true, accelerator: 'Control+Alt+K' }))
      .resolves.toMatchObject({ ok: false, error: 'conflict' })
    await expect(fixture.service.update({ enabled: true, accelerator: 'Control+Alt+V' }))
      .resolves.toMatchObject({ ok: true, snapshot: { registered: false, status: 'disabled' } })
    expect(fixture.registered).toEqual(new Set())
    await fixture.service.setAvailable(true)
    expect(fixture.registered).toEqual(new Set(['Control+Alt+V']))
  })

  it('keeps the voice assistant shortcut and the in-app shortcuts apart', async () => {
    const assistant = createFixture({ enabled: false, accelerator: 'CommandOrControl+Alt+Space' })
    const main = createFixture()
    const service = new ShortcutSettingsService(
      main.store,
      main.registry,
      vi.fn(),
      'win32',
      { get: async () => ({ ...defaultInAppShortcutSettings }), update: async (input) => input as InAppShortcutSettings },
      assistant.service
    )
    await service.initialize()
    await expect(assistant.service.initialize()).resolves.toMatchObject({ registered: false, status: 'disabled' })

    // An in-app shortcut saved later is seen by the assistant shortcut, and the other way round.
    await service.updateInApp({ ...defaultInAppShortcutSettings, toggleSidebar: 'Control+J' })
    await expect(assistant.service.update({ enabled: true, accelerator: 'Control+J' }))
      .resolves.toMatchObject({ ok: false, error: 'in-app-conflict' })
    await expect(assistant.service.update({ enabled: true, accelerator: 'Control+Alt+V' }))
      .resolves.toMatchObject({ ok: true, snapshot: { registered: true } })
    await expect(service.updateInApp({ ...defaultInAppShortcutSettings, openSettings: 'Control+Alt+V' }))
      .resolves.toMatchObject({ ok: false, error: 'global-conflict', action: 'openSettings' })
  })

  describe('in-app shortcuts', () => {
    function createInAppFixture(platform = 'win32') {
      const fixture = createFixture(undefined, platform)
      let persisted: InAppShortcutSettings = { ...defaultInAppShortcutSettings }
      const inAppStore = {
        get: vi.fn(async () => ({ ...persisted })),
        update: vi.fn(async (input: unknown) => {
          persisted = input as InAppShortcutSettings
          return { ...persisted }
        })
      }
      const service = new ShortcutSettingsService(fixture.store, fixture.registry, vi.fn(), platform, inAppStore)
      return { ...fixture, service, inAppStore, getInApp: () => persisted }
    }

    it('loads saved in-app shortcuts at startup and falls back to defaults when unreadable', async () => {
      const fixture = createInAppFixture()
      fixture.inAppStore.get.mockResolvedValueOnce({ ...defaultInAppShortcutSettings, toggleSidebar: 'Control+J' })
      await expect(fixture.service.initialize()).resolves.toMatchObject({
        inApp: { toggleSidebar: 'Control+J' },
        defaultInApp: defaultInAppShortcutSettings
      })

      const broken = createInAppFixture()
      broken.inAppStore.get.mockRejectedValueOnce(new Error('read failed'))
      await expect(broken.service.initialize()).resolves.toMatchObject({
        inApp: defaultInAppShortcutSettings,
        status: 'registered'
      })
    })

    it('saves valid in-app shortcuts', async () => {
      const fixture = createInAppFixture()
      await fixture.service.initialize()
      const next = { ...defaultInAppShortcutSettings, searchConversations: 'CommandOrControl+Shift+F' }
      await expect(fixture.service.updateInApp(next)).resolves.toMatchObject({ ok: true, snapshot: { inApp: next } })
      expect(fixture.getInApp()).toEqual(next)
    })

    it.each([
      ['modifier-required', { toggleSidebar: 'Alt+B' }, 'toggleSidebar'],
      ['modifier-required', { toggleSidebar: 'Shift+B' }, 'toggleSidebar'],
      ['reserved', { searchConversations: 'CommandOrControl+V' }, 'searchConversations'],
      ['reserved', { searchConversations: 'Control+Shift+Z' }, 'searchConversations'],
      ['duplicate', { openSettings: 'Control+K' }, 'openSettings'],
      ['global-conflict', { openSettings: 'Control+Shift+Space' }, 'openSettings']
    ] as const)('rejects %s shortcuts without saving', async (error, change, action) => {
      const fixture = createInAppFixture()
      await fixture.service.initialize()
      await expect(
        fixture.service.updateInApp({ ...defaultInAppShortcutSettings, ...change })
      ).resolves.toMatchObject({ ok: false, error, action, snapshot: { inApp: defaultInAppShortcutSettings } })
      expect(fixture.inAppStore.update).not.toHaveBeenCalled()
    })

    it('allows an in-app shortcut equal to a disabled global shortcut', async () => {
      const fixture = createInAppFixture()
      await fixture.service.initialize()
      await fixture.service.update({ enabled: false, accelerator: 'CommandOrControl+Shift+Space' })
      await expect(
        fixture.service.updateInApp({ ...defaultInAppShortcutSettings, openSettings: 'CommandOrControl+Shift+Space' })
      ).resolves.toMatchObject({ ok: true })
    })

    it('rejects a global shortcut that an in-app shortcut already uses', async () => {
      const fixture = createInAppFixture()
      await fixture.service.initialize()
      await expect(
        fixture.service.update({ enabled: true, accelerator: 'Control+K' })
      ).resolves.toMatchObject({ ok: false, error: 'in-app-conflict' })
      expect(fixture.store.update).not.toHaveBeenCalled()
      expect(fixture.registered).toEqual(new Set(['CommandOrControl+Shift+Space']))
    })

    it('keeps the previous in-app shortcuts when saving fails', async () => {
      const fixture = createInAppFixture()
      await fixture.service.initialize()
      fixture.inAppStore.update.mockRejectedValueOnce(new Error('disk full'))
      await expect(
        fixture.service.updateInApp({ ...defaultInAppShortcutSettings, toggleSidebar: 'Control+J' })
      ).resolves.toMatchObject({ ok: false, error: 'save-failed', snapshot: { inApp: defaultInAppShortcutSettings } })
    })
  })
})
