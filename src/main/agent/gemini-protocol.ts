export type GeminiContent = {
  role: 'user' | 'model'
  parts: Array<Record<string, unknown>>
}

export type GeminiTool = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function textParts(value: unknown): Array<Record<string, unknown>> {
  if (typeof value === 'string') return [{ text: value }]
  if (!Array.isArray(value)) return []
  return (value as unknown[]).flatMap((part): Array<Record<string, unknown>> => {
    const item = record(part)
    if (!item) return []
    if (item.type === 'text' || item.type === 'input_text') {
      return typeof item.text === 'string' ? [{ text: item.text }] : []
    }
    if (item.type === 'image_url') {
      const image = record(item.image_url)
      const url = typeof image?.url === 'string' ? image.url : undefined
      if (!url?.startsWith('data:')) return []
      const match = /^data:([^;,]+);base64,(.+)$/u.exec(url)
      return match
        ? [{ inlineData: { mimeType: match[1], data: match[2] } }]
        : []
    }
    if (item.type === 'input_image' && typeof item.image_url === 'string') {
      const match = /^data:([^;,]+);base64,(.+)$/u.exec(item.image_url)
      return match
        ? [{ inlineData: { mimeType: match[1], data: match[2] } }]
        : []
    }
    return []
  })
}

/** Convert the small common message subset used by GoodBuddy to Gemini contents. */
export function toGeminiContents(
  messages: readonly Record<string, unknown>[]
): GeminiContent[] {
  const contents: GeminiContent[] = []
  for (const message of messages) {
    const role = message.role
    if (role === 'system') continue
    if (role === 'tool') {
      const toolCallId = typeof message.tool_name === 'string'
        ? message.tool_name
        : typeof message.tool_call_id === 'string'
          ? message.tool_call_id
          : 'tool'
      contents.push({
        role: 'user',
        parts: [{
          functionResponse: {
            name: toolCallId,
            response: { result: message.content ?? '' }
          }
        }]
      })
      continue
    }
    const targetRole = role === 'assistant' || role === 'model' ? 'model' : 'user'
    const parts = Array.isArray(message.parts)
      ? message.parts.flatMap((part) => {
          const item = record(part)
          return item ? [item] : []
        })
      : textParts(message.content)
    const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : []
    for (const call of toolCalls) {
      const item = record(call)
      const fn = record(item?.function)
      if (typeof fn?.name === 'string') {
        let args: unknown = {}
        try {
          args = typeof fn.arguments === 'string'
            ? JSON.parse(fn.arguments)
            : fn.arguments ?? {}
        } catch {
          args = {}
        }
        parts.push({ functionCall: { name: fn.name, args } })
      }
    }
    if (parts.length > 0) contents.push({ role: targetRole, parts })
  }
  return contents
}

export function createGeminiRequestBody(options: {
  model: string
  system?: string
  messages: readonly Record<string, unknown>[]
  tools?: readonly GeminiTool[]
  maxOutputTokens?: number
  stream?: boolean
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    contents: toGeminiContents(options.messages),
    ...(options.stream === false ? {} : {})
  }
  if (options.system) {
    body.systemInstruction = { parts: [{ text: options.system }] }
  }
  const generationConfig: Record<string, unknown> = {}
  if (options.maxOutputTokens !== undefined) {
    generationConfig.maxOutputTokens = options.maxOutputTokens
  }
  if (Object.keys(generationConfig).length > 0) body.generationConfig = generationConfig
  if (options.tools && options.tools.length > 0) {
    body.tools = [{
      functionDeclarations: options.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.inputSchema
      }))
    }]
  }
  return body
}

export function getGeminiTextDelta(value: unknown): string | undefined {
  const root = record(value)
  const candidate = Array.isArray(root?.candidates)
    ? record(root.candidates[0])
    : undefined
  const content = record(candidate?.content)
  const parts = Array.isArray(content?.parts) ? content.parts : []
  const text = parts
    .map((part) => record(part)?.text)
    .filter((item): item is string => typeof item === 'string')
    .join('')
  return text || undefined
}

export function getGeminiReasoningDelta(value: unknown): string | undefined {
  const root = record(value)
  const candidate = Array.isArray(root?.candidates)
    ? record(root.candidates[0])
    : undefined
  const content = record(candidate?.content)
  const parts = Array.isArray(content?.parts) ? content.parts : []
  const text = parts
    .filter((part) => record(part)?.thought === true)
    .map((part) => record(part)?.text)
    .filter((item): item is string => typeof item === 'string')
    .join('')
  return text || undefined
}

export function geminiResponseStopped(value: unknown): boolean {
  const root = record(value)
  const candidates = Array.isArray(root?.candidates) ? root.candidates : []
  const reason = record(candidates[0])?.finishReason
  return typeof reason === 'string' && reason !== 'FINISH_REASON_UNSPECIFIED'
}

export function getGeminiUsage(value: unknown): {
  inputTokens?: number
  outputTokens?: number
  reportedTotalTokens?: number
} {
  const usage = record(record(value)?.usageMetadata)
  const safe = (item: unknown): number | undefined =>
    Number.isSafeInteger(item) && (item as number) >= 0 ? item as number : undefined
  return {
    inputTokens: safe(usage?.promptTokenCount),
    outputTokens: safe(usage?.candidatesTokenCount),
    reportedTotalTokens: safe(usage?.totalTokenCount)
  }
}

export function getGeminiFunctionCalls(value: unknown): Array<{
  name: string
  args: Record<string, unknown>
}> {
  const root = record(value)
  const candidate = Array.isArray(root?.candidates)
    ? record(root.candidates[0])
    : undefined
  const content = record(candidate?.content)
  const parts = Array.isArray(content?.parts) ? content.parts : []
  return parts.flatMap((part) => {
    const call = record(record(part)?.functionCall)
    return typeof call?.name === 'string'
      ? [{ name: call.name, args: record(call.args) ?? {} }]
      : []
  })
}
