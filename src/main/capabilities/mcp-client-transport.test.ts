import { describe, expect, it, vi } from 'vitest'
import type { ResolvedMcpServer } from './capability-service'

const transportMocks = vi.hoisted(() => ({
  stdio: vi.fn(function StdioClientTransport(options: unknown) {
    return { kind: 'stdio', options }
  }),
  http: vi.fn(),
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

import { createMcpTransport, MCP_STDIO_MAX_MESSAGE_BYTES } from './mcp-client-transport'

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
