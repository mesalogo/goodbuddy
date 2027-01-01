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

function dataUrlPart(url: string): Array<Record<string, unknown>> {
  const match = /^data:([^;,]+);base64,(.+)$/u.exec(url)
  return match
    ? [{ inlineData: { mimeType: match[1], data: match[2] } }]
    : []
}

function textParts(value: unknown): Array<Record<string, unknown>> {
  // Gemini rejects empty text parts, so blank strings are dropped here.
  if (typeof value === 'string') return value ? [{ text: value }] : []
  if (!Array.isArray(value)) return []
  return (value as unknown[]).flatMap((part): Array<Record<string, unknown>> => {
    const item = record(part)
    if (!item) return []
    if (item.type === 'text' || item.type === 'input_text') {
      return typeof item.text === 'string' && item.text ? [{ text: item.text }] : []
    }
    if (item.type === 'image_url') {
      const image = record(item.image_url)
      return typeof image?.url === 'string' ? dataUrlPart(image.url) : []
    }
    if (item.type === 'input_image' && typeof item.image_url === 'string') {
      return dataUrlPart(item.image_url)
    }
    return []
  })
}

/**
 * Gemini requires the function responses that answer one model turn to be
 * sent together, and tolerates adjacent turns of the same role poorly, so
 * adjacent contents with the same role are merged into one turn.
 */
function mergeAdjacentRoles(contents: GeminiContent[]): GeminiContent[] {
  const merged: GeminiContent[] = []
  for (const content of contents) {
    const previous = merged[merged.length - 1]
    if (previous && previous.role === content.role) {
      previous.parts.push(...content.parts)
    } else {
      merged.push({ role: content.role, parts: [...content.parts] })
    }
  }
  return merged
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
      // Gemini matches a functionResponse to its functionCall by name; a
      // GoodBuddy tool-call id is never a valid function name.
      const name = typeof message.tool_name === 'string' && message.tool_name
        ? message.tool_name
        : 'tool'
      contents.push({
        role: 'user',
        parts: [{
          functionResponse: {
            name,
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
          return item ? [{ ...item }] : []
        })
      : textParts(message.content)
    const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : []
    for (const call of toolCalls) {
      const item = record(call)
      const fn = record(item?.function)
      if (typeof fn?.name === 'string') {
        let args: unknown
        try {
          args = typeof fn.arguments === 'string'
            ? JSON.parse(fn.arguments)
            : fn.arguments ?? {}
        } catch {
          args = {}
        }
        parts.push({ functionCall: { name: fn.name, args: record(args) ?? {} } })
      }
    }
    if (parts.length > 0) contents.push({ role: targetRole, parts })
  }
  return mergeAdjacentRoles(contents)
}

const SCHEMA_MAX_DEPTH = 24
const SCHEMA_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'array', 'object'])
const SCHEMA_FORMATS: Readonly<Record<string, ReadonlySet<string>>> = {
  string: new Set(['enum', 'date-time']),
  integer: new Set(['int32', 'int64']),
  number: new Set(['float', 'double'])
}
const SCHEMA_NUMBER_KEYS = [
  'minItems', 'maxItems', 'minLength', 'maxLength',
  'minimum', 'maximum', 'minProperties', 'maxProperties'
] as const

function resolveSchemaReference(
  root: Record<string, unknown>,
  reference: string
): Record<string, unknown> | undefined {
  const match = /^#\/(\$defs|definitions)\/([^/]+)$/u.exec(reference)
  if (!match) return undefined
  return record(record(root[match[1]!])?.[decodeURIComponent(match[2]!)])
}

/**
 * Gemini's `parameters` accept an OpenAPI subset, not full JSON Schema: keys
 * such as `$schema`, `additionalProperties`, `$ref` or unsupported formats
 * make the whole request fail. Reduce MCP-style schemas to that subset.
 */
