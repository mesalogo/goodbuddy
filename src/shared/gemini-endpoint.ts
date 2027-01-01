function trimmedPath(url: URL): string {
  return url.pathname.replace(/\/+$/u, '')
}

function hasApiVersion(path: string): boolean {
  return path.endsWith('/v1beta') || path.endsWith('/v1')
}

export function createGeminiGenerateContentUrl(
  baseUrl: string,
  model: string,
  stream = true
): URL {
  const url = new URL(baseUrl)
  const path = trimmedPath(url)
  const modelPath = model.replace(/^models\//u, '')
  const versionPath = hasApiVersion(path) ? path : `${path}/v1beta`
  url.pathname = `${versionPath}/models/${encodeURIComponent(modelPath)}:${
    stream ? 'streamGenerateContent' : 'generateContent'
  }`
  url.search = stream ? '?alt=sse' : ''
  url.hash = ''
  return url
}

/**
 * Base URL expected by SDKs that append `/models/{model}:generateContent`
 * (`@ai-sdk/google`, pi-ai). GoodBuddy profiles accept either the service
 * root or an already-versioned Gemini endpoint, so normalize both forms.
 */
export function createGeminiApiBaseUrl(baseUrl: string): string {
  const url = new URL(baseUrl)
  url.hash = ''
  url.search = ''
  const path = trimmedPath(url)
  url.pathname = hasApiVersion(path) ? path : `${path}/v1beta`
  return url.toString().replace(/\/$/u, '')
}

/**
 * Service root expected by `@google/genai`, which appends `/{apiVersion}`
 * itself (for example through `GOOGLE_GEMINI_BASE_URL`).
 */
export function createGeminiServiceRootUrl(baseUrl: string): string {
  const url = new URL(baseUrl)
  url.hash = ''
  url.search = ''
  url.pathname = trimmedPath(url).replace(/\/v1(?:beta)?$/u, '')
  return url.toString().replace(/\/$/u, '')
}

/**
 * Google's own endpoints interpret any `Authorization: Bearer` header as an
 * OAuth token and reject the request when it holds an API key, even if
 * `x-goog-api-key` is valid. Gemini-compatible gateways often expect the
 * bearer form instead, so it is only added for non-Google hosts.
 */
export function geminiApiKeyHeaders(
  baseUrl: string,
  apiKey: string
): Record<string, string> {
  let googleHost: boolean
  try {
    const hostname = new URL(baseUrl).hostname.toLowerCase()
    googleHost = hostname === 'googleapis.com' || hostname.endsWith('.googleapis.com')
  } catch {
    googleHost = false
  }
  return googleHost
    ? { 'x-goog-api-key': apiKey }
    : { 'x-goog-api-key': apiKey, authorization: `Bearer ${apiKey}` }
}

/** Native Gemini model-call path, with the optional SSE query used by SDKs. */
export const GEMINI_MODEL_CALL_PATH_PATTERN =
  /^\/v1beta\/models\/[A-Za-z0-9._~%-]{1,256}:(?:generateContent|streamGenerateContent)(?:\?alt=sse)?$/u

export function isGeminiStreamingPath(path: string): boolean {
  return /:streamGenerateContent(?:\?|$)/u.test(path)
}
