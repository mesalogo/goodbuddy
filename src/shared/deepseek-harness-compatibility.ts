import { createGeminiApiBaseUrl } from './gemini-endpoint'

type DeepSeekHarnessModelProfile = {
  baseUrl: string
  protocol: string
  authentication: string
}

/**
 * Wire protocols the controlled Harness can call, named as DSH's pi-ai adapter
 * names them. The adapter also offers `google-generative-ai` for native Gemini
 * GenerateContent connections.
 */
export const deepSeekHarnessApis = [
  'openai-completions',
  'openai-responses',
  'anthropic-messages',
  'google-generative-ai'
] as const

export type DeepSeekHarnessApi = (typeof deepSeekHarnessApis)[number]

const apiForProtocol: Readonly<Record<string, DeepSeekHarnessApi>> = {
  'openai-chat-completions': 'openai-completions',
  'openai-responses': 'openai-responses',
  'anthropic-messages': 'anthropic-messages',
  'gemini-generate-content': 'google-generative-ai'
}

/** The DSH API for a GoodBuddy connection protocol, or undefined when DSH cannot call it. */
export function deepSeekHarnessApiForProtocol(
  protocol: string
): DeepSeekHarnessApi | undefined {
  return apiForProtocol[protocol]
}

/**
 * The base URL pi-ai expects. Its OpenAI providers take the same `/v1` base as
 * GoodBuddy connections; the Anthropic SDK appends `/v1/messages` itself, while
 * GoodBuddy accepts an Anthropic base with or without `/v1`, so drop it here.
 * pi-ai's Gemini client appends `/models/...` to an already-versioned base.
 */
export function deepSeekHarnessProviderBaseUrl(
  baseUrl: string,
  api: DeepSeekHarnessApi
): string {
  if (api === 'google-generative-ai') return createGeminiApiBaseUrl(baseUrl)
  if (api !== 'anthropic-messages') return baseUrl
  const url = new URL(baseUrl)
  url.hash = ''
  url.pathname = url.pathname.replace(/\/+$/u, '').replace(/\/v1$/u, '')
  // `new URL` renders an empty path as "/"; drop it so the SDK's "/v1/messages" joins cleanly.
  return url.toString().replace(/\/(?=\?|$)/u, '')
}

export function isDeepSeekHarnessCompatibleBaseUrl(
  value: string
): boolean {
  try {
    const url = new URL(value)
    return (
      Boolean(url.hostname) &&
      (url.protocol === 'http:' || url.protocol === 'https:')
    )
  } catch {
    return false
  }
}

/** API-key connections over OpenAI Chat Completions, OpenAI Responses or Anthropic Messages. */
export function isDeepSeekHarnessModelProfile(
  profile: DeepSeekHarnessModelProfile
): boolean {
  return (
    deepSeekHarnessApiForProtocol(profile.protocol) !== undefined &&
    profile.authentication === 'api-key' &&
    isDeepSeekHarnessCompatibleBaseUrl(profile.baseUrl)
  )
}
