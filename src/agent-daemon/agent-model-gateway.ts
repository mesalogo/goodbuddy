import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import {
  modelBridgePathMatchesProtocol,
  type AgentPromptModelProfile
} from '../shared/model-bridge-contracts'
import {
  REMOTE_MODEL_GATEWAY_LIMITS,
  type RemoteModelGatewayRequest
} from '../shared/remote-model-gateway-contracts'
import {
  assertTextModelRequestPolicy,
  ModelRequestPolicyError
} from '../shared/model-request-policy'
import { canonicalJson } from '../shared/agent-protocol/canonical'
import {
  mergeModelRequestBody,
  mergeModelRequestHeaders,
  type ModelRequestBody
} from '../shared/model-request-customization'
import { reasoningRequestFields } from '../shared/model-reasoning'
import {
  BoundedResponseTruncatedError,
  BoundedResponseTooLargeError
} from '../shared/node/bounded-response'
import { openPrivateSqliteDatabase } from '../shared/node/private-sqlite-database'
import { raceWithAbort } from './async-utils'
import type { ModelBridgeStreamResponse } from './model-bridge-broker'
import {
  createGeminiGenerateContentUrl,
  geminiApiKeyHeaders,
  isGeminiStreamingPath
} from '../shared/gemini-endpoint'

