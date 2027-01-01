// @vitest-environment node
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { PiModelForwarder } from './pi-model-forwarder'
import type { ResolvedModelProfile } from '../runtime-settings-store'

const servers: Server[] = []
const forwarders: PiModelForwarder[] = []
afterEach(async () => {
  await Promise.all(forwarders.splice(0).map((forwarder) => forwarder.close()))
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))))
})

async function upstream(): Promise<{ url: string; seen: Array<{ path?: string; headers: Record<string, unknown>; body: Record<string, unknown> }> }> {
  const seen: Array<{ path?: string; headers: Record<string, unknown>; body: Record<string, unknown> }> = []
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => (raw += chunk))
    req.on('end', () => {
      seen.push({ path: req.url, headers: req.headers, body: JSON.parse(raw) as Record<string, unknown> })
      res.writeHead(200, { 'content-type': 'text/event-stream' }).end('data: ok\n\n')
    })
  })
  servers.push(server)
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen }
}

function profile(baseUrl: string, protocol: ResolvedModelProfile['protocol']): ResolvedModelProfile {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Test',
    baseUrl,
    modelName: 'real-model',
    protocol,
    authentication: 'api-key',
    apiKey: 'real-secret',
    requestHeaders: { 'x-tenant': 'team' },
    requestBody: { service_tier: 'flex' }
  }
}

describe('PiModelForwarder', () => {
  it('adds the real credential and profile customizations for Chat Completions', async () => {
    const target = await upstream()
    const forwarder = new PiModelForwarder(profile(`${target.url}/v1`, 'openai-chat-completions'), fetch)
    forwarders.push(forwarder)
    const endpoint = await forwarder.endpoint()
    expect(endpoint.api).toBe('openai-completions')
    expect(endpoint.apiKey).not.toContain('real-secret')
    const response = await fetch(`${endpoint.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${endpoint.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'host-model', messages: [], stream: true })
    })
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('data: ok\n\n')
    expect(target.seen[0]).toMatchObject({
      path: '/v1/chat/completions',
      headers: { authorization: 'Bearer real-secret', 'x-tenant': 'team' },
      body: { model: 'real-model', service_tier: 'flex', stream: true }
    })
  })

  it('uses x-api-key for Anthropic Messages and rejects callers without the loopback credential', async () => {
    const target = await upstream()
    const forwarder = new PiModelForwarder(profile(target.url, 'anthropic-messages'), fetch)
    forwarders.push(forwarder)
    const endpoint = await forwarder.endpoint()
    const send = (key: string, path = '/v1/messages') => fetch(`${endpoint.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'x-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'x', messages: [] })
    })
    expect((await send('wrong')).status).toBe(401)
    expect((await send(endpoint.apiKey, '/v1/chat/completions')).status).toBe(404)
    expect((await send(endpoint.apiKey)).status).toBe(200)
    expect(target.seen).toHaveLength(1)
    expect(target.seen[0]).toMatchObject({
      path: '/v1/messages',
      headers: { 'x-api-key': 'real-secret', 'anthropic-version': '2023-06-01' }
    })
  })

  it('forwards native Gemini paths and uses x-goog-api-key', async () => {
    const target = await upstream()
    const forwarder = new PiModelForwarder(
      profile(target.url, 'gemini-generate-content'),
      fetch
    )
    forwarders.push(forwarder)
    const endpoint = await forwarder.endpoint()
    expect(endpoint.api).toBe('google-generative-ai')
    // pi-ai's Gemini client appends `/models/...` to an already-versioned base.
    expect(endpoint.baseUrl).toMatch(/\/v1beta$/u)
    const response = await fetch(
      `${endpoint.baseUrl}/models/host-model:streamGenerateContent?alt=sse`,
      {
        method: 'POST',
        headers: {
          'x-goog-api-key': endpoint.apiKey,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] })
      }
    )
    expect(response.status).toBe(200)
    expect(target.seen[0]).toMatchObject({
      path: '/v1beta/models/real-model:streamGenerateContent?alt=sse',
      headers: {
        'x-goog-api-key': 'real-secret',
        authorization: 'Bearer real-secret',
        'x-tenant': 'team'
      }
    })
    expect(target.seen[0]?.body).not.toHaveProperty('model')
  })
})
