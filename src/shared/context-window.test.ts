import { describe, expect, it } from 'vitest'
import { estimateTextTokens, withTrailingMessageTokens } from './context-window'

describe('withTrailingMessageTokens', () => {
  const reported = {
    runtimeSelectionKey: 'opencode',
    contextTokens: 10_000,
    source: 'provider' as const,
    basis: 'model-call' as const,
    anchorMessageId: 'reply-1'
  }

  it('keeps the reported size when nothing follows the reply that made the call', () => {
    const messages = [
      { id: 'user-1', content: 'question' },
      { id: 'reply-1', content: 'answer' }
    ]
    expect(withTrailingMessageTokens(reported, messages)).toBe(reported)
  })

  it('adds an estimate for later messages and marks the total as estimated', () => {
    const later = '请继续，并解释一下上面的结果'
    const messages = [
      { id: 'reply-1', content: 'answer' },
      { id: 'user-2', content: later },
      // A reply that has not produced text yet adds nothing.
      { id: 'reply-2', content: '' }
    ]
    expect(withTrailingMessageTokens(reported, messages)).toEqual({
      ...reported,
      contextTokens: 10_000 + estimateTextTokens(later) + 4,
      source: 'estimated'
    })
  })

  it('leaves metrics without a known reply unchanged', () => {
    const messages = [{ id: 'user-2', content: 'later' }]
    const legacy = { ...reported, anchorMessageId: undefined }
    expect(withTrailingMessageTokens(legacy, messages)).toBe(legacy)
    expect(withTrailingMessageTokens(reported, messages)).toBe(reported)
  })
})