function sanitizeSchemaNode(
  value: unknown,
  root: Record<string, unknown>,
  depth: number
): Record<string, unknown> | undefined {
  let node = record(value)
  if (!node) return undefined
  if (depth > SCHEMA_MAX_DEPTH) return { type: 'object' }
  if (Array.isArray(node.allOf) && node.allOf.length === 1) {
    node = { ...record(node.allOf[0]), ...node, allOf: undefined }
  }
  if (typeof node.$ref === 'string') {
    const target = resolveSchemaReference(root, node.$ref)
    if (!target) return {}
    node = { ...target, ...node, $ref: undefined }
  }
  const result: Record<string, unknown> = {}
  let type: string | undefined
  if (typeof node.type === 'string') {
    type = node.type.toLowerCase()
  } else if (Array.isArray(node.type)) {
    const types = node.type
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.toLowerCase())
    if (types.includes('null')) result.nullable = true
    const concrete = types.filter((item) => item !== 'null')
    if (concrete.length === 1) {
      type = concrete[0]
    } else if (concrete.length > 1) {
      result.anyOf = concrete
        .filter((item) => SCHEMA_TYPES.has(item))
        .map((item) => ({ type: item }))
    }
  }
  if (type === 'null') {
    result.nullable = true
    type = undefined
  }
  if (type && SCHEMA_TYPES.has(type)) result.type = type
  if (typeof node.title === 'string') result.title = node.title
  if (typeof node.description === 'string') result.description = node.description
  if (node.nullable === true) result.nullable = true
  if (
    typeof node.format === 'string' &&
    type &&
    SCHEMA_FORMATS[type]?.has(node.format)
  ) {
    result.format = node.format
  }
  const enumValues = Array.isArray(node.enum)
    ? node.enum
    : node.const !== undefined
      ? [node.const]
      : undefined
  if (
    enumValues &&
    enumValues.length > 0 &&
    enumValues.every((item) => typeof item === 'string')
  ) {
    result.enum = enumValues
    if (!result.type) result.type = 'string'
  }
  for (const key of SCHEMA_NUMBER_KEYS) {
    if (typeof node[key] === 'number' && Number.isFinite(node[key])) {
      result[key] = node[key]
    }
  }
  if (typeof node.pattern === 'string') result.pattern = node.pattern
  const properties = record(node.properties)
  if (properties) {
    const sanitized: Record<string, unknown> = {}
    for (const [name, property] of Object.entries(properties)) {
      sanitized[name] = sanitizeSchemaNode(property, root, depth + 1) ?? {}
    }
    if (Object.keys(sanitized).length > 0) {
      result.properties = sanitized
      if (!result.type) result.type = 'object'
      if (Array.isArray(node.required)) {
        const required = node.required.filter(
          (name): name is string =>
            typeof name === 'string' &&
            Object.prototype.hasOwnProperty.call(sanitized, name)
        )
        if (required.length > 0) result.required = required
      }
    }
  }
  const items = Array.isArray(node.items) ? node.items[0] : node.items
  if (items !== undefined) {
    result.items = sanitizeSchemaNode(items, root, depth + 1) ?? {}
    if (!result.type) result.type = 'array'
  } else if (result.type === 'array') {
    result.items = { type: 'string' }
  }
  const alternatives = Array.isArray(node.anyOf)
    ? node.anyOf
    : Array.isArray(node.oneOf)
      ? node.oneOf
      : undefined
  if (alternatives && !result.anyOf) {
    const options = alternatives.flatMap((option) => {
      const optionRecord = record(option)
      if (optionRecord?.type === 'null') {
        result.nullable = true
        return []
      }
      const sanitized = sanitizeSchemaNode(option, root, depth + 1)
      return sanitized && Object.keys(sanitized).length > 0 ? [sanitized] : []
    })
    if (options.length === 1 && !result.type) {
      Object.assign(result, options[0], result.nullable ? { nullable: true } : {})
    } else if (options.length > 1) {
      result.anyOf = options
    }
  }
  return result
}

/** Gemini-compatible function parameters, or undefined when the tool takes none. */
export function toGeminiFunctionParameters(
  schema: Record<string, unknown>
): Record<string, unknown> | undefined {
  const sanitized = sanitizeSchemaNode(schema, schema, 0)
  // Gemini rejects OBJECT parameters with no properties; omit them instead.
  if (!sanitized || !record(sanitized.properties)) return undefined
  return { ...sanitized, type: 'object' }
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
    contents: toGeminiContents(options.messages)
  }
  if (options.system) {
    body.systemInstruction = { parts: [{ text: options.system }] }
  }
  if (options.maxOutputTokens !== undefined) {
    body.generationConfig = { maxOutputTokens: options.maxOutputTokens }
  }
  if (options.tools && options.tools.length > 0) {
    body.tools = [{
      functionDeclarations: options.tools.map((tool) => {
        const parameters = toGeminiFunctionParameters(tool.inputSchema)
        return {
          name: tool.name,
          description: tool.description,
          ...(parameters ? { parameters } : {})
        }
      })
    }]
  }
  return body
}