// Retry resets only while waiting for response headers. A reset can follow a successful write.
const RETRYABLE_DISPATCH_CODES = new Set([
  'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'ECONNRESET'
])
// A body reset before any byte reaches the Runtime is replayed like a dispatch reset.
const RETRYABLE_BODY_CODES = new Set(['ECONNRESET', 'UND_ERR_SOCKET'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
const MAXIMUM_RETRIES = 2
const TRANSPORT_CODES = new Set([
  ...RETRYABLE_DISPATCH_CODES, 'EPIPE', 'ETIMEDOUT',
  'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT'
])

function transportCode(error: unknown): string | undefined {
  for (let depth = 0; depth < 4 && error instanceof Error; depth += 1) {
    const code = (error as Error & { code?: unknown }).code
    if (typeof code === 'string' && TRANSPORT_CODES.has(code)) return code
    error = error.cause
  }
  return undefined
}

const RESPONSE_HEADERS = [
  'content-type',
  'openai-request-id',
  'request-id',
  'x-request-id'
] as const

type CallRow = {
  call_id: string
  binding_id: string
  operation_id: string
  prompt_sequence: number
  round_index: number
  profile_digest: string
  request_digest: string
  status: 'dispatched' | 'completed' | 'outcome-unknown'
  response_delivered: number
}

export class AgentModelGatewayError extends Error {
  readonly phase?: 'dispatch' | 'response-body'
  readonly transportCode?: string
  constructor(
    readonly code:
      | 'already-dispatched'
      | 'cancelled'
      | 'conflict'
      | 'outcome-unknown'
      | 'policy'
      | 'response-too-large'
      | 'timeout',
    message: string,
    details?: { phase: 'dispatch' | 'response-body'; cause: unknown }
  ) {
    const safeCode = transportCode(details?.cause)
    super(
      `${message}${details ? ` (${details.phase}${safeCode ? `: ${safeCode}` : ''})` : ''}`,
      details ? { cause: details.cause } : undefined
    )
    this.name = 'AgentModelGatewayError'
    this.phase = details?.phase
    this.transportCode = safeCode
  }
}

export class AgentModelCallLedger {
  readonly #database: DatabaseSync
  readonly #maximumRetainedTerminalCalls: number
  readonly #pruneSlack: number
  #terminalCalls: number
  #closed = false

  constructor(
    path: string,
    options: { maximumRetainedTerminalCalls?: number } = {}
  ) {
    this.#maximumRetainedTerminalCalls =
      options.maximumRetainedTerminalCalls ?? 10_000
    if (
      !Number.isSafeInteger(this.#maximumRetainedTerminalCalls) ||
      this.#maximumRetainedTerminalCalls < 1
    ) {
      throw new AgentModelGatewayError(
        'conflict',
        'Model call ledger retention limit is invalid'
      )
    }
    this.#database = openPrivateSqliteDatabase(path)
    this.#database.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS agent_model_calls (
        call_id TEXT PRIMARY KEY,
        binding_id TEXT NOT NULL,
        operation_id TEXT NOT NULL,
        prompt_sequence INTEGER NOT NULL CHECK (prompt_sequence >= 0),
        round_index INTEGER NOT NULL CHECK (round_index >= 0),
        profile_digest TEXT NOT NULL,
        request_digest TEXT NOT NULL,
        status TEXT NOT NULL CHECK (
          status IN ('dispatched', 'completed', 'outcome-unknown')
        ),
        response_delivered INTEGER NOT NULL DEFAULT 0 CHECK (
          response_delivered IN (0, 1)
        ),
        terminal_code TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE (binding_id, operation_id, round_index)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS agent_model_calls_dispatched
        ON agent_model_calls(status) WHERE status = 'dispatched';
      CREATE INDEX IF NOT EXISTS agent_model_calls_terminal_retention
        ON agent_model_calls(updated_at DESC)
        WHERE status <> 'dispatched';
    `)
    // A provider dispatch that survived an Agent restart cannot be retried.
    this.#database.exec(`
      UPDATE agent_model_calls
      SET status = 'outcome-unknown', terminal_code = 'agent-restarted',
          updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
      WHERE status = 'dispatched'
    `)
    this.#pruneTerminalCalls()
    // Batch retention deletes so each call does not pay the ordered scan;
    // the table stays within 110% of the retention limit between batches.
    this.#pruneSlack = Math.ceil(this.#maximumRetainedTerminalCalls / 10)
    this.#terminalCalls = (this.#database.prepare(`
      SELECT COUNT(*) AS value FROM agent_model_calls
      WHERE status <> 'dispatched'
    `).get() as { value: number }).value
  }

  #pruneTerminalCalls(protectedCallId?: string): void {
    if (protectedCallId === undefined) {
      this.#database.prepare(`
        DELETE FROM agent_model_calls
        WHERE call_id IN (
          SELECT call_id
          FROM agent_model_calls
          WHERE status <> 'dispatched'
          ORDER BY updated_at DESC, created_at DESC, call_id DESC
          LIMIT -1 OFFSET ?
        );
      `).run(this.#maximumRetainedTerminalCalls)
      return
    }
    this.#database.prepare(`
      DELETE FROM agent_model_calls
      WHERE call_id IN (
        SELECT call_id
        FROM agent_model_calls
        WHERE status <> 'dispatched' AND call_id <> ?
        ORDER BY updated_at DESC, created_at DESC, call_id DESC
        LIMIT -1 OFFSET ?
      );
    `).run(
      protectedCallId,
      this.#maximumRetainedTerminalCalls - 1
    )
  }

  claim(input: {
    callId: string
    bindingId: string
    operationId: string
    promptSequence: number
    roundIndex: number
    profileDigest: string
    /** Optional: the unique round claim already prevents replay. */
    requestDigest?: string
  }): void {
    this.#assertOpen()
    const existing = this.get(input.callId)
    if (existing !== undefined) {
      if (
        existing.binding_id !== input.bindingId ||
        existing.operation_id !== input.operationId ||
        existing.prompt_sequence !== input.promptSequence ||
        existing.round_index !== input.roundIndex ||
        existing.profile_digest !== input.profileDigest ||
        existing.request_digest !== (input.requestDigest ?? '')
      ) {
        throw new AgentModelGatewayError(
          'conflict',
          'Stable model call identity conflicts with prior evidence'
        )
      }
      throw new AgentModelGatewayError(
        existing.status === 'outcome-unknown'
          ? 'outcome-unknown'
          : 'already-dispatched',
        'Stable model call was already dispatched'
      )
    }
    const previous = this.#database.prepare(`
      SELECT status, response_delivered
      FROM agent_model_calls
      WHERE binding_id = ? AND operation_id = ?
      ORDER BY round_index DESC LIMIT 1
    `).get(input.bindingId, input.operationId) as
      | { status: string; response_delivered: number }
      | undefined
    if (
      input.roundIndex !== (previous === undefined ? 0 : this.#highestRound(
        input.bindingId,
        input.operationId
      ) + 1) ||
      (previous !== undefined &&
        (previous.status !== 'completed' ||
          previous.response_delivered !== 1))
    ) {
      throw new AgentModelGatewayError(
        'conflict',
        'Model call rounds must be contiguous and delivery-acknowledged'
      )
    }
    const now = Date.now()
    this.#database.prepare(`
      INSERT INTO agent_model_calls (
        call_id, binding_id, operation_id, prompt_sequence, round_index,
        profile_digest, request_digest, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'dispatched', ?, ?)
    `).run(
      input.callId,
      input.bindingId,
      input.operationId,
      input.promptSequence,
      input.roundIndex,
      input.profileDigest,
      input.requestDigest ?? '',
      now,
      now
    )
  }

  complete(callId: string): void {
    this.#transition(callId, 'completed', null)
  }

  outcomeUnknown(callId: string, code: string): void {
    this.#transition(callId, 'outcome-unknown', code)
  }

  delivered(callId: string): void {
    this.#assertOpen()
    const result = this.#database.prepare(`
      UPDATE agent_model_calls
      SET response_delivered = 1, updated_at = ?
      WHERE call_id = ? AND status = 'completed'
        AND response_delivered = 0
    `).run(Date.now(), callId)
    if (
      Number(result.changes) !== 1 &&
      this.get(callId)?.response_delivered !== 1
    ) {
      throw new AgentModelGatewayError(
        'conflict',
        'Only a completed model response can be acknowledged'
      )
    }
  }

  get(callId: string): CallRow | undefined {
    this.#assertOpen()
    return this.#database.prepare(`
      SELECT call_id, binding_id, operation_id, prompt_sequence, round_index,
             profile_digest, request_digest, status, response_delivered
      FROM agent_model_calls WHERE call_id = ?
    `).get(callId) as CallRow | undefined
  }

  close(): void {
    if (!this.#closed) {
      this.#database.close()
      this.#closed = true
    }
  }

  #transition(
    callId: string,
    status: 'completed' | 'outcome-unknown',
    code: string | null
  ): void {
    this.#assertOpen()
    const result = this.#database.prepare(`
      UPDATE agent_model_calls
      SET status = ?, terminal_code = ?, updated_at = ?
      WHERE call_id = ? AND status = 'dispatched'
    `).run(status, code, Date.now(), callId)
    const changed = Number(result.changes) === 1
    if (!changed && this.get(callId)?.status !== status) {
      throw new AgentModelGatewayError(
        'conflict',
        'Model call terminal state conflicts with prior evidence'
      )
    }
    if (
      changed &&
      ++this.#terminalCalls >
        this.#maximumRetainedTerminalCalls + this.#pruneSlack
    ) {
      this.#pruneTerminalCalls(callId)
      this.#terminalCalls = this.#maximumRetainedTerminalCalls
    }
  }

  #highestRound(bindingId: string, operationId: string): number {
    const row = this.#database.prepare(`
      SELECT MAX(round_index) AS value FROM agent_model_calls
      WHERE binding_id = ? AND operation_id = ?
    `).get(bindingId, operationId) as { value: number }
    return row.value
  }

  #assertOpen(): void {
    if (this.#closed) {
      throw new AgentModelGatewayError(
        'conflict',
        'Model call ledger is closed'
      )
    }
  }
}

/** Remote Agent uses the concrete ledger; desktop awaits its storage host. */
export type ModelCallLedger = {
  [K in keyof AgentModelCallLedger]: (
    ...args: Parameters<AgentModelCallLedger[K]>
  ) => ReturnType<AgentModelCallLedger[K]> | Promise<ReturnType<AgentModelCallLedger[K]>>
}

export type ModelCallLedgerFactory = (path: string) => Promise<ModelCallLedger>

export type AgentModelGatewayContext = {
  bindingId: string
  operationId: string
  promptSequence: number
  roundIndex: number
  profileDigest: string
  profile: AgentPromptModelProfile
}

export class AgentModelGateway {
  readonly #ledger: ModelCallLedger
  readonly #fetch: typeof fetch

  constructor(options: {
    ledger: ModelCallLedger
    fetcher?: typeof fetch
  }) {
    this.#ledger = options.ledger
    this.#fetch = options.fetcher ?? fetch
  }

  async dispatch(
    context: AgentModelGatewayContext,
    request: RemoteModelGatewayRequest,
    signal: AbortSignal
  ): Promise<{
    response: ModelBridgeStreamResponse
    acknowledgeDelivery(): Promise<void>
    failDelivery(): void
  }> {
    signal.throwIfAborted()
    const prepared = prepareProviderRequest(
      context.profile,
      request,
      context.profile.limits.maximumOutputTokens
    )
    const callId = createAgentModelCallId(context)
    await this.#ledger.claim({
      callId,
      bindingId: context.bindingId,
      operationId: context.operationId,
      promptSequence: context.promptSequence,
      roundIndex: context.roundIndex,
      profileDigest: context.profileDigest
    })
    const timeout = new AbortController()
    const abandoned = new AbortController()
    const timeoutMilliseconds = context.profile.limits.requestTimeoutMilliseconds
    const timer = timeoutMilliseconds === undefined ? undefined : setTimeout(
      () => timeout.abort(new Error('provider timeout')),
      timeoutMilliseconds
    )
    timer?.unref?.()
    const requestSignal = AbortSignal.any([
      signal,
      timeout.signal,
      abandoned.signal
    ])
    const send = (): Promise<Response> => {
      requestSignal.throwIfAborted()
      return this.#fetch(prepared.url, {
        method: 'POST',
        redirect: 'error',
        headers: prepared.headers,
        body: prepared.body,
        signal: requestSignal
      })
    }
    const backoff = async (attempt: number): Promise<void> => {
      let retryTimer: NodeJS.Timeout | undefined
      try {
        await raceWithAbort(new Promise<void>(resolve => {
          retryTimer = setTimeout(resolve, attempt === 0 ? 250 : 1_000)
        }), requestSignal)
      } finally {
        clearTimeout(retryTimer)
      }
    }
    let response: Response
    try {
      for (let attempt = 0; ; attempt += 1) {
        try {
          response = await send()
          break
        } catch (error) {
          if (
            requestSignal.aborted || attempt >= MAXIMUM_RETRIES ||
            !RETRYABLE_DISPATCH_CODES.has(transportCode(error) ?? '')
          ) {
            throw error
          }
          await backoff(attempt)
        }
      }
    } catch (error) {
      clearTimeout(timer)
      const code = timeout.signal.aborted
        ? 'timeout'
        : signal.aborted
          ? 'cancelled'
          : 'outcome-unknown'
      await this.#ledger.outcomeUnknown(callId, code)
      throw new AgentModelGatewayError(
        code,
        code === 'timeout'
          ? 'Model provider request timed out'
          : code === 'cancelled'
            ? 'Model provider request was cancelled'
            : 'Model provider request failed; response was not received',
        { phase: 'dispatch', cause: error }
      )
    }

    const ledger = this.#ledger
    let terminal: Promise<void> | undefined
    let completed = false
    let finalized = false
    const recordUnknown = (code: string): Promise<void> => {
      terminal ??= Promise.resolve(ledger.outcomeUnknown(callId, code))
      return terminal
    }
    const abandon = (): void => {
      clearTimeout(timer)
      abandoned.abort(new Error('provider response abandoned'))
      void response.body?.cancel().catch(() => undefined)
      void recordUnknown(signal.aborted ? 'cancelled' : 'outcome-unknown')
        .catch(() => undefined)
    }

    let declaredLength = parseContentLength(
      response.headers.get('content-length')
    )
    if (
      declaredLength === null ||
      (declaredLength ?? 0) >
        REMOTE_MODEL_GATEWAY_LIMITS.maximumResponseBodyBytes
    ) {
      clearTimeout(timer)
      abandoned.abort(new Error('provider response too large'))
      await response.body?.cancel().catch(() => undefined)
      await recordUnknown('response-too-large')
      throw new AgentModelGatewayError(
        'response-too-large',
        'Provider response exceeds the configured byte limit',
        {
          phase: 'response-body',
          cause: new BoundedResponseTooLargeError(
            'Provider response exceeds the configured byte limit'
          )
        }
      )
    }
    const headers: Record<string, string> = {}
    for (const name of RESPONSE_HEADERS) {
      const value = response.headers.get(name)
      if (
        value !== null &&
        Buffer.byteLength(value, 'utf8') <=
          REMOTE_MODEL_GATEWAY_LIMITS.maximumHeaderValueBytes &&
        !/[\r\n]/u.test(value)
      ) {
        headers[name] = value
      }
    }

    const replay = async (failure: unknown): Promise<void> => {
      const next = await send()
      if (next.status !== response.status) {
        await next.body?.cancel().catch(() => undefined)
        throw failure
      }
      response = next
      declaredLength = parseContentLength(next.headers.get('content-length'))
      if (
        declaredLength === null ||
        (declaredLength ?? 0) > REMOTE_MODEL_GATEWAY_LIMITS.maximumResponseBodyBytes
      ) {
        throw new BoundedResponseTooLargeError(
          'Provider response exceeds the configured byte limit'
        )
      }
    }

    async function* body(): AsyncGenerator<Uint8Array> {
      let reader = response.body?.getReader()
      let total = 0
      let retries = 0
      try {
        while (reader !== undefined) {
          let chunk: Awaited<ReturnType<typeof reader.read>>
          try {
            chunk = await reader.read()
          } catch (error) {
            if (
              total > 0 || retries >= MAXIMUM_RETRIES || requestSignal.aborted ||
              !RETRYABLE_BODY_CODES.has(transportCode(error) ?? '')
            ) {
              throw error
            }
            await reader.cancel().catch(() => undefined)
            reader.releaseLock()
            reader = undefined
            await backoff(retries)
            retries += 1
            await replay(error)
            reader = response.body?.getReader()
            continue
          }
          const { done, value } = chunk
          if (done) break
          total += value.byteLength
          if (total > REMOTE_MODEL_GATEWAY_LIMITS.maximumResponseBodyBytes) {
            throw new BoundedResponseTooLargeError(
              'Provider response exceeds the configured byte limit'
            )
          }
          if (value.byteLength > 0) yield value
        }
        if (
          declaredLength !== undefined &&
          response.headers.get('content-encoding') === null &&
          total !== declaredLength
        ) {
          throw new BoundedResponseTruncatedError(
            'Provider response body was truncated'
          )
        }
        clearTimeout(timer)
        if (signal.aborted || timeout.signal.aborted) {
          throw new AgentModelGatewayError(
            timeout.signal.aborted ? 'timeout' : 'cancelled',
            'Provider response arrived after cancellation'
          )
        }
        if (terminal !== undefined) {
          throw new AgentModelGatewayError(
            'outcome-unknown',
            'Provider response delivery was abandoned'
          )
        }
        terminal = Promise.resolve(ledger.complete(callId))
        await terminal
        completed = true
      } catch (error) {
        clearTimeout(timer)
        const code = signal.aborted
          ? 'cancelled'
          : timeout.signal.aborted
            ? 'timeout'
            : error instanceof BoundedResponseTooLargeError
              ? 'response-too-large'
              : 'outcome-unknown'
        await recordUnknown(code)
        throw error instanceof AgentModelGatewayError
          ? error
          : new AgentModelGatewayError(
              code,
              error instanceof BoundedResponseTruncatedError
                ? error.message
                : code === 'response-too-large'
                  ? (error as Error).message
                  : 'Provider response could not be read completely',
              { phase: 'response-body', cause: error }
            )
      } finally {
        if (!completed) {
          await reader?.cancel().catch(() => undefined)
          abandon()
          await terminal?.catch(() => undefined)
        }
        reader?.releaseLock()
      }
    }

    return {
      response: { status: response.status, headers, body: body() },
      acknowledgeDelivery: async () => {
        if (finalized || !completed) {
          throw new AgentModelGatewayError(
            'conflict',
            finalized
              ? 'Provider response delivery was already finalized'
              : 'Provider response body was not completely delivered'
          )
        }
        finalized = true
        await ledger.delivered(callId)
      },
      failDelivery: () => {
        finalized = true
        // The completed response cannot be reconstructed from the metadata-only
        // ledger, so an unacknowledged handoff is intentionally non-retryable.
        if (!completed) abandon()
      }
    }
  }

}

export function createAgentModelCallId(
  context: Pick<
    AgentModelGatewayContext,
    'bindingId' | 'operationId' | 'roundIndex'
  >
): string {
  return `model-call-${createHash('sha256')
    .update(
      JSON.stringify({
        bindingId: context.bindingId,
        operationId: context.operationId,
        roundIndex: context.roundIndex
      })
    )
    .digest('hex')}`
}

function prepareProviderRequest(
  profile: AgentPromptModelProfile,
  request: RemoteModelGatewayRequest,
  maximumOutputTokens: number | undefined
): {
  url: URL
  headers: Record<string, string>
  body: Uint8Array
} {
  if (
    !modelBridgePathMatchesProtocol(
      profile.protocol,
      request.path
    )
  ) {
    throw new AgentModelGatewayError(
      'policy',
      'Provider path does not match the prompt profile'
    )
  }
  const inputBody = Buffer.from(request.bodyBase64, 'base64')
  let json: unknown
  try {
    json = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(inputBody)
    )
  } catch {
    throw new AgentModelGatewayError(
      'policy',
      'Provider request body is not UTF-8 JSON'
    )
  }
  const normalized = mergeModelRequestBody(
    {
      ...(profile.requestBody ?? {}),
      ...reasoningRequestFields(
        profile.reasoningEffort,
        profile.protocol,
        profile.requestBody ?? {}
      )
    } as ModelRequestBody,
    json as Record<string, unknown>
  )
  try {
    assertTextModelRequestPolicy(
      {
        protocol: profile.protocol,
        model: profile.model,
        supportsImageInput: profile.capabilities.imageInput
      },
      normalized
    )
  } catch (error) {
    if (!(error instanceof ModelRequestPolicyError)) {
      throw error
    }
    throw new AgentModelGatewayError(
      'policy',
      'Provider request does not match the prompt profile'
    )
  }
  const generationConfig =
    profile.protocol === 'gemini-generate-content' &&
    isRecord(normalized.generationConfig)
      ? normalized.generationConfig
      : undefined
  const outputField =
    profile.protocol === 'openai-responses'
      ? 'max_output_tokens'
      : 'max_tokens'
  const requestedOutput = profile.protocol === 'gemini-generate-content'
    ? generationConfig?.maxOutputTokens
    : normalized[outputField]
  if (
    requestedOutput !== undefined &&
    (
      !Number.isSafeInteger(requestedOutput) ||
      (requestedOutput as number) < 1
    )
  ) {
    throw new AgentModelGatewayError(
      'policy',
      'Provider request has an invalid output token limit'
    )
  }
  if (maximumOutputTokens !== undefined) {
    const boundedOutput = requestedOutput === undefined
      ? maximumOutputTokens
      : Math.min(requestedOutput as number, maximumOutputTokens)
    if (profile.protocol === 'gemini-generate-content') {
      normalized.generationConfig = {
        ...(generationConfig ?? {}),
        maxOutputTokens: boundedOutput
      }
    } else {
      normalized[outputField] = boundedOutput
    }
  }
  const body = Buffer.from(canonicalJson(normalized), 'utf8')
  if (
    body.byteLength >
    REMOTE_MODEL_GATEWAY_LIMITS.maximumRequestBodyBytes
  ) {
    throw new AgentModelGatewayError(
      'policy',
      'Customized provider request exceeds the configured byte limit'
    )
  }
  const url = providerUrl(profile, request.path)
  const headers = mergeModelRequestHeaders(
    profile.requestHeaders ?? {},
    request.headers
  )
  if (profile.protocol === 'anthropic-messages') {
    headers.set('anthropic-version', '2023-06-01')
  }
  if (profile.protocol === 'anthropic-messages') {
    if (profile.authentication === 'api-key') {
      headers.set('x-api-key', profile.apiKey!)
    }
  } else if (profile.protocol === 'gemini-generate-content') {
    if (profile.authentication === 'api-key') {
      for (const [name, value] of Object.entries(
        geminiApiKeyHeaders(profile.baseUrl, profile.apiKey!)
      )) {
        headers.set(name, value)
      }
    }
  } else if (profile.authentication === 'api-key') {
    headers.set('authorization', `Bearer ${profile.apiKey!}`)
  }
  return {
    url,
    headers: Object.fromEntries(headers.entries()),
    body
  }
}

/** Returns null for a malformed declared length. */
function parseContentLength(value: string | null): number | null | undefined {
  if (value === null) {
    return undefined
  }
  const length = Number(value)
  return Number.isSafeInteger(length) && length >= 0 ? length : null
}

function providerUrl(
  profile: AgentPromptModelProfile,
  requestPath: string
): URL {
  const url = new URL(profile.baseUrl)
  const path = url.pathname.replace(/\/+$/u, '')
  if (profile.protocol === 'anthropic-messages') {
    url.pathname = `${path.endsWith('/v1') ? path : `${path}/v1`}/messages`
  } else if (profile.protocol === 'openai-chat-completions') {
    url.pathname = `${path}/chat/completions`
  } else if (profile.protocol === 'gemini-generate-content') {
    // The SDK chooses streaming through the requested method; the model in
    // its path is replaced by the prompt profile's model.
    return createGeminiGenerateContentUrl(
      profile.baseUrl,
      profile.model,
      isGeminiStreamingPath(requestPath)
    )
  } else {
    url.pathname = `${path}/responses`
  }
  url.hash = ''
  return url
}
