export type AppNotificationTone = 'success' | 'info' | 'error'

export type AppNotificationInput = {
  tone: AppNotificationTone
  message: string
  dedupeKey?: string
}

export type AppNotification = {
  id: string
  message: string
  tone: AppNotificationTone
  revision: number
}

export type AppNotificationAction = AppNotificationInput | { dismiss: string }

export function appNotificationReducer(
  current: AppNotification[],
  action: AppNotificationAction
): AppNotification[] {
  if ('dismiss' in action) {
    return current.filter((notification) => notification.id !== action.dismiss)
  }
  const message = action.message.slice(0, 2_000)
  const id = action.dedupeKey ?? `${action.tone}:${message}`
  const existing = current.find((notification) => notification.id === id)
  if (
    existing?.tone === 'error' &&
    action.tone === 'error' &&
    existing.message === message
  ) {
    return current
  }
  const updated = [
    ...current.filter((notification) => notification.id !== id),
    {
      id,
      message,
      tone: action.tone,
      revision: (existing?.revision ?? 0) + 1
    }
  ]
  const errors = updated.filter((notification) => notification.tone === 'error')
  const transient = updated
    .filter((notification) => notification.tone !== 'error')
    .slice(-4)
  return [...errors, ...transient]
}
