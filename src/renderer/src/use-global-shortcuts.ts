import { useEffect, useLayoutEffect, useRef } from 'react'
import {
  defaultInAppShortcutSettings,
  formatShortcutForDisplay,
  inAppShortcutActions,
  keyboardEventMatchesShortcut,
  type InAppShortcutAction,
  type InAppShortcutSettings
} from '../../shared/shortcut'

type GlobalShortcutActions = {
  platform: string
  shortcuts?: InAppShortcutSettings
  newConversation: () => void
  openConversationSearch: () => void
  toggleSidebar: () => void
  toggleConversationViewPanel: () => void
  openSettings: () => void
  // In the workbench layout the conversation column exists only on the chat page.
  conversationColumnAvailable: boolean
}

// In-app shortcuts work everywhere in the window, including text fields: every
// configurable shortcut needs Ctrl/Command and may not take a text-editing key
// (see validateInAppShortcuts), so they never collide with typing. They yield
// to an active input method, to AltGr characters, and to handlers that already
// consumed the key (such as the shortcut recorder).
export function useGlobalShortcuts(actions: GlobalShortcutActions): {
  labels: Record<InAppShortcutAction, string>
} {
  const latest = useRef(actions)
  useLayoutEffect(() => {
    latest.current = actions
  })
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      if ((!event.ctrlKey && !event.metaKey) || event.getModifierState?.('AltGraph')) return
      const current = latest.current
      const shortcuts = current.shortcuts ?? defaultInAppShortcutSettings
      const action = inAppShortcutActions.find((candidate) =>
        keyboardEventMatchesShortcut(event, shortcuts[candidate], current.platform)
      )
      if (!action) return
      if (
        (action === 'searchConversations' || action === 'toggleSidebar') &&
        !current.conversationColumnAvailable
      ) {
        return
      }
      event.preventDefault()
      if (action === 'newConversation') current.newConversation()
      else if (action === 'searchConversations') current.openConversationSearch()
      else if (action === 'toggleSidebar') current.toggleSidebar()
      else if (action === 'toggleConversationViewPanel') current.toggleConversationViewPanel()
      else current.openSettings()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])
  const shortcuts = actions.shortcuts ?? defaultInAppShortcutSettings
  return {
    labels: Object.fromEntries(
      inAppShortcutActions.map((action) => [
        action,
        formatShortcutForDisplay(shortcuts[action], actions.platform)
      ])
    ) as Record<InAppShortcutAction, string>
  }
}
