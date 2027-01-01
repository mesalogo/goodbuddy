import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentPromptModelProfile } from '../shared/model-bridge-contracts'
import { REMOTE_MODEL_GATEWAY_LIMITS } from '../shared/remote-model-gateway-contracts'
import {
  AgentModelCallLedger,
  AgentModelGateway,
  AgentModelGatewayError,
  createAgentModelCallId,
  type ModelCallLedger
} from './agent-model-gateway'

const temporary: string[] = []
const secret = 'provider-secret-never-persist'

function gate() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}

async function drain(result: { response: { body: AsyncIterable<Uint8Array> } }): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  for await (const chunk of result.response.body) chunks.push(chunk)
  return Buffer.concat(chunks)
}

function setup(fetcher: typeof fetch) {
  const root = mkdtempSync(join(tmpdir(), 'goodbuddy-agent-model-'))
  temporary.push(root)
  mkdirSync(join(root, 'state'), { mode: 0o700 })
  const path = join(root, 'state', 'calls.sqlite')
  const ledger = new AgentModelCallLedger(path)
  return {
    path,
    ledger,
    gateway: new AgentModelGateway({ ledger, fetcher })
  }
}

const profile: AgentPromptModelProfile = {
  profileId: 'profile-1',
  modelProfileDigest: `sha256:${'a'.repeat(64)}`,
  provider: 'openai',
  baseUrl: 'https://provider.example/v1',
  model: 'model-1',
  protocol: 'openai-responses',
  authentication: 'api-key',
  apiKey: secret,
  capabilities: { imageInput: false },
  limits: {
    maximumOutputTokens: 4_096,
    requestTimeoutMilliseconds: 5_000
  }
}

const request = {
  method: 'POST' as const,
  path: '/v1/responses' as const,
  headers: { 'content-type': 'application/json' },
  bodyBase64: Buffer.from(JSON.stringify({ model: 'model-1' })).toString(
    'base64'
  )
}

const context = {
  bindingId: 'binding-1',
  operationId: 'operation-1',
  promptSequence: 0,
  roundIndex: 0,
  profileDigest: profile.modelProfileDigest,
  profile
}

afterEach(() => {
  for (const path of temporary.splice(0)) {
    rmSync(path, { recursive: true, force: true })
  }
})

