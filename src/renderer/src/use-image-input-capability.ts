import { useEffect, useState } from 'react'
import type { AgentRuntimeSelection } from '../../shared/runtime-selection-contracts'

export type ImageInputCapability = 'supported' | 'unsupported' | 'unconfirmed'

/** Whether the model will see the draft's images; undefined until the current target has been checked. */
export function useImageInputCapability({ enabled, conversationId, selection, revision }: {
  enabled: boolean; conversationId: string; selection?: AgentRuntimeSelection; revision: string
}): ImageInputCapability | undefined {
  const selectionKey = JSON.stringify(selection ?? null)
  const target = `${conversationId}:${selectionKey}`
  const [result, setResult] = useState<{ target: string; capability: ImageInputCapability }>()
  useEffect(() => {
    if (!enabled) return
    let active = true
    const settle = (capability: ImageInputCapability): void => { if (active) setResult({ target, capability }) }
    void window.goodbuddy.context.imageCapability(conversationId, JSON.parse(selectionKey) ?? undefined)
      .then(({ supported }) => settle(supported ? 'supported' : 'unsupported'), () => settle('unconfirmed'))
    return () => { active = false }
  }, [enabled, conversationId, selectionKey, target, revision])
  // Adding an image re-checks the same target, so its last answer stays; another target's answer never shows.
  return result?.target === target ? result.capability : undefined
}
