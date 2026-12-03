import { describe, expect, it } from 'vitest'
import {
  areShortcutAcceleratorsEquivalent,
  canonicalizeShortcutAccelerator,
  defaultInAppShortcutSettings,
  formatShortcutForDisplay,
  globalShortcutSettingsSchema,
  keyboardEventMatchesShortcut,
  recordShortcutFromKeyboardEvent,
  validateInAppShortcuts,
  type ShortcutKeyboardEvent
} from './shortcut'

describe('formatShortcutForDisplay', () => {
  it.each([
    ['win32', 'Ctrl+Shift+Space'],
    ['linux', 'Ctrl+Shift+Space'],
    ['darwin', 'Command+Shift+Space']
  ])('formats the launcher accelerator for %s', (platform, expected) => {
    expect(
      formatShortcutForDisplay(
        'CommandOrControl+Shift+Space',
        platform
      )
    ).toBe(expected)
  })

  it('canonicalizes recorder and typed accelerator aliases', () => {
    expect(canonicalizeShortcutAccelerator('ctrl + shift + space')).toBe(
      'Control+Shift+Space'
    )
    expect(
      globalShortcutSettingsSchema.parse({
        enabled: true,
        accelerator: 'cmdorctrl+alt+k'
      })
    ).toEqual({
      enabled: true,
      accelerator: 'CommandOrControl+Alt+K'
    })
  })

  it.each(['Space', 'Control+Shift', 'Control+A+B', 'Control+Nope'])(
    'rejects invalid accelerator %s',
    (accelerator) => {
      expect(() =>
        canonicalizeShortcutAccelerator(accelerator)
      ).toThrow()
    }
  )

  it.each([
    ['win32', 'CmdOrCtrl+Shift+K', 'Control+Shift+K', true],
    ['linux', 'Control+Shift+K', 'CommandOrControl+Shift+K', true],
    ['darwin', 'CmdOrCtrl+Shift+K', 'Command+Shift+K', true],
    ['darwin', 'Control+Shift+K', 'Command+Shift+K', false]
  ])(
    'compares physical accelerator aliases on %s',
    (platform, left, right, expected) => {
      expect(
        areShortcutAcceleratorsEquivalent(left, right, platform)
      ).toBe(expected)
    }
  )
})

const keydown = (key: string, modifiers: Partial<ShortcutKeyboardEvent> = {}, code?: string): ShortcutKeyboardEvent => ({
  key,
  ...(code ? { code } : {}),
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...modifiers
})

describe('in-app shortcut keys', () => {
  it('accepts punctuation keys such as the settings comma', () => {
    expect(canonicalizeShortcutAccelerator('cmdorctrl+,')).toBe('CommandOrControl+,')
    expect(canonicalizeShortcutAccelerator('ctrl+shift+/')).toBe('Control+Shift+/')
  })

  it.each([
    [keydown('k', { ctrlKey: true }), 'CommandOrControl+K', 'win32', true],
    [keydown('K', { ctrlKey: true, shiftKey: true }), 'CommandOrControl+K', 'win32', false],
    [keydown('k', { ctrlKey: true, shiftKey: true }), 'CommandOrControl+Shift+K', 'win32', true],
    [keydown('k', { metaKey: true }), 'CommandOrControl+K', 'darwin', true],
    [keydown('k', { ctrlKey: true }), 'CommandOrControl+K', 'darwin', false],
    [keydown('k', { ctrlKey: true }), 'Control+K', 'darwin', true],
    [keydown(',', { ctrlKey: true }), 'CommandOrControl+,', 'win32', true],
    [keydown('<', { ctrlKey: true, shiftKey: true }, 'Comma'), 'CommandOrControl+Shift+,', 'win32', true],
    [keydown('!', { ctrlKey: true, shiftKey: true }, 'Digit1'), 'Control+Shift+1', 'win32', true],
    [keydown('˚', { metaKey: true, altKey: true }, 'KeyK'), 'Command+Alt+K', 'darwin', true],
    [keydown('k', { ctrlKey: true, altKey: true }), 'CommandOrControl+K', 'win32', false]
  ])('matches keydown %# against %s on %s', (event, accelerator, platform, expected) => {
    expect(keyboardEventMatchesShortcut(event, accelerator, platform)).toBe(expected)
  })

  it('records accelerators from keydowns, ignoring bare modifiers', () => {
    expect(recordShortcutFromKeyboardEvent(keydown('Control', { ctrlKey: true }), 'win32')).toEqual({
      preview: 'Ctrl',
      complete: false
    })
    expect(recordShortcutFromKeyboardEvent(keydown(',', { ctrlKey: true }), 'win32')).toMatchObject({
      accelerator: 'CommandOrControl+,'
    })
    expect(recordShortcutFromKeyboardEvent(keydown('k', { ctrlKey: true, metaKey: true }), 'darwin')).toMatchObject({
      preview: 'Ctrl+Command+K',
      accelerator: 'Control+Command+K'
    })
    expect(recordShortcutFromKeyboardEvent(keydown('k'), 'win32')).toEqual({ preview: 'K', complete: true })
  })

  it.each([
    [{ toggleSidebar: 'Alt+B' }, 'modifier-required'],
    [{ toggleSidebar: 'CommandOrControl+C' }, 'reserved'],
    [{ toggleSidebar: 'CommandOrControl+Alt+C' }, undefined],
    [{ toggleSidebar: 'Control+N' }, 'duplicate'],
    [{}, undefined]
  ])('validates in-app shortcut set %#', (change, error) => {
    expect(validateInAppShortcuts({ ...defaultInAppShortcutSettings, ...change }, 'win32')?.error).toBe(error)
  })

  it('treats Control and Command as different shortcuts on macOS', () => {
    expect(validateInAppShortcuts({ ...defaultInAppShortcutSettings, toggleSidebar: 'Control+N' }, 'darwin')).toBeUndefined()
  })
})
