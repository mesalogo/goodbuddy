export function createGeminiGenerateContentUrl(
  baseUrl: string,
  model: string,
  stream = true
): URL {
  const url = new URL(baseUrl)
  const path = url.pathname.replace(/\/+$/u, '')
  const modelPath = model.replace(/^models\//u, '')
  const versionPath = path.endsWith('/v1beta') || path.endsWith('/v1')
    ? path
    : `${path}/v1beta`
  url.pathname = `${versionPath}/models/${encodeURIComponent(modelPath)}:${
    stream ? 'streamGenerateContent' : 'generateContent'
  }`
  if (stream) url.search = '?alt=sse'
  else url.search = ''
  url.hash = ''
  return url
}

/**
 * Base URL expected by SDKs that append `/models/{model}:generateContent`.
 * GoodBuddy profiles intentionally accept either the service root or an
 * already-versioned Gemini endpoint, so normalize both forms here.
 */
export function createGeminiApiBaseUrl(baseUrl: string): string {
  const url = new URL(baseUrl)
  url.hash = ''
  const path = url.pathname.replace(/\/+$/u, '')
  if (!path.endsWith('/v1beta') && !path.endsWith('/v1')) {
    url.pathname = `${path}/v1beta`
  } else {
    url.pathname = path
  }
  return url.toString().replace(/\/$/u, '')
}
