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
