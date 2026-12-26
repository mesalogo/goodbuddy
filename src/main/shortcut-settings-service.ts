import {
  areShortcutAcceleratorsEquivalent,
  defaultGlobalShortcutSettings,
  defaultInAppShortcutSettings,
  formatShortcutForDisplay,
  globalShortcutSettingsSchema,
  inAppShortcutActions,
  inAppShortcutSettingsSchema,
  validateInAppShortcuts,
  type GlobalShortcutRegistrationStatus,
  type GlobalShortcutSettings,
  type GlobalShortcutSettingsSnapshot,
  type GlobalShortcutSettingsUpdateResult,
  type InAppShortcutSettings,
  type InAppShortcutSettingsUpdateResult
} from '../shared/shortcut'

export interface GlobalShortcutRegistry {
  register(accelerator: string, callback: () => void): boolean
  unregister(accelerator: string): void
}

export interface ShortcutSettingsPersistence {
  get(): Promise<GlobalShortcutSettings>
  update(input: unknown): Promise<GlobalShortcutSettings>
}

export interface InAppShortcutSettingsPersistence {
  get(): Promise<InAppShortcutSettings>
  update(input: unknown): Promise<InAppShortcutSettings>
}

export class ShortcutSettingsService {
  private settings: GlobalShortcutSettings = {
    ...defaultGlobalShortcutSettings
  }
  private inApp: InAppShortcutSettings = { ...defaultInAppShortcutSettings }
  private registeredAccelerator?: string
  private status: GlobalShortcutRegistrationStatus = 'disabled'
  private updateQueue: Promise<void> = Promise.resolve()

  constructor(
    private readonly store: ShortcutSettingsPersistence,
    private readonly registry: GlobalShortcutRegistry,
    private readonly callback: () => void,
    private readonly platform: string,
    private readonly inAppStore?: InAppShortcutSettingsPersistence,
    /** The second global shortcut; in-app shortcuts are managed here for both. */
    readonly voiceAssistant?: ShortcutSettingsService
  ) {}

  async initialize(): Promise<GlobalShortcutSettingsSnapshot> {
    if (this.inAppStore) {
      try {
        this.inApp = await this.inAppStore.get()
      } catch {
        // Unreadable in-app shortcuts must not block startup; defaults apply.
        this.inApp = { ...defaultInAppShortcutSettings }
      }
    }
    if (this.voiceAssistant) this.voiceAssistant.inApp = this.inApp
    this.settings = await this.store.get()
    if (!this.settings.enabled) {
      this.status = 'disabled'
      return this.snapshot()
    }
    const result = this.tryRegister(this.settings.accelerator)
    if (result === 'registered') {
      this.registeredAccelerator = this.settings.accelerator
    }
    this.status = result
    return this.snapshot()
  }

  private tryRegister(
    accelerator: string
  ): Extract<
    GlobalShortcutRegistrationStatus,
    'registered' | 'conflict' | 'failed'
  > {
    try {
      return this.registry.register(accelerator, this.callback)
        ? 'registered'
        : 'conflict'
    } catch {
      return 'failed'
    }
  }

  snapshot(): GlobalShortcutSettingsSnapshot {
    return {
      settings: { ...this.settings },
      defaultSettings: { ...defaultGlobalShortcutSettings },
      inApp: { ...this.inApp },
      defaultInApp: { ...defaultInAppShortcutSettings },
      platform: this.platform,
      displayAccelerator: formatShortcutForDisplay(
        this.settings.accelerator,
        this.platform
      ),
      registered: this.registeredAccelerator !== undefined,
      ...(this.registeredAccelerator
        ? { registeredAccelerator: this.registeredAccelerator }
        : {}),
      status: this.status
    }
  }

  getSnapshot(): GlobalShortcutSettingsSnapshot {
    return this.snapshot()
  }

  update(input: unknown): Promise<GlobalShortcutSettingsUpdateResult> {
    const operation = this.updateQueue.then(
      async (): Promise<GlobalShortcutSettingsUpdateResult> => {
        const next = globalShortcutSettingsSchema.parse(input)
        const previous = this.settings
        const previousRegistered = this.registeredAccelerator
        const previousStatus = this.status

        if (!next.enabled) {
          try {
            await this.store.update(next)
          } catch {
            return {
              ok: false,
              error: 'save-failed',
              snapshot: this.snapshot()
            }
          }
          if (previousRegistered) {
            this.registry.unregister(previousRegistered)
          }
          this.settings = next
          this.registeredAccelerator = undefined
          this.status = 'disabled'
          return { ok: true, snapshot: this.snapshot() }
        }

        const keepsWorkingRegistration =
          previousRegistered !== undefined &&
          areShortcutAcceleratorsEquivalent(
            previousRegistered,
            next.accelerator,
            this.platform
          )
        // A registered global shortcut would swallow the in-app one.
        if (
          inAppShortcutActions.some((action) =>
            areShortcutAcceleratorsEquivalent(this.inApp[action], next.accelerator, this.platform)
          )
        ) {
          return {
            ok: false,
            error: 'in-app-conflict',
            snapshot: this.snapshot()
          }
        }
        if (!keepsWorkingRegistration) {
          const registration = this.tryRegister(next.accelerator)
          if (registration !== 'registered') {
            this.status = previousRegistered
              ? 'registered'
              : registration
            return {
              ok: false,
              error:
                registration === 'conflict'
                  ? 'conflict'
                  : 'registration-failed',
              snapshot: this.snapshot()
            }
          }
        }

        try {
          await this.store.update(next)
        } catch {
          if (!keepsWorkingRegistration) {
            this.registry.unregister(next.accelerator)
          }
          this.settings = previous
          this.registeredAccelerator = previousRegistered
          this.status = previousRegistered
            ? 'registered'
            : previousStatus
          return {
            ok: false,
            error: 'save-failed',
            snapshot: this.snapshot()
          }
        }

        if (previousRegistered && !keepsWorkingRegistration) {
          this.registry.unregister(previousRegistered)
        }
        this.settings = next
        this.registeredAccelerator = keepsWorkingRegistration
          ? previousRegistered
          : next.accelerator
        this.status = 'registered'
        return { ok: true, snapshot: this.snapshot() }
      }
    )
    this.updateQueue = operation.then(
      () => undefined,
      () => undefined
    )
    return operation
  }

  updateInApp(input: unknown): Promise<InAppShortcutSettingsUpdateResult> {
    const operation = this.updateQueue.then(
      async (): Promise<InAppShortcutSettingsUpdateResult> => {
        const next = inAppShortcutSettingsSchema.parse(input)
        const invalid = validateInAppShortcuts(next, this.platform)
        if (invalid) {
          return { ok: false, ...invalid, snapshot: this.snapshot() }
        }
        for (const settings of [this.settings, this.voiceAssistant?.settings]) {
          if (!settings?.enabled) continue
          const action = inAppShortcutActions.find((candidate) =>
            areShortcutAcceleratorsEquivalent(next[candidate], settings.accelerator, this.platform)
          )
          if (action) {
            return { ok: false, error: 'global-conflict', action, snapshot: this.snapshot() }
          }
        }
        try {
          this.inApp = this.inAppStore ? await this.inAppStore.update(next) : next
        } catch {
          return { ok: false, error: 'save-failed', snapshot: this.snapshot() }
        }
        if (this.voiceAssistant) this.voiceAssistant.inApp = this.inApp
        return { ok: true, snapshot: this.snapshot() }
      }
    )
    this.updateQueue = operation.then(
      () => undefined,
      () => undefined
    )
    return operation
  }
}
