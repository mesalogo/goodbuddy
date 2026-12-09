import type { MagicNoteQuestionStreamEvent } from '../../shared/magic-notes-contracts'

// One IPC subscription for streamed note answers, routed by request ID.
const listeners = new Map<string, (delta: string) => void>()
let unsubscribe: (() => void) | undefined

function dispatch(event: MagicNoteQuestionStreamEvent): void {
  listeners.get(event.requestId)?.(event.delta)
}

/** Receives the text deltas of one question; returns an unsubscribe function. */
export function subscribeQuestionStream(requestId: string, listener: (delta: string) => void): () => void {
  listeners.set(requestId, listener)
  unsubscribe ??= window.goodbuddy.magicNotes.onQuestionEvent?.(dispatch)
  return () => {
    if (listeners.get(requestId) === listener) listeners.delete(requestId)
    if (listeners.size === 0) { unsubscribe?.(); unsubscribe = undefined }
  }
}
