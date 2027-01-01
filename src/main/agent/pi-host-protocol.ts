import { z } from 'zod'
import { PI_HOST_PROTOCOL, PI_HOST_PROTOCOL_VERSION } from './pi-host-constants'

export { PI_HOST_PROTOCOL, PI_HOST_PROTOCOL_VERSION }

/**
 * Messages between Main and the Pi Host UtilityProcess (src/main/pi-host-bootstrap.ts).
 * Every message carries the protocol name and version; the Host side trusts Main.
 */

const textSchema = (max: number) => z.string().max(max)

export const piHostModelSchema = z
  .object({
    api: z.enum(['openai-completions', 'openai-responses', 'anthropic-messages', 'google-generative-ai']),
    baseUrl: z.string().url(),
    apiKey: z.string().min(1).max(256),
    modelId: z.string().min(1).max(256),
    name: z.string().min(1).max(256),
    supportsImageInput: z.boolean(),
    contextWindow: z.number().int().positive(),
    maxTokens: z.number().int().positive()
  })
  .strict()
export type PiHostModel = z.infer<typeof piHostModelSchema>

export const piHostMcpServerSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9_]{0,40}$/u),
    url: z.string().url(),
    headers: z.record(z.string(), z.string().max(4_096))
  })
  .strict()
export type PiHostMcpServer = z.infer<typeof piHostMcpServerSchema>

export type PiHostCommand =
  | {
      type: 'start'
      bundlePath: string
      agentDir: string
      model: PiHostModel
      tools: string[]
      /** Pi compacts when context > contextWindow - reserveTokens; omitted keeps Pi's default. */
      compactionReserveTokens?: number
    }
  | {
      type: 'prompt'
      sessionKey: string
      requestId: string
      /** Per-turn thinking level. Omitting keeps the profile/host default. */
      reasoningEffort?: 'none' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
      workspace: string
      skillDirectories: string[]
      instructions: string
      text: string
      images: Array<{ data: string; mimeType: string }>
      mcpServers: PiHostMcpServer[]
    }
  | { type: 'abort'; sessionKey: string }
  | { type: 'answer'; questionId: string; value?: string }
  | { type: 'release'; sessionKey: string }
  | { type: 'shutdown' }

export const piHostEventSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), delta: textSchema(200_000) }).strict(),
  z.object({ kind: z.literal('reasoning'), delta: textSchema(200_000) }).strict(),
  z
    .object({
      kind: z.literal('tool'),
      callId: textSchema(256),
      name: textSchema(256),
      state: z.enum(['running', 'completed', 'failed']),
      input: textSchema(20_000).optional(),
      output: textSchema(20_000).optional()
    })
    .strict(),
  z
    .object({
      kind: z.literal('usage'),
      callId: textSchema(256),
      input: z.number().int().min(0),
      output: z.number().int().min(0),
      cacheRead: z.number().int().min(0),
      cacheWrite: z.number().int().min(0),
      total: z.number().int().min(0).optional(),
      // Errored or aborted calls are still billed but do not describe the context.
      excludeFromContext: z.literal(true).optional()
    })
    .strict(),
  z
    .object({
      kind: z.literal('compaction'),
      state: z.enum(['started', 'completed', 'failed']),
      tokensBefore: z.number().int().min(0).optional(),
      tokensAfter: z.number().int().min(0).optional()
    })
    .strict(),
  z.object({ kind: z.literal('status'), message: textSchema(400) }).strict()
])
export type PiHostEvent = z.infer<typeof piHostEventSchema>

const envelope = { protocol: z.literal(PI_HOST_PROTOCOL), version: z.literal(PI_HOST_PROTOCOL_VERSION) }

export const piHostMessageSchema = z.discriminatedUnion('type', [
  z.object({ ...envelope, type: z.literal('ready'), piVersion: textSchema(64), tools: z.array(textSchema(128)).max(256) }).strict(),
  z.object({ ...envelope, type: z.literal('fatal'), message: textSchema(2_000) }).strict(),
  z.object({ ...envelope, type: z.literal('event'), requestId: textSchema(64), event: piHostEventSchema }).strict(),
  z
    .object({
      ...envelope,
      type: z.literal('question'),
      requestId: textSchema(64),
      questionId: textSchema(64),
      kind: z.literal('confirm').optional(),
      title: textSchema(4_000),
      options: z.array(textSchema(500)).max(50),
      allowText: z.boolean()
    })
    .strict(),
  z.object({ ...envelope, type: z.literal('question-cancelled'), requestId: textSchema(64), questionId: textSchema(64) }).strict(),
  z
    .object({
      ...envelope,
      type: z.literal('settled'),
      requestId: textSchema(64),
      stopReason: z.enum(['stop', 'aborted', 'error']),
      error: textSchema(2_000).optional()
    })
    .strict()
])
export type PiHostMessage = z.infer<typeof piHostMessageSchema>

export function piHostCommand(command: PiHostCommand): PiHostCommand & { protocol: string; version: number } {
  return { protocol: PI_HOST_PROTOCOL, version: PI_HOST_PROTOCOL_VERSION, ...command }
}
