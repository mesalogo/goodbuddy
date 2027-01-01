import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import {
  mergeModelRequestBody,
  mergeModelRequestHeaders
} from '../../shared/model-request-customization'
import type { ResolvedModelProfile } from '../runtime-settings-store'
import { createAnthropicMessagesUrl } from './anthropic-endpoint'
import { createOpenAIChatCompletionsUrl, createOpenAIResponsesUrl } from './openai-endpoint'
import { createGeminiGenerateContentUrl, geminiApiKeyHeaders } from './gemini-endpoint'

const MAXIMUM_REQUEST_BYTES = 64 * 1024 * 1024

export type PiModelEndpoint = {
  /** Pi provider `api` value. */
  api: 'openai-completions' | 'openai-responses' | 'anthropic-messages' | 'google-generative-ai'
  baseUrl: string
  /** Loopback credential the Host sends back; never the real API key. */
  apiKey: string
}

export function piApiForProtocol(protocol: ResolvedModelProfile['protocol']): PiModelEndpoint['api'] {
  if (protocol === 'anthropic-messages') return 'anthropic-messages'
  if (protocol === 'openai-responses') return 'openai-responses'
  if (protocol === 'openai-chat-completions') return 'openai-completions'
  if (protocol === 'gemini-generate-content') return 'google-generative-ai'
  throw new Error('Pi 仅支持 Chat Completions、Responses、Anthropic Messages 或 Gemini 模型连接')
}

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of request as AsyncIterable<Buffer>) {
    total += chunk.length
    if (total > MAXIMUM_REQUEST_BYTES) throw new Error('Model request is too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, total)
}

/**
 * Loopback model endpoint for the Pi Host. The Host only knows a random
 * credential; this Main-side proxy adds the real key and profile customizations
 * and sends the request with Electron `net.fetch`, so system proxies apply.
 */
export class PiModelForwarder {
  readonly #secret = randomBytes(24).toString('base64url')
  readonly #fetch: typeof fetch
  #profile: ResolvedModelProfile
  #server?: Server
  #endpoint?: Promise<PiModelEndpoint>

  constructor(profile: ResolvedModelProfile, fetcher: typeof fetch) {
    this.#profile = profile
    this.#fetch = fetcher
  }

  endpoint(): Promise<PiModelEndpoint> {
    this.#endpoint ??= new Promise<PiModelEndpoint>((resolve, reject) => {
      const server = createServer((request, response) => {
        void this.#handle(request, response)
      })
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        this.#server = server
        const { port } = server.address() as AddressInfo
        const api = piApiForProtocol(this.#profile.protocol)
        const root = `http://127.0.0.1:${port}`
        resolve({
          api,
          // The Anthropic SDK appends `/v1/messages`; OpenAI clients append to
          // `/v1`; pi-ai's Gemini client expects an already-versioned base.
          baseUrl:
            api === 'anthropic-messages'
              ? root
              : api === 'google-generative-ai'
                ? `${root}/v1beta`
                : `${root}/v1`,
          apiKey: this.#secret
        })
      })
    })
    return this.#endpoint
  }

  #authorized(request: IncomingMessage): boolean {
    return (
      request.headers.authorization === `Bearer ${this.#secret}` ||
      request.headers['x-api-key'] === this.#secret ||
      // `@google/genai`, used by pi-ai for Gemini, sends only this header.
      request.headers['x-goog-api-key'] === this.#secret
    )
  }

  #upstream(path: string): URL | undefined {
    const pathname = path.split('?')[0] ?? ''
    const protocol = this.#profile.protocol
    if (protocol === 'anthropic-messages' && pathname === '/v1/messages') {
      return createAnthropicMessagesUrl(this.#profile.baseUrl)
    }
    if (protocol === 'openai-responses' && pathname === '/v1/responses') {
      return createOpenAIResponsesUrl(this.#profile.baseUrl)
    }
    if (protocol === 'openai-chat-completions' && pathname === '/v1/chat/completions') {
      return createOpenAIChatCompletionsUrl(this.#profile.baseUrl)
    }
    if (
      protocol === 'gemini-generate-content' &&
      /^\/v1beta\/models\/[^/]+:(?:generateContent|streamGenerateContent)$/u.test(pathname)
    ) {
      return createGeminiGenerateContentUrl(
        this.#profile.baseUrl,
        this.#profile.modelName,
        pathname.endsWith(':streamGenerateContent')
      )
    }
    return undefined
  }

  async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const controller = new AbortController()
    response.once('close', () => controller.abort())
    try {
      const upstream = this.#upstream(request.url ?? '')
      if (request.method !== 'POST' || !upstream) {
        response.writeHead(404).end()
        return
      }
      if (!this.#authorized(request)) {
        response.writeHead(401).end()
        return
      }
      const profile = this.#profile
      const anthropic = profile.protocol === 'anthropic-messages'
      const gemini = profile.protocol === 'gemini-generate-content'
      const body = JSON.parse((await readBody(request)).toString('utf8')) as Record<string, unknown>
      // Gemini carries the model in the URL path; its request body has no
      // `model` field and Google rejects unknown fields.
      const merged = mergeModelRequestBody(
        profile.requestBody ?? {},
        gemini ? body : { ...body, model: profile.modelName }
      )
      const headers = mergeModelRequestHeaders(profile.requestHeaders ?? {}, { 'content-type': 'application/json' })
      if (anthropic) {
        headers.set('anthropic-version', String(request.headers['anthropic-version'] ?? '2023-06-01'))
        const beta = request.headers['anthropic-beta']
        if (typeof beta === 'string') headers.set('anthropic-beta', beta)
      }
      if (profile.authentication === 'api-key' && profile.apiKey) {
        if (anthropic) headers.set('x-api-key', profile.apiKey)
        else if (gemini) {
          for (const [name, value] of Object.entries(geminiApiKeyHeaders(profile.baseUrl, profile.apiKey))) {
            headers.set(name, value)
          }
        } else headers.set('authorization', `Bearer ${profile.apiKey}`)
      }
      const upstreamResponse = await this.#fetch(upstream.toString(), {
        method: 'POST',
        headers: Object.fromEntries(headers.entries()),
        body: JSON.stringify(merged),
        signal: controller.signal,
        redirect: 'error'
      })
      response.writeHead(upstreamResponse.status, {
        'content-type': upstreamResponse.headers.get('content-type') ?? 'application/json'
      })
      if (upstreamResponse.body) {
        for await (const chunk of Readable.fromWeb(upstreamResponse.body as import('node:stream/web').ReadableStream<Uint8Array>)) {
          response.write(chunk)
        }
      }
      response.end()
    } catch (error) {
      if (controller.signal.aborted) {
        response.destroy()
        return
      }
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 300)
      if (!response.headersSent) {
        response.writeHead(502, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ error: { message: `GoodBuddy 模型转发失败：${message}` } }))
      } else {
        response.destroy()
      }
    }
  }

  async close(): Promise<void> {
    const server = this.#server
    this.#server = undefined
    this.#endpoint = undefined
    if (!server) return
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}
