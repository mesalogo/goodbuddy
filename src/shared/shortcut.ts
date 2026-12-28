import { z } from 'zod'

export const defaultGlobalShortcutSettings = {
  enabled: true,
  accelerator: 'CommandOrControl+Shift+Space'
} as const

/** Starts or ends the voice assistant. Not set until the user records one, which enables it. */
export const defaultVoiceAssistantShortcutSettings = {
  enabled: false,
  accelerator: 'CommandOrControl+Alt+Space'
} as const

// Shortcuts handled inside the GoodBuddy window (see use-global-shortcuts.ts).
export const inAppShortcutActions = [
  'newConversation',
  'searchConversations',
  'toggleSidebar',
  'toggleConversationViewPanel',
  'openSettings'
] as const

export type InAppShortcutAction = (typeof inAppShortcutActions)[number]

export type InAppShortcutSettings = Record<InAppShortcutAction, string>

export const defaultInAppShortcutSettings: Readonly<InAppShortcutSettings> = {
  newConversation: 'CommandOrControl+N',
  searchConversations: 'CommandOrControl+K',
  toggleSidebar: 'CommandOrControl+B',
  toggleConversationViewPanel: 'CommandOrControl+G',
  openSettings: 'CommandOrControl+,'
}

// Punctuation keys accepted in accelerators, keyed by KeyboardEvent.code so a
// shortcut still matches when Shift or Option changes the produced character.
const punctuationKeysByCode = new Map<string, string>([
  ['Comma', ','],
  ['Period', '.'],
  ['Slash', '/'],
  ['Semicolon', ';'],
  ['Quote', "'"],
  ['BracketLeft', '['],
  ['BracketRight', ']'],
  ['Backslash', '\\'],
  ['Minus', '-'],
  ['Equal', '='],
  ['Backquote', '`']
])
const punctuationKeys = new Set(punctuationKeysByCode.values())

const modifierAliases = new Map<string, string>([
  ['cmdorctrl', 'CommandOrControl'],
  ['commandorcontrol', 'CommandOrControl'],
  ['cmd', 'Command'],
  ['command', 'Command'],
  ['control', 'Control'],
  ['ctrl', 'Control'],
  ['option', 'Alt'],
  ['alt', 'Alt'],
  ['altgr', 'AltGr'],
  ['shift', 'Shift'],
  ['super', 'Super'],
  ['meta', 'Super']
])

const keyAliases = new Map<string, string>([
  ['space', 'Space'],
  ['spacebar', 'Space'],
  ['esc', 'Escape'],
  ['escape', 'Escape'],
  ['return', 'Enter'],
  ['enter', 'Enter'],
  ['backspace', 'Backspace'],
  ['delete', 'Delete'],
  ['del', 'Delete'],
  ['insert', 'Insert'],
  ['home', 'Home'],
  ['end', 'End'],
  ['pageup', 'PageUp'],
  ['pagedown', 'PageDown'],
  ['tab', 'Tab'],
  ['up', 'Up'],
  ['arrowup', 'Up'],
  ['down', 'Down'],
  ['arrowdown', 'Down'],
  ['left', 'Left'],
  ['arrowleft', 'Left'],
  ['right', 'Right'],
  ['arrowright', 'Right']
])

export function canonicalizeShortcutAccelerator(
  accelerator: string
): string {
  const parts = accelerator
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.length < 2 || parts.length > 5) {
    throw new Error('Shortcut must contain modifiers and one key')
  }
  const modifiers: string[] = []
  let key: string | undefined
  for (const part of parts) {
    const normalized = part.toLowerCase()
    const modifier = modifierAliases.get(normalized)
    if (modifier) {
      if (modifiers.includes(modifier)) {
        throw new Error('Shortcut contains a duplicate modifier')
      }
      modifiers.push(modifier)
      continue
    }
    if (key) {
      throw new Error('Shortcut must contain exactly one non-modifier key')
    }
    const aliasedKey = keyAliases.get(normalized)
    if (aliasedKey) {
      key = aliasedKey
      continue
    }
    if (/^[a-z0-9]$/iu.test(part)) {
      key = part.toUpperCase()
      continue
    }
    if (punctuationKeys.has(part)) {
      key = part
      continue
    }
    const functionKey = /^f([1-9]|1\d|2[0-4])$/iu.exec(part)
    if (functionKey) {
      key = `F${functionKey[1]}`
      continue
    }
    throw new Error('Shortcut contains an unsupported key')
  }
  if (modifiers.length === 0 || !key) {
    throw new Error('Shortcut must contain modifiers and one key')
  }
  return [...modifiers, key].join('+')
}

