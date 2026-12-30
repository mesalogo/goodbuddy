import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ResolvedMcpServer } from './capability-service'

const mocks = vi.hoisted(() => {
  const client = {
    connect: vi.fn(),
    listTools: vi.fn(),
    listPrompts: vi.fn(),
    listResources: vi.fn(),
    getServerVersion: vi.fn(),
    getServerCapabilities: vi.fn(),
    close: vi.fn()
  }
  return {
    client,
    Client: vi.fn(function Client() {
      return client
    }),
    StdioClientTransport: vi.fn(function StdioClientTransport(
      options: unknown
    ) {
      return { kind: 'stdio', options }
    }),
    StreamableHTTPClientTransport: vi.fn(
      function StreamableHTTPClientTransport(
        url: URL,
        options: unknown
      ) {
        return { kind: 'http', url, options }
      }
    ),
    SSEClientTransport: vi.fn(function SSEClientTransport(
      url: URL,
      options: unknown
    ) {
      return { kind: 'sse', url, options }
    })
  }
})

vi.mock('@modelcontextprotocol/sdk/client/index.js', () => ({
  Client: mocks.Client
}))
vi.mock('@modelcontextprotocol/sdk/client/stdio.js', () => ({
  StdioClientTransport: mocks.StdioClientTransport
}))
vi.mock('@modelcontextprotocol/sdk/client/streamableHttp.js', () => ({
  StreamableHTTPClientTransport: mocks.StreamableHTTPClientTransport
}))
vi.mock('@modelcontextprotocol/sdk/client/sse.js', () => ({
  SSEClientTransport: mocks.SSEClientTransport
}))

import { testMcpServer } from './mcp-tester'
import { MCP_STDIO_MAX_MESSAGE_BYTES, StoreMcpError } from './mcp-client-transport'

const common = {
  id: 'd2ef774b-146c-4467-a909-6feb112a9c2c',
  name: 'Test MCP',
  description: '',
  enabled: true,
  allowDynamicTools: false,
  assignments: ['model'] as Array<'model' | 'opencode' | 'continue'>,
  secretConfigured: false
}