function candidateParts(value: unknown): Array<Record<string, unknown>> {
  const root = record(value)
  const candidate = Array.isArray(root?.candidates)
    ? record(root.candidates[0])
    : undefined
  const content = record(candidate?.content)
  const parts = Array.isArray(content?.parts) ? content.parts : []
  return parts.flatMap((part) => {
    const item = record(part)
    return item ? [item] : []
  })
}

/** Visible answer text; thought summaries (`thought: true`) are excluded. */
export function getGeminiTextDelta(value: unknown): string | undefined {
  const text = candidateParts(value)
    .filter((part) => part.thought !== true)
    .map((part) => part.text)
    .filter((item): item is string => typeof item === 'string')
    .join('')
  return text || undefined
}

export function getGeminiReasoningDelta(value: unknown): string | undefined {
  const text = candidateParts(value)
    .filter((part) => part.thought === true)
    .map((part) => part.text)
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

/** A finish reason that means the answer is unusable rather than complete. */
export function getGeminiIncompleteReason(value: unknown): string | undefined {
  const root = record(value)
  const blockReason = record(root?.promptFeedback)?.blockReason
  if (typeof blockReason === 'string' && blockReason !== 'BLOCK_REASON_UNSPECIFIED') {
    return blockReason
  }
  const candidates = Array.isArray(root?.candidates) ? root.candidates : []
  const reason = record(candidates[0])?.finishReason
  return typeof reason === 'string' &&
    reason !== 'STOP' &&
    reason !== 'FINISH_REASON_UNSPECIFIED' &&
    reason !== 'MAX_TOKENS'
    ? reason
    : undefined
}

export function getGeminiUsage(value: unknown): {
  inputTokens?: number
  outputTokens?: number
  reportedTotalTokens?: number
} {
  const usage = record(record(value)?.usageMetadata)
  const safe = (item: unknown): number | undefined =>
    Number.isSafeInteger(item) && (item as number) >= 0 ? item as number : undefined
  const candidates = safe(usage?.candidatesTokenCount)
  const thoughts = safe(usage?.thoughtsTokenCount)
  return {
    inputTokens: safe(usage?.promptTokenCount),
    // Thinking tokens are billed as output but reported separately.
    outputTokens: candidates === undefined && thoughts === undefined
      ? undefined
      : (candidates ?? 0) + (thoughts ?? 0),
    reportedTotalTokens: safe(usage?.totalTokenCount)
  }
}

/**
 * Function-call parts exactly as the model sent them. Gemini 3 models attach
 * a `thoughtSignature` that must be echoed back with the call in the next
 * request, or the follow-up request is rejected.
 */
export function getGeminiFunctionCallParts(
  value: unknown
): Array<Record<string, unknown>> {
  return candidateParts(value).flatMap((part) => {
    const call = record(part.functionCall)
    if (typeof call?.name !== 'string') return []
    return [{
      ...part,
      functionCall: { ...call, args: record(call.args) ?? {} }
    }]
  })
}

export function getGeminiFunctionCalls(value: unknown): Array<{
  name: string
  args: Record<string, unknown>
}> {
  return getGeminiFunctionCallParts(value).map((part) => {
    const call = record(part.functionCall)!
    return { name: call.name as string, args: record(call.args) ?? {} }
  })
}

/**
 * Aggregate a non-streamed Gemini response. Some gateways ignore `alt=sse`
 * and answer `streamGenerateContent` with a JSON array of chunks, others
 * with a single GenerateContentResponse object.
 */
export function aggregateGeminiResponse(value: unknown): {
  text: string
  reasoning: string
  functionCallParts: Array<Record<string, unknown>>
  usage: ReturnType<typeof getGeminiUsage>
  stopped: boolean
  incompleteReason?: string
} {
  const chunks = Array.isArray(value) ? value : [value]
  let text = ''
  let reasoning = ''
  let stopped = false
  let incompleteReason: string | undefined
  let usage: ReturnType<typeof getGeminiUsage> = {}
  const functionCallParts: Array<Record<string, unknown>> = []
  for (const chunk of chunks) {
    text += getGeminiTextDelta(chunk) ?? ''
    reasoning += getGeminiReasoningDelta(chunk) ?? ''
    functionCallParts.push(...getGeminiFunctionCallParts(chunk))
    const chunkUsage = getGeminiUsage(chunk)
    if (Object.values(chunkUsage).some((item) => item !== undefined)) {
      usage = chunkUsage
    }
    stopped ||= geminiResponseStopped(chunk)
    incompleteReason ??= getGeminiIncompleteReason(chunk)
  }
  return { text, reasoning, functionCallParts, usage, stopped, incompleteReason }
}