export const shortcutAcceleratorSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .transform(canonicalizeShortcutAccelerator)

export const globalShortcutSettingsSchema = z
  .object({
    enabled: z.boolean(),
    accelerator: shortcutAcceleratorSchema
  })
  .strict()

export const globalShortcutSettingsUpdateSchema =
  globalShortcutSettingsSchema

export type GlobalShortcutSettings = z.infer<
  typeof globalShortcutSettingsSchema
>

export const inAppShortcutSettingsSchema = z
  .object(
    Object.fromEntries(
      inAppShortcutActions.map((action) => [action, shortcutAcceleratorSchema])
    ) as Record<InAppShortcutAction, typeof shortcutAcceleratorSchema>
  )
  .strict()

export type GlobalShortcutRegistrationStatus =
  | 'registered'
  | 'disabled'
  | 'conflict'
  | 'failed'

export type GlobalShortcutSettingsSnapshot = {
  settings: GlobalShortcutSettings
  defaultSettings: GlobalShortcutSettings
  inApp: InAppShortcutSettings
  defaultInApp: InAppShortcutSettings
  platform: string
  displayAccelerator: string
  registered: boolean
  registeredAccelerator?: string
  status: GlobalShortcutRegistrationStatus
}

export function areShortcutAcceleratorsEquivalent(
  left: string,
  right: string,
  platform: string
): boolean {
  const normalize = (accelerator: string): string => {
    const parts = canonicalizeShortcutAccelerator(accelerator).split('+')
    const key = parts.pop()
    const modifiers = parts
      .map((modifier) => {
        if (platform === 'darwin') {
          return modifier === 'CommandOrControl' ||
            modifier === 'Command'
            ? 'Command'
            : modifier
        }
        return modifier === 'CommandOrControl' ||
          modifier === 'Control'
          ? 'Control'
          : modifier
      })
      .sort()
    return [...modifiers, key].join('+')
  }
  return normalize(left) === normalize(right)
}

export type GlobalShortcutUpdateErrorCode =
  | 'conflict'
  | 'in-app-conflict'
  | 'registration-failed'
  | 'save-failed'

export type GlobalShortcutSettingsUpdateResult =
  | {
      ok: true
      snapshot: GlobalShortcutSettingsSnapshot
    }
  | {
      ok: false
      error: GlobalShortcutUpdateErrorCode
      snapshot: GlobalShortcutSettingsSnapshot
    }

export type InAppShortcutUpdateErrorCode =
  | 'modifier-required'
  | 'reserved'
  | 'duplicate'
  | 'global-conflict'
  | 'save-failed'

export type InAppShortcutSettingsUpdateResult =
  | {
      ok: true
      snapshot: GlobalShortcutSettingsSnapshot
    }
  | {
      ok: false
      error: InAppShortcutUpdateErrorCode
      action?: InAppShortcutAction
      snapshot: GlobalShortcutSettingsSnapshot
    }

const primaryModifiers = new Set([
  'CommandOrControl',
  'Control',
  'Command',
  'Super'
])

// Editing keys that text fields rely on; an in-app shortcut must not take them.
const reservedEditingKeys = new Set(['A', 'C', 'V', 'X', 'Z', 'Y'])

/**
 * Checks an in-app shortcut set: every shortcut needs Ctrl/Command (so typing,
 * Shift and Option/AltGr characters are never taken over), must not shadow a
 * text-editing shortcut, and must be unique. Returns the first problem found.
 */
export function validateInAppShortcuts(
  shortcuts: InAppShortcutSettings,
  platform: string
):
  | { error: 'modifier-required' | 'reserved' | 'duplicate'; action: InAppShortcutAction }
  | undefined {
  for (const [index, action] of inAppShortcutActions.entries()) {
    const parts = canonicalizeShortcutAccelerator(shortcuts[action]).split('+')
    const key = parts.at(-1)!
    const modifiers = parts.slice(0, -1)
    if (!modifiers.some((modifier) => primaryModifiers.has(modifier))) {
      return { error: 'modifier-required', action }
    }
    if (reservedEditingKeys.has(key) && !modifiers.includes('Alt')) {
      return { error: 'reserved', action }
    }
    for (const other of inAppShortcutActions.slice(0, index)) {
      if (areShortcutAcceleratorsEquivalent(shortcuts[other], shortcuts[action], platform)) {
        return { error: 'duplicate', action }
      }
    }
  }
  return undefined
}

