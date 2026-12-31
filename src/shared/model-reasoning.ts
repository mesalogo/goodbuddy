import type { ModelProtocol } from './contracts'

export const reasoningEfforts = ['auto', 'none', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export type ReasoningEffort = (typeof reasoningEfforts)[number]

export type ReasoningOption = { value: ReasoningEffort; label: string }

const options = (values: readonly ReasoningEffort[]): ReasoningOption[] =>
  values.map((value) => ({
    value,
    label: ({ auto: '自动', none: '关闭', low: '低', medium: '中', high: '高', xhigh: '很高', max: '最高' } as const)[value]
  }))

export function reasoningOptions(modelName: string, protocol: ModelProtocol, baseUrl = ''): ReasoningOption[] {
  if (
    protocol === 'openai-images-generations' ||
    protocol === 'system-one' ||
    protocol === 'gemini-generate-content'
  ) return []
  const name = modelName.toLowerCase().replaceAll('.', '-')
  const isAlibaba = /aliyuncs\.com/iu.test(baseUrl)
  if (protocol === 'anthropic-messages') {
    if (/claude-(?:opus-5-5|opus-5-6|sonnet-5-5|sonnet-5-6|fable-5|mythos-5)/u.test(name)) return options(['auto', 'low', 'medium', 'high', 'xhigh', 'max'])
    if (/claude-(?:opus-4-6|sonnet-4-6)/u.test(name)) return options(['auto', 'low', 'medium', 'high', 'max'])
    if (/claude-/u.test(name)) return options(['auto', 'none', 'low', 'medium', 'high', 'xhigh', 'max'])
    return options(['auto'])
  }
  if (isAlibaba) return options(['auto'])
  if (/deepseek-(?:flash|v4-flash|v4-pro)/u.test(name)) return options(['auto', 'none', 'low', 'high', 'max'])
  if (/qwen3/u.test(name) && !/(?:thinking|instruct|coder)/u.test(name)) return options(['auto', 'none', 'high'])
  if (/qwen4-35b/u.test(name)) return options(['auto', 'none', 'low', 'high', 'xhigh'])
  if (/gpt-6-(?:sol|luna)/u.test(name) && protocol === 'openai-responses') return options(['auto', 'none', 'low', 'medium', 'high', 'xhigh', 'max'])
  if (/gpt-6-(?:astra|1-sol|3-astra)/u.test(name) && protocol === 'openai-responses') return options(['auto', 'low', 'medium', 'high', 'xhigh', 'max'])
  if (/gpt-5-?[456]/u.test(name)) return options(['auto', 'none', 'low', 'medium', 'high', 'xhigh', 'max'])
  return options(['auto'])
}

export function reasoningRequestFields(
  effort: ReasoningEffort | undefined,
  protocol: ModelProtocol,
  customBody: Record<string, unknown> = {}
): Record<string, unknown> {
  if (
    !effort ||
    effort === 'auto' ||
    protocol === 'openai-images-generations' ||
    protocol === 'system-one' ||
    protocol === 'gemini-generate-content'
  ) return {}
  const customKeys = Object.keys(customBody).map((key) => key.toLowerCase())
  if (customKeys.some((key) => ['reasoning', 'reasoning_effort', 'thinking', 'output_config', 'enable_thinking', 'think', 'chat_template_kwargs'].includes(key))) return {}
  if (protocol === 'anthropic-messages') {
    return effort === 'none'
      ? { thinking: { type: 'disabled' } }
      : { thinking: { type: 'adaptive' }, output_config: { effort } }
  }
  return protocol === 'openai-responses'
    ? { reasoning: { effort } }
    : { reasoning_effort: effort }
}
