import { useCallback, useEffect, useMemo, useState } from 'react'

type Task = { id: string; conversationId?: string; parentTaskId?: string; status: string }
type Outcome = 'completed' | 'failed'

const idsWith = (outcomes: ReadonlyMap<string, Outcome>, outcome: Outcome): ReadonlySet<string> =>
  new Set([...outcomes].flatMap(([id, item]) => item === outcome ? [id] : []))

export const unviewedOutcomesStorageKey = 'goodbuddy.unviewed-outcomes.v1'

function loadOutcomes(): ReadonlyMap<string, Outcome> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(unviewedOutcomesStorageKey) ?? '{}')
    return new Map(Object.entries(stored ?? {}).filter((entry): entry is [string, Outcome] =>
      entry[1] === 'completed' || entry[1] === 'failed'))
  } catch {
    return new Map()
  }
}

// The marks outlive a restart; the task history itself is a baseline, not unread work.
export function useUnviewedCompletions(tasks: readonly Task[], viewedConversationId?: string): {
  completedConversationIds: ReadonlySet<string>
  /** Runs that failed or broke off; stopping a run on purpose is not a failure. */
  failedConversationIds: ReadonlySet<string>
  markConversationCompleted: (id: string) => void
  clearConversationCompleted: (id: string) => void
} {
  const [outcomes, setOutcomes] = useState(loadOutcomes)
  const [previousTasks, setPreviousTasks] = useState(tasks)
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden')
  useEffect(() => {
    const update = (): void => setVisible(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  useEffect(() => {
    try {
      localStorage.setItem(unviewedOutcomesStorageKey, JSON.stringify(Object.fromEntries(outcomes)))
    } catch {
      // Without storage the marks last until the window closes.
    }
  }, [outcomes])
  let next = outcomes
  if (previousTasks !== tasks) {
    const previous = new Map(previousTasks.map(task => [task.id, task.status]))
    const changed = new Map(outcomes)
    for (const task of tasks) {
      if (!task.conversationId || task.parentTaskId || previous.get(task.id) === task.status) continue
      if (task.status === 'running' || task.status === 'waiting_approval') changed.delete(task.conversationId)
      else if (!previous.has(task.id)) continue
      else if (task.status === 'completed') changed.set(task.conversationId, 'completed')
      else if (task.status === 'failed' || task.status === 'interrupted') changed.set(task.conversationId, 'failed')
    }
    if (changed.size !== outcomes.size || [...changed].some(([id, outcome]) => outcomes.get(id) !== outcome)) next = changed
    setPreviousTasks(tasks)
  }
  if (visible && viewedConversationId && next.has(viewedConversationId)) {
    const remaining = new Map(next)
    remaining.delete(viewedConversationId)
    next = remaining
  }
  if (next !== outcomes) setOutcomes(next)
  const markConversationCompleted = useCallback((id: string) => {
    setOutcomes(current => current.get(id) === 'completed' ? current : new Map(current).set(id, 'completed'))
  }, [])
  const clearConversationCompleted = useCallback((id: string) => {
    setOutcomes(current => {
      if (!current.has(id)) return current
      const remaining = new Map(current)
      remaining.delete(id)
      return remaining
    })
  }, [])
  const completedConversationIds = useMemo(() => idsWith(next, 'completed'), [next])
  const failedConversationIds = useMemo(() => idsWith(next, 'failed'), [next])
  return { completedConversationIds, failedConversationIds, markConversationCompleted, clearConversationCompleted }
}