describe('testMcpServer', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.client.connect.mockResolvedValue(undefined)
    mocks.client.listTools.mockResolvedValue({
      tools: [
        {
          name: 'search',
          description: 'Search documents'
        }
      ]
    })
    mocks.client.getServerVersion.mockReturnValue({
      name: 'test-server',
      version: '1.0.0'
    })
    mocks.client.getServerCapabilities.mockReturnValue({
      tools: { listChanged: false }
    })
    mocks.client.close.mockResolvedValue(undefined)
  })

  it('uses the current launch environment for a new stdio test', async () => {
    const launchEnvironmentProvider = vi.fn(() =>
      Object.freeze({ PATH: '/managed-tools:/usr/bin' })
    )

    await testMcpServer(
      {
        ...common,
        transport: 'stdio',
        command: 'node',
        args: ['server.js']
      },
      undefined,
      launchEnvironmentProvider
    )

    expect(launchEnvironmentProvider).toHaveBeenCalledTimes(1)
    expect(mocks.StdioClientTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        env: expect.objectContaining({
          PATH: '/managed-tools:/usr/bin'
        })
      })
    )
  })

  it('uses separated stdio command arguments and closes the client', async () => {
    const result = await testMcpServer({
      ...common,
      transport: 'stdio',
      command: 'node',
      args: ['server.js', '--safe']
    } satisfies ResolvedMcpServer)

    expect(mocks.StdioClientTransport).toHaveBeenCalledWith({
      command: 'node',
      args: ['server.js', '--safe'],
      stderr: 'ignore',
      maxBufferSize: MCP_STDIO_MAX_MESSAGE_BYTES
    })
    expect(mocks.client.connect).toHaveBeenCalledOnce()
    expect(mocks.client.listTools).toHaveBeenCalledOnce()
    expect(mocks.client.close).toHaveBeenCalledOnce()
    expect(result).toEqual({
      serverName: 'test-server',
      serverVersion: '1.0.0',
      dynamicToolsSupported: false,
      toolCount: 1,
      tools: [{ name: 'search', description: 'Search documents' }],
      promptsSupported: false,
      resourcesSupported: false
    })
  })

  it('reports bounded prompt and resource metadata without reading content', async () => {
    mocks.client.getServerCapabilities.mockReturnValue({
      tools: { listChanged: false },
      prompts: { listChanged: true },
      resources: { subscribe: false, listChanged: true }
    })
    mocks.client.listPrompts.mockResolvedValue({
      prompts: [
        {
          name: 'review',
          description: 'Review a change',
          arguments: [
            {
              name: 'scope',
              description: 'Files to inspect',
              required: true
            }
          ]
        }
      ]
    })
    mocks.client.listResources.mockResolvedValue({
      resources: [
        {
          name: 'Guide',
          uri: 'docs://guide',
          description: 'Project guide',
          mimeType: 'text/markdown'
        }
      ]
    })

    await expect(
      testMcpServer({
        ...common,
        transport: 'stdio',
        command: 'node',
        args: ['server.js']
      } satisfies ResolvedMcpServer)
    ).resolves.toMatchObject({
      promptsSupported: true,
      promptCount: 1,
      prompts: [
        {
          name: 'review',
          arguments: [
            {
              name: 'scope',
              required: true
            }
          ]
        }
      ],
      resourcesSupported: true,
      resourceCount: 1,
      resources: [
        {
          name: 'Guide',
          uri: 'docs://guide',
          mimeType: 'text/markdown'
        }
      ]
    })
  })

  it('reports support for dynamic tool-list notifications', async () => {
    mocks.client.getServerCapabilities.mockReturnValue({
      tools: { listChanged: true }
    })

    await expect(
      testMcpServer({
        ...common,
        transport: 'stdio',
        command: 'node',
        args: ['server.js']
      } satisfies ResolvedMcpServer)
    ).resolves.toMatchObject({
      dynamicToolsSupported: true
    })
  })

  it('injects a bearer token only into the remote transport', async () => {
    await testMcpServer({
      ...common,
      transport: 'http',
      url: 'https://mcp.example.com/mcp',
      secretConfigured: true,
      secret: 'test-secret'
    } satisfies ResolvedMcpServer)

    expect(mocks.StreamableHTTPClientTransport).toHaveBeenCalledOnce()
    const [url, options] =
      mocks.StreamableHTTPClientTransport.mock.calls[0] ?? []
    expect(url).toEqual(new URL('https://mcp.example.com/mcp'))
    expect(options).toMatchObject({
      requestInit: {
        headers: { Authorization: 'Bearer test-secret' }
      },
      reconnectionOptions: { maxRetries: 0 }
    })
    expect(options).not.toHaveProperty('fetch')
  })

  it('closes the client and returns a controlled error on failure', async () => {
    mocks.client.connect.mockRejectedValue(
      new Error('server included sensitive diagnostics')
    )

    await expect(
      testMcpServer({
        ...common,
        transport: 'sse',
        url: 'https://mcp.example.com/sse'
      } satisfies ResolvedMcpServer)
    ).rejects.toThrow(
      'MCP Server 连接失败，请检查地址、命令和服务状态'
    )
    expect(mocks.client.close).toHaveBeenCalledOnce()
  })

  it('says why a store service cannot be used', async () => {
    mocks.client.connect.mockRejectedValue(new StoreMcpError('此 MCP 已从商店移除'))
    await expect(testMcpServer({
      ...common,
      transport: 'http',
      url: 'http://10.0.0.2:8088/api/v1/device-sharing/store/mcp/search',
      storeHeaders: async () => ({})
    } satisfies ResolvedMcpServer)).rejects.toThrow('此 MCP 已从商店移除')
    expect(mocks.client.close).toHaveBeenCalledOnce()
  })

  it('accepts cancellation, closes the client, and hides abort details', async () => {
    mocks.client.connect.mockImplementation(
      async (
        _transport: unknown,
        options: { signal: AbortSignal }
      ) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener(
            'abort',
            () => reject(new Error('sensitive abort reason')),
            { once: true }
          )
        })
    )
    const controller = new AbortController()
    const pending = testMcpServer(
      {
        ...common,
        transport: 'stdio',
        command: 'node',
        args: ['server.js']
      } satisfies ResolvedMcpServer,
      controller.signal
    )

    controller.abort(new Error('caller private context'))

    await expect(pending).rejects.toThrow('MCP 连接测试已取消')
    expect(mocks.client.listTools).not.toHaveBeenCalled()
    expect(mocks.client.close).toHaveBeenCalledOnce()
  })
})