export type ShortcutKeyboardEvent = {
  key: string
  code?: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}

const modifierKeyNames = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'OS'])

/** The accelerator key for a keydown, or undefined for modifiers and unsupported keys. */
export function shortcutKeyFromKeyboardEvent(
  event: Pick<ShortcutKeyboardEvent, 'key' | 'code'>
): string | undefined {
  const { key, code = '' } = event
  if (modifierKeyNames.has(key)) return undefined
  if (key === ' ') return 'Space'
  if (key.length === 1) {
    if (/^[a-z0-9]$/iu.test(key)) return key.toUpperCase()
    if (punctuationKeys.has(key)) return key
    // Shift or Option produced another character: fall back to the physical key.
    const letter = /^Key([A-Z])$/u.exec(code)
    if (letter) return letter[1]
    const digit = /^Digit(\d)$/u.exec(code)
    if (digit) return digit[1]
    return punctuationKeysByCode.get(code)
  }
  const aliased = keyAliases.get(key.toLowerCase())
  if (aliased) return aliased
  const functionKey = /^F([1-9]|1\d|2[0-4])$/u.exec(key)
  return functionKey ? key : undefined
}

/** Whether a keydown is exactly the given accelerator (no extra modifiers). */
export function keyboardEventMatchesShortcut(
  event: ShortcutKeyboardEvent,
  accelerator: string,
  platform: string
): boolean {
  let parts: string[]
  try {
    parts = canonicalizeShortcutAccelerator(accelerator).split('+')
  } catch {
    return false
  }
  const key = parts.pop()
  const expected = { ctrl: false, meta: false, alt: false, shift: false }
  for (const modifier of parts) {
    if (modifier === 'CommandOrControl') {
      if (platform === 'darwin') expected.meta = true
      else expected.ctrl = true
    } else if (modifier === 'Control') expected.ctrl = true
    else if (modifier === 'Command' || modifier === 'Super') expected.meta = true
    else if (modifier === 'Alt') expected.alt = true
    else if (modifier === 'Shift') expected.shift = true
    else return false
  }
  return (
    event.ctrlKey === expected.ctrl &&
    event.metaKey === expected.meta &&
    event.altKey === expected.alt &&
    event.shiftKey === expected.shift &&
    shortcutKeyFromKeyboardEvent(event) === key
  )
}

/**
 * Accelerator parts for a keydown while recording a shortcut. `accelerator` is
 * set once a non-modifier key completes a valid combination.
 */
export function recordShortcutFromKeyboardEvent(
  event: ShortcutKeyboardEvent,
  platform: string
): { preview: string; complete: boolean; accelerator?: string } {
  const isMac = platform === 'darwin'
  const key = shortcutKeyFromKeyboardEvent(event)
  const parts = [
    event.ctrlKey ? (isMac ? 'Control' : 'CommandOrControl') : undefined,
    event.metaKey ? (isMac ? 'Command' : 'Super') : undefined,
    event.altKey ? 'Alt' : undefined,
    event.shiftKey ? 'Shift' : undefined,
    key
  ].filter((part): part is string => Boolean(part))
  const preview = formatShortcutForDisplay(parts.join('+'), platform)
  if (modifierKeyNames.has(event.key)) return { preview, complete: false }
  try {
    return { preview, complete: true, accelerator: canonicalizeShortcutAccelerator(parts.join('+')) }
  } catch {
    return { preview, complete: true }
  }
}

export function formatShortcutForDisplay(
  accelerator: string,
  platform: string
): string {
  return accelerator
    .split('+')
    .map((key) => {
      if (key === 'CommandOrControl' || key === 'CmdOrCtrl') {
        return platform === 'darwin' ? 'Command' : 'Ctrl'
      }
      if (key === 'Control' || key === 'Ctrl') {
        return 'Ctrl'
      }
      if (key === 'Cmd' || key === 'Command') {
        return 'Command'
      }
      return key
    })
    .join('+')
}
