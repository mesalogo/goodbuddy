import { describe, expect, it } from 'vitest'
import {
  reasoningOptions,
  reasoningRequestFields
} from './model-reasoning'

describe('model reasoning configuration', () => {
  it('keeps unknown models in automatic mode', () => {
    expect(
      reasoningOptions('custom-chat-model', 'openai-chat-completions')
    ).toEqual([{ value: 'auto', label: '自动' }])
  })

  it('uses the protocol and model rules for known models', () => {
    expect(
      reasoningOptions('deepseek-v4-flash', 'openai-chat-completions').map(
        (option) => option.value
      )
    ).toEqual(['auto', 'none', 'low', 'high', 'max'])
    expect(
      reasoningOptions('claude-opus-4-6', 'anthropic-messages').map(
        (option) => option.value
      )
    ).toEqual(['auto', 'low', 'medium', 'high', 'max'])
  })

  it('maps selected levels to protocol request fields', () => {
    expect(
      reasoningRequestFields('high', 'openai-chat-completions')
    ).toEqual({ reasoning_effort: 'high' })
    expect(
      reasoningRequestFields('medium', 'openai-responses')
    ).toEqual({ reasoning: { effort: 'medium' } })
    expect(
      reasoningRequestFields('none', 'anthropic-messages')
    ).toEqual({ thinking: { type: 'disabled' } })
  })

  it('does not overwrite an explicitly configured thinking field', () => {
    expect(
      reasoningRequestFields('high', 'openai-chat-completions', {
        reasoning_effort: 'low'
      })
    ).toEqual({})
  })
})