describe('AgentModelGateway', () => {
  it('awaits host claim, completion and delivery before their dependent actions', async () => {
    const claimGate = gate()
    const completeGate = gate()
    const deliveryGate = gate()
    const ledger: ModelCallLedger = {
      claim: vi.fn(() => claimGate.promise), complete: vi.fn(() => completeGate.promise),
      delivered: vi.fn(() => deliveryGate.promise), outcomeUnknown: vi.fn(), get: vi.fn(), close: vi.fn()
    }
    const fetcher = vi.fn<typeof fetch>(async () => new Response('{}'))
    const gateway = new AgentModelGateway({ ledger, fetcher })
    const pending = gateway.dispatch(context, request, new AbortController().signal)
    await Promise.resolve()
    expect(fetcher).not.toHaveBeenCalled()
    claimGate.resolve()
    const result = await pending
    expect(ledger.complete).not.toHaveBeenCalled()
    const drained = vi.fn()
    const body = drain(result).then(drained)
    await vi.waitFor(() => expect(ledger.complete).toHaveBeenCalledOnce())
    expect(drained).not.toHaveBeenCalled()
    await expect(result.acknowledgeDelivery()).rejects.toMatchObject({ code: 'conflict' })
    completeGate.resolve()
    await body
    const acknowledged = vi.fn()
    const delivery = result.acknowledgeDelivery().then(acknowledged)
    await Promise.resolve()
    expect(acknowledged).not.toHaveBeenCalled()
    deliveryGate.resolve()
    await delivery
    expect(acknowledged).toHaveBeenCalledOnce()
  })

  it.each(['claim', 'complete', 'delivered'] as const)('propagates a rejected host %s without claiming success', async method => {
    const failure = new Error('storage unavailable')
    const ledger: ModelCallLedger = {
      claim: vi.fn(), complete: vi.fn(), delivered: vi.fn(), outcomeUnknown: vi.fn(), get: vi.fn(), close: vi.fn(),
      [method]: vi.fn(async () => { throw failure })
    }
    const fetcher = vi.fn<typeof fetch>(async () => new Response('{}'))
    const gateway = new AgentModelGateway({ ledger, fetcher })
    const pending = gateway.dispatch(context, request, new AbortController().signal)
    if (method === 'claim') await expect(pending).rejects.toBe(failure)
    else if (method === 'complete') await expect(drain(await pending)).rejects.toBe(failure)
    else {
      const result = await pending
      await drain(result)
      await expect(result.acknowledgeDelivery()).rejects.toBe(failure)
    }
    expect(fetcher).toHaveBeenCalledTimes(method === 'claim' ? 0 : 1)
  })

  it('settles cancellation during claim only after recording uncertainty, without dispatch', async () => {
    const claimGate = gate()
    const unknownGate = gate()
    const ledger: ModelCallLedger = {
      claim: () => claimGate.promise, complete: vi.fn(), delivered: vi.fn(),
      outcomeUnknown: vi.fn(() => unknownGate.promise), get: vi.fn(), close: vi.fn()
    }
    const fetcher = vi.fn<typeof fetch>()
    const gateway = new AgentModelGateway({ ledger, fetcher })
    const controller = new AbortController()
    const settled = vi.fn()
    const pending = gateway.dispatch(context, request, controller.signal).catch(error => { settled(); throw error })
    const rejected = expect(pending).rejects.toMatchObject({ code: 'cancelled' })
    controller.abort()
    claimGate.resolve()
    await vi.waitFor(() => expect(ledger.outcomeUnknown).toHaveBeenCalledOnce())
    expect(fetcher).not.toHaveBeenCalled()
    expect(settled).not.toHaveBeenCalled()
    unknownGate.resolve()
    await rejected
  })

  it('keeps an unbounded provider request alive past 30 minutes and still cancels it', async () => {
    vi.useFakeTimers()
    let providerSignal: AbortSignal | undefined
    const { gateway, ledger } = setup(vi.fn<typeof fetch>(async (_url, init) => {
      providerSignal = init!.signal!
      return await new Promise<Response>((_resolve, reject) => {
        providerSignal!.addEventListener('abort', () => reject(providerSignal!.reason), { once: true })
      })
    }))
    try {
      const controller = new AbortController()
      const pending = gateway.dispatch({ ...context, profile: { ...profile, limits: {} } }, request, controller.signal)
      const rejected = expect(pending).rejects.toMatchObject({ code: 'cancelled' })
      await vi.advanceTimersByTimeAsync(31 * 60_000)
      expect(providerSignal?.aborted).toBe(false)
      controller.abort()
      await rejected
    } finally {
      ledger.close()
      vi.useRealTimers()
    }
  })

  it.each([undefined, 128_000])('preserves runtime output hints without an invented token default: %s', async (tokens) => {
    const payload = { model: 'model-1', ...(tokens === undefined ? {} : { max_output_tokens: tokens }) }
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      expect(JSON.parse(String(init?.body))).toEqual(payload)
      return new Response('x'.repeat(1024 * 1024))
    })
    const { gateway, ledger } = setup(fetcher)
    try {
      const result = await gateway.dispatch(
        { ...context, profile: { ...profile, limits: {} } },
        { ...request, bodyBase64: Buffer.from(JSON.stringify(payload)).toString('base64') },
        new AbortController().signal
      )
      expect((await drain(result)).length).toBe(1024 * 1024)
      await result.acknowledgeDelivery()
    } finally {
      ledger.close()
    }
  })

  it('dispatches a stable call exactly once and records delivery ACK without persisting credentials', async () => {
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      expect(new Headers(init?.headers).get('authorization')).toBe(
        `Bearer ${secret}`
      )
      expect(JSON.parse(String(init?.body))).toMatchObject({
        max_output_tokens: 4_096
      })
      return new Response(JSON.stringify({ id: 'response-1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    })
    const { gateway, ledger, path } = setup(fetcher)
    const result = await gateway.dispatch(
      context,
      request,
      new AbortController().signal
    )
    await drain(result)
    await result.acknowledgeDelivery()
    await expect(
      gateway.dispatch(context, request, new AbortController().signal)
    ).rejects.toMatchObject({ code: 'already-dispatched' })
    expect(fetcher).toHaveBeenCalledOnce()
    ledger.close()
    expect(readFileSync(path).includes(Buffer.from(secret))).toBe(false)
  })

  it.each([
    ['/v1beta/models/sdk-model:streamGenerateContent?alt=sse', 'streamGenerateContent?alt=sse'],
    ['/v1beta/models/sdk-model:generateContent', 'generateContent']
  ])('routes Gemini %s to the profile model with the matching method', async (path, method) => {
    const fetcher = vi.fn<typeof fetch>(async (url, init) => {
      expect(String(url)).toBe(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:${method}`
      )
      const headers = new Headers(init?.headers)
      expect(headers.get('x-goog-api-key')).toBe(secret)
      // Google rejects an API key presented as an OAuth bearer token.
      expect(headers.get('authorization')).toBeNull()
      expect(JSON.parse(String(init?.body))).toMatchObject({
        generationConfig: { maxOutputTokens: 4_096 }
      })
      return new Response('{}')
    })
    const { gateway, ledger } = setup(fetcher)
    const geminiProfile: AgentPromptModelProfile = {
      ...profile,
      provider: 'google',
      baseUrl: 'https://generativelanguage.googleapis.com',
      model: 'gemini-2.5-flash',
      protocol: 'gemini-generate-content'
    }
    const result = await gateway.dispatch(
      { ...context, profile: geminiProfile },
      {
        ...request,
        path,
        bodyBase64: Buffer.from(
          JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] })
        ).toString('base64')
      } as never,
      new AbortController().signal
    )
    await drain(result)
    await result.acknowledgeDelivery()
    expect(fetcher).toHaveBeenCalledOnce()
    ledger.close()
  })

  it('caps provider output hints at the prompt-scoped limit', async () => {
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      expect(JSON.parse(String(init?.body))).toMatchObject({
        max_output_tokens: 4_096
      })
      return new Response(JSON.stringify({ id: 'response-1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    })
    const { gateway, ledger } = setup(fetcher)
    const result = await gateway.dispatch(
      context,
      {
        ...request,
        bodyBase64: Buffer.from(
          JSON.stringify({
            model: 'model-1',
            max_output_tokens: 32_000
          })
        ).toString('base64')
      },
      new AbortController().signal
    )
    await drain(result)
    await result.acknowledgeDelivery()
    expect(fetcher).toHaveBeenCalledOnce()
    ledger.close()
  })

  it('merges trusted profile request customization without overriding Runtime fields', async () => {
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      const headers = new Headers(init?.headers)
      expect(headers.get('x-tenant-id')).toBe('agent-tenant')
      expect(headers.get('authorization')).toBe(`Bearer ${secret}`)
      expect(JSON.parse(String(init?.body))).toEqual({
        max_output_tokens: 4_096,
        metadata: { source: 'goodbuddy' },
        model: 'model-1',
        temperature: 0.8
      })
      return new Response('{}')
    })
    const { gateway, ledger } = setup(fetcher)
    const customizedProfile: AgentPromptModelProfile = {
      ...profile,
      requestHeaders: {
        'x-tenant-id': 'agent-tenant'
      },
      requestBody: {
        temperature: 0.2,
        metadata: { source: 'goodbuddy' }
      }
    }
    const result = await gateway.dispatch(
      {
        ...context,
        profile: customizedProfile
      },
      {
        ...request,
        bodyBase64: Buffer.from(
          JSON.stringify({
            model: 'model-1',
            temperature: 0.8
          })
        ).toString('base64')
      },
      new AbortController().signal
    )

    await drain(result)
    await result.acknowledgeDelivery()
    expect(fetcher).toHaveBeenCalledOnce()
    ledger.close()
  })

  it('does not impose prompt-wide model-call or output-token quotas', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          id: 'response',
          usage: { output_tokens: 4_096 }
        }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' }
        }
      )
    )
    const { gateway, ledger } = setup(fetcher)

    for (let roundIndex = 0; roundIndex < 101; roundIndex += 1) {
      const result = await gateway.dispatch(
        { ...context, roundIndex },
        request,
        new AbortController().signal
      )
      await drain(result)
      await result.acknowledgeDelivery()
    }

    expect(fetcher).toHaveBeenCalledTimes(101)
    ledger.close()
  })

  it('caps OpenCode chat-completions max_tokens before dispatch', async () => {
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      expect(JSON.parse(String(init?.body))).toMatchObject({
        max_tokens: 4_096
      })
      return new Response(JSON.stringify({ id: 'response-1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    })
    const { gateway, ledger } = setup(fetcher)
    const result = await gateway.dispatch(
      {
        ...context,
        profile: {
          ...profile,
          protocol: 'openai-chat-completions'
        }
      },
      {
        method: 'POST',
        path: '/v1/chat/completions',
        headers: { 'content-type': 'application/json' },
        bodyBase64: Buffer.from(
          JSON.stringify({
            model: 'model-1',
            max_tokens: 32_000
          })
        ).toString('base64')
      },
      new AbortController().signal
    )
    await drain(result)
    await result.acknowledgeDelivery()
    expect(fetcher).toHaveBeenCalledOnce()
    ledger.close()
  })

  it.each([
    { background: true },
    { store: true },
    { web_search_options: {} },
    { mcp_servers: [] },
    { previous_response_id: 'response-previous' },
    { tools: [{ type: 'web_search' }] },
    { include: ['web_search_call.results'] },
    { modalities: ['text', 'audio'] }
  ])('rejects independently billed provider capabilities %#', async (extra) => {
    const fetcher = vi.fn<typeof fetch>()
    const { gateway, ledger } = setup(fetcher)
    await expect(
      gateway.dispatch(
        context,
        {
          ...request,
          bodyBase64: Buffer.from(
            JSON.stringify({ model: 'model-1', ...extra })
          ).toString('base64')
        },
        new AbortController().signal
      )
    ).rejects.toMatchObject({ code: 'policy' })
    expect(fetcher).not.toHaveBeenCalled()
    ledger.close()
  })

  it('marks an in-flight provider failure outcome-unknown and never retries it', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => {
      throw new Error('connection lost after write')
    })
    const { gateway, ledger } = setup(fetcher)
    await expect(
      gateway.dispatch(context, request, new AbortController().signal)
    ).rejects.toMatchObject({ code: 'outcome-unknown' })
    await expect(
      gateway.dispatch(context, request, new AbortController().signal)
    ).rejects.toMatchObject({ code: 'outcome-unknown' })
    expect(fetcher).toHaveBeenCalledOnce()
    ledger.close()
  })

  it.each(['ECONNREFUSED', 'ECONNRESET'])('recovers from %s during dispatch with one ledger claim', async code => {
    vi.useFakeTimers()
    const fetcher = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('fetch failed', { cause: Object.assign(new Error(secret), { code }) }))
      .mockResolvedValueOnce(new Response('{}'))
    const { gateway, ledger } = setup(fetcher)
    try {
      const pending = gateway.dispatch(context, request, new AbortController().signal)
      void pending.catch(() => undefined)
      await vi.advanceTimersByTimeAsync(1_000)
      const result = await pending
      await drain(result)
      await result.acknowledgeDelivery()
      expect(fetcher).toHaveBeenCalledTimes(2)
    } finally { ledger.close(); vi.useRealTimers() }
  })

  it.each(['dispatch', 'response-body'] as const)('bounds %s reset attempts and preserves safe failure details', async phase => {
    const failure = new TypeError(secret, { cause: Object.assign(new Error(secret), { code: 'ECONNRESET' }) })
    const fetcher = vi.fn<typeof fetch>(async () => {
      if (phase === 'dispatch') throw failure
      return new Response(new ReadableStream({ start(controller) { controller.error(failure) } }))
    })
    const { gateway, ledger } = setup(fetcher)
    try {
      const error = await gateway.dispatch(context, request, new AbortController().signal)
        .then(drain).catch(error => error)
      expect(error).toBeInstanceOf(AgentModelGatewayError)
      expect(error).toMatchObject({ code: 'outcome-unknown', phase, transportCode: 'ECONNRESET', cause: failure })
      expect(error.message).toContain('ECONNRESET')
      expect(error.message).not.toContain(secret)
      expect(fetcher).toHaveBeenCalledTimes(3)
    } finally { ledger.close() }
  })

  function resetStream(prefix?: string): ReadableStream<Uint8Array> {
    const failure = new TypeError('terminated', { cause: Object.assign(new Error(secret), { code: 'UND_ERR_SOCKET' }) })
    let pending = prefix
    return new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pending === undefined) return controller.error(failure)
        controller.enqueue(new TextEncoder().encode(pending))
        pending = undefined
      }
    })
  }

  it('replays a body reset before any byte was delivered', async () => {
    vi.useFakeTimers()
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(resetStream()))
      .mockResolvedValueOnce(new Response('{"ok":true}'))
    const { gateway, ledger } = setup(fetcher)
    try {
      const result = await gateway.dispatch(context, request, new AbortController().signal)
      const pending = drain(result)
      await vi.advanceTimersByTimeAsync(1_000)
      expect((await pending).toString()).toBe('{"ok":true}')
      await result.acknowledgeDelivery()
      expect(fetcher).toHaveBeenCalledTimes(2)
      expect(ledger.get(createAgentModelCallId(context))).toMatchObject({ status: 'completed', response_delivered: 1 })
    } finally { ledger.close(); vi.useRealTimers() }
  })

  it('never replays a body reset after bytes were delivered', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(resetStream('data: partial\n\n')))
    const { gateway, ledger } = setup(fetcher)
    try {
      await expect(gateway.dispatch(context, request, new AbortController().signal).then(drain))
        .rejects.toMatchObject({ code: 'outcome-unknown', phase: 'response-body', transportCode: 'UND_ERR_SOCKET' })
      expect(fetcher).toHaveBeenCalledOnce()
    } finally { ledger.close() }
  })

  it('stops replaying when the provider answers with a different status', async () => {
    vi.useFakeTimers()
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(resetStream()))
      .mockResolvedValueOnce(new Response('{"error":{}}', { status: 429 }))
    const { gateway, ledger } = setup(fetcher)
    try {
      const result = await gateway.dispatch(context, request, new AbortController().signal)
      const rejected = expect(drain(result)).rejects.toMatchObject({ code: 'outcome-unknown', transportCode: 'UND_ERR_SOCKET' })
      await vi.advanceTimersByTimeAsync(1_000)
      await rejected
      expect(fetcher).toHaveBeenCalledTimes(2)
    } finally { ledger.close(); vi.useRealTimers() }
  })

  it.each(['exhausted', 'cancelled', 'timeout'] as const)('bounds connection retries when %s', async mode => {
    vi.useFakeTimers()
    const fetcher = vi.fn<typeof fetch>(async () => {
      throw new TypeError('fetch failed', { cause: Object.assign(new Error(secret), { code: 'ECONNREFUSED' }) })
    })
    const { gateway, ledger } = setup(fetcher)
    const controller = new AbortController()
    try {
      const pending = gateway.dispatch({ ...context, profile: { ...profile, limits: {
        ...profile.limits, requestTimeoutMilliseconds: mode === 'timeout' ? 100 : 5_000
      } } }, request, controller.signal)
      const rejected = expect(pending).rejects.toMatchObject({ code: mode === 'exhausted' ? 'outcome-unknown' : mode })
      await vi.advanceTimersByTimeAsync(0)
      if (mode === 'cancelled') controller.abort()
      await vi.advanceTimersByTimeAsync(10_000)
      await rejected
      expect(fetcher).toHaveBeenCalledTimes(mode === 'exhausted' ? 3 : 1)
      expect(vi.getTimerCount()).toBe(0)
    } finally { ledger.close(); vi.useRealTimers() }
  })

  it('rejects an oversized declared provider response before buffering it', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      new Response('{}', {
        status: 200,
        headers: {
          'content-length': String(REMOTE_MODEL_GATEWAY_LIMITS.maximumResponseBodyBytes + 1)
        }
      })
    )
    const { gateway, ledger } = setup(fetcher)
    await expect(
      gateway.dispatch(context, request, new AbortController().signal)
    ).rejects.toMatchObject({ code: 'response-too-large' })
    ledger.close()
  })

  it('marks a truncated provider response outcome-unknown', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      new Response('{}', {
        status: 200,
        headers: { 'content-length': '100' }
      })
    )
    const { gateway, ledger } = setup(fetcher)
    await expect(
      gateway.dispatch(context, request, new AbortController().signal).then(drain)
    ).rejects.toMatchObject({ code: 'outcome-unknown' })
    await expect(
      gateway.dispatch(context, request, new AbortController().signal)
    ).rejects.toMatchObject({ code: 'outcome-unknown' })
    ledger.close()
  })

  it('streams provider chunks before the provider finishes and records delivery once', async () => {
    const encoder = new TextEncoder()
    let provider!: ReadableStreamDefaultController<Uint8Array>
    const fetcher = vi.fn<typeof fetch>(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        provider = controller
        controller.enqueue(encoder.encode('data: one\n\n'))
      }
    }), { headers: { 'content-type': 'text/event-stream' } }))
    const { gateway, ledger } = setup(fetcher)
    const row = () => ledger.get(createAgentModelCallId(context))
    try {
      const result = await gateway.dispatch(context, request, new AbortController().signal)
      expect(result.response.headers).toEqual({ 'content-type': 'text/event-stream' })
      const iterator = result.response.body[Symbol.asyncIterator]()
      expect(Buffer.from((await iterator.next()).value!).toString()).toBe('data: one\n\n')
      expect(row()).toMatchObject({ status: 'dispatched' })
      provider.enqueue(encoder.encode('data: two\n\n'))
      provider.close()
      expect(Buffer.from((await iterator.next()).value!).toString()).toBe('data: two\n\n')
      expect((await iterator.next()).done).toBe(true)
      expect(row()).toMatchObject({ status: 'completed', response_delivered: 0 })
      await result.acknowledgeDelivery()
      expect(row()).toMatchObject({ status: 'completed', response_delivered: 1 })
      await expect(gateway.dispatch(context, request, new AbortController().signal))
        .rejects.toMatchObject({ code: 'already-dispatched' })
      expect(fetcher).toHaveBeenCalledOnce()
    } finally { ledger.close() }
  })

  it('aborts the upstream request when cancelled mid-stream and never replays it', async () => {
    let providerSignal: AbortSignal | undefined
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      providerSignal = init!.signal!
      return new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('partial'))
          providerSignal!.addEventListener('abort', () => controller.error(providerSignal!.reason), { once: true })
        }
      }))
    })
    const { gateway, ledger } = setup(fetcher)
    try {
      const controller = new AbortController()
      const result = await gateway.dispatch(context, request, controller.signal)
      const iterator = result.response.body[Symbol.asyncIterator]()
      expect((await iterator.next()).done).toBe(false)
      const pending = iterator.next()
      controller.abort()
      await expect(pending).rejects.toMatchObject({ code: 'cancelled', phase: 'response-body' })
      expect(providerSignal?.aborted).toBe(true)
      expect(ledger.get(createAgentModelCallId(context))).toMatchObject({ status: 'outcome-unknown' })
      await expect(result.acknowledgeDelivery()).rejects.toMatchObject({ code: 'conflict' })
      await expect(gateway.dispatch(context, request, new AbortController().signal))
        .rejects.toMatchObject({ code: 'outcome-unknown' })
      expect(fetcher).toHaveBeenCalledOnce()
    } finally { ledger.close() }
  })

  it('cancels an unread provider body when delivery fails before streaming', async () => {
    let cancelled = false
    const fetcher = vi.fn<typeof fetch>(async () => new Response(new ReadableStream({
      cancel() { cancelled = true }
    })))
    const { gateway, ledger } = setup(fetcher)
    try {
      const result = await gateway.dispatch(context, request, new AbortController().signal)
      result.failDelivery()
      await vi.waitFor(() => expect(ledger.get(createAgentModelCallId(context)))
        .toMatchObject({ status: 'outcome-unknown' }))
      expect(cancelled).toBe(true)
    } finally { ledger.close() }
  })

  it('preserves a provider error status and body', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('{"error":{"message":"rate limited"}}', {
      status: 429, headers: { 'content-type': 'application/json', 'x-request-id': 'provider-1' }
    }))
    const { gateway, ledger } = setup(fetcher)
    try {
      const result = await gateway.dispatch(context, request, new AbortController().signal)
      expect(result.response.status).toBe(429)
      expect(result.response.headers).toEqual({ 'content-type': 'application/json', 'x-request-id': 'provider-1' })
      expect((await drain(result)).toString()).toBe('{"error":{"message":"rate limited"}}')
      await result.acknowledgeDelivery()
    } finally { ledger.close() }
  })
})

describe('AgentModelCallLedger', () => {
  it('prunes delivered terminal calls in batches while the daemon remains running', () => {
    const root = mkdtempSync(join(tmpdir(), 'goodbuddy-agent-ledger-'))
    temporary.push(root)
    const ledger = new AgentModelCallLedger(
      join(root, 'calls.sqlite'),
      { maximumRetainedTerminalCalls: 2 }
    )
    const call = (index: number) => {
      const callId = `call-${index}`
      ledger.claim({
        callId,
        bindingId: 'binding-1',
        operationId: `operation-${index}`,
        promptSequence: index,
        roundIndex: 0,
        profileDigest: `sha256:${'a'.repeat(64)}`
      })
      ledger.complete(callId)
      ledger.delivered(callId)
    }
    for (let index = 1; index <= 3; index += 1) call(index)
    // Retention 2 allows one extra terminal row before a batch prune.
    expect(ledger.get('call-1')).toMatchObject({ status: 'completed' })
    call(4)
    expect(ledger.get('call-1')).toBeUndefined()
    expect(ledger.get('call-2')).toBeUndefined()
    expect(ledger.get('call-3')).toMatchObject({ status: 'completed' })
    expect(ledger.get('call-4')).toMatchObject({ status: 'completed' })
    ledger.close()
  })

  it('prunes on open and still opens a ledger written with request digests', () => {
    const root = mkdtempSync(join(tmpdir(), 'goodbuddy-agent-ledger-'))
    temporary.push(root)
    const path = join(root, 'calls.sqlite')
    const first = new AgentModelCallLedger(path)
    for (let index = 1; index <= 3; index += 1) {
      first.claim({
        callId: `call-${index}`, bindingId: 'binding-1', operationId: `operation-${index}`,
        promptSequence: index, roundIndex: 0, profileDigest: 'profile', requestDigest: `sha256:${index}`
      })
      first.complete(`call-${index}`)
    }
    first.close()
    const reopened = new AgentModelCallLedger(path, { maximumRetainedTerminalCalls: 2 })
    expect(reopened.get('call-1')).toBeUndefined()
    expect(reopened.get('call-3')).toMatchObject({ status: 'completed' })
    reopened.close()
  })
})
