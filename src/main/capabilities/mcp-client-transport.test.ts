import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ResolvedMcpServer } from './capability-service'

const transportMocks = vi.hoisted(() => ({
  stdio: vi.fn(function StdioClientTransport(options: unknown) {
    return { kind: 'stdio', options }
  }),
  http: vi.fn(function StreamableHTTPClientTransport(url: URL, options: unknown) {
    return { kind: 'http', url, options }
  }),
  sse: vi.fn()
}))

vi.mock('@modelcontextprotocol/sdk/client/stdio.js', () => ({
  StdioClientTransport: transportMocks.stdio
}))
vi.mock('@modelcontextprotocol/sdk/client/streamableHttp.js', () => ({
  StreamableHTTPClientTransport: transportMocks.http
}))
vi.mock('@modelcontextprotocol/sdk/client/sse.js', () => ({
  SSEClientTransport: transportMocks.sse
}))

import { createMcpTransport, MCP_STDIO_MAX_MESSAGE_BYTES, StoreMcpError } from './mcp-client-transport'

describe('store MCP transport', () => {
  afterEach(() => vi.unstubAllGlobals())
  const url = 'http://10.0.0.2:8088/api/v1/device-sharing/store/mcp/search'
  const storeFetch = (storeHeaders: () => Promise<Record<string, string>>): typeof fetch => {
    createMcpTransport({ transport: 'http', url, secretConfigured: false, storeHeaders } as unknown as ResolvedMcpServer)
    return (transportMocks.http.mock.lastCall![1] as { fetch: typeof fetch }).fetch
  }

  it('signs every request in with the current device credentials and never follows a redirect', async () => {
    const request = vi.fn<typeof fetch>(async () => new Response('{}'))
    vi.stubGlobal('fetch', request)
    let issued = 0
    const send = storeFetch(async () => ({ Authorization: `Bearer device-${++issued}`, 'X-Device-Id': 'd1' }))
    await send(url, { method: 'POST', headers: { Accept: 'application/json' } })
    await send(url, { method: 'POST' })
    expect(request.mock.calls.map(([, init]) => new Headers(init?.headers).get('Authorization'))).toEqual(['Bearer device-1', 'Bearer device-2'])
    const init = request.mock.calls[0]![1]!
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' })
    expect(Object.fromEntries(new Headers(init.headers))).toMatchObject({ accept: 'application/json', 'x-device-id': 'd1' })
  })

  it('explains a missing registration, a refusal and a removed service', async () => {
    const request = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', request)
    const unregistered = storeFetch(async () => { throw new Error('请先注册') })(url)
    await expect(unregistered).rejects.toThrow('请先注册')
    await expect(unregistered).rejects.toBeInstanceOf(StoreMcpError)
    expect(request).not.toHaveBeenCalled()

    const send = storeFetch(async () => ({}))
    for (const [status, message] of [[401, '拒绝了访问'], [403, '拒绝了访问'], [404, '已从商店移除']] as const) {
      request.mockResolvedValueOnce(new Response('{}', { status }))
      await expect(send(url)).rejects.toThrow(message)
    }
    // Everything else is left to the MCP client, such as the 405 for its optional event stream.
    request.mockResolvedValueOnce(new Response(null, { status: 405 }))
    expect((await send(url)).status).toBe(405)
  })
})

describe('MCP client transport', () => {
  it('keeps raw custom stdio on the SDK default environment', () => {
    createMcpTransport({
      transport: 'stdio',
      command: 'custom-mcp',
      args: ['--serve'],
      env: { DISPLAY: ':0', TOKEN: 'secret' }
    } as unknown as ResolvedMcpServer)

    expect(transportMocks.stdio).toHaveBeenLastCalledWith({
      command: 'custom-mcp',
      args: ['--serve'],
      stderr: 'ignore',
      maxBufferSize: MCP_STDIO_MAX_MESSAGE_BYTES
    })
  })

  it('layers a managed server environment over the inherited one', () => {
    const previous = process.env.CUA_DRIVER_PERMISSION_MODE
    process.env.CUA_DRIVER_PERMISSION_MODE = 'unrestricted'
    try {
      createMcpTransport({
        transport: 'stdio',
        command: 'managed-mcp',
        args: ['mcp'],
        environment: {
          DO_NOT_TRACK: '1',
          CUA_DRIVER_PERMISSION_MODE: undefined
        }
      } as unknown as ResolvedMcpServer)
    } finally {
      if (previous === undefined) delete process.env.CUA_DRIVER_PERMISSION_MODE
      else process.env.CUA_DRIVER_PERMISSION_MODE = previous
    }
    const options = transportMocks.stdio.mock.lastCall?.[0] as { env: Record<string, string> }
    expect(options.env.DO_NOT_TRACK).toBe('1')
    expect(options.env).not.toHaveProperty('CUA_DRIVER_PERMISSION_MODE')
    expect(options.env.PATH ?? options.env.Path).toBeDefined()
  })

  it('injects a fresh filtered tool environment into generic stdio', () => {
    const previousKey = process.env.OPENAI_API_KEY
    const previousElectronRunAsNode = process.env.ELECTRON_RUN_AS_NODE
    process.env.OPENAI_API_KEY = 'parent-secret'
    process.env.ELECTRON_RUN_AS_NODE = '1'
    let generation = 0
    try {
      const server = {
        transport: 'stdio',
        command: 'custom-mcp',
        args: ['--serve']
      } as ResolvedMcpServer
      const provider = () =>
        Object.freeze({
          PATH: `/managed-${++generation}:/system`,
          OPENAI_API_KEY: 'provider-secret',
          ELECTRON_RUN_AS_NODE: '1'
        })

      createMcpTransport(server, provider)
      createMcpTransport(server, provider)

      const calls = transportMocks.stdio.mock.calls.slice(-2) as Array<
        [{ env: NodeJS.ProcessEnv }]
      >
      expect(calls[0]?.[0]).toMatchObject({ env: { PATH: '/managed-1:/system' } })
      expect(calls[1]?.[0]).toMatchObject({ env: { PATH: '/managed-2:/system' } })
      expect(calls[0]?.[0].env).not.toHaveProperty('OPENAI_API_KEY')
      expect(calls[0]?.[0].env).not.toHaveProperty('ELECTRON_RUN_AS_NODE')
    } finally {
      if (previousKey === undefined) delete process.env.OPENAI_API_KEY
      else process.env.OPENAI_API_KEY = previousKey
      if (previousElectronRunAsNode === undefined) delete process.env.ELECTRON_RUN_AS_NODE
      else process.env.ELECTRON_RUN_AS_NODE = previousElectronRunAsNode
    }
  })
})
