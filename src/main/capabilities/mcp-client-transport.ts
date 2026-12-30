import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import type { ResolvedMcpServer } from './capability-service'
import {
  applyLaunchEnvironmentPath,
  buildCredentialFilteredUserEnvironment
} from '../agent/process-environment'
import type { LaunchEnvironmentProvider } from '../local-tool-environment/launch-environment-provider'
import {
  MCP_RESULT_IMAGES_MAX_BASE64_BYTES,
  MCP_TEXT_RESULT_MAX_BYTES
} from '../agent/mcp-tool-utils'

/**
 * One stdio JSON-RPC message must fit a result at the image and text budgets,
 * plus room for structured content and protocol framing.
 */
export const MCP_STDIO_MAX_MESSAGE_BYTES =
  MCP_RESULT_IMAGES_MAX_BASE64_BYTES + 4 * MCP_TEXT_RESULT_MAX_BYTES

/** Why a store MCP service cannot be used, worded for the user. */
export class StoreMcpError extends Error {}

/** Signs every request of a store MCP service in as this device and explains a refusal. */
function storeMcpFetch(storeHeaders: NonNullable<ResolvedMcpServer['storeHeaders']>): typeof fetch {
  return async (input, init) => {
    const headers = new Headers(init?.headers)
    const credentials = await storeHeaders().catch((error: unknown) => {
      throw new StoreMcpError(error instanceof Error ? error.message : String(error), { cause: error })
    })
    for (const [name, value] of Object.entries(credentials)) headers.set(name, value)
    const response = await fetch(input, { ...init, headers, redirect: 'error' })
    if (![401, 403, 404].includes(response.status)) return response
    await response.body?.cancel()
    throw new StoreMcpError(response.status === 404
      ? '此 MCP 已从商店移除'
      : 'ShareServer 拒绝了访问，请确认当前设备已注册，且你有权使用此 MCP')
  }
}

export function createMcpTransport(
  server: ResolvedMcpServer,
  launchEnvironmentProvider?: LaunchEnvironmentProvider
): Transport {
  if (server.transport === 'stdio') {
    const inherited = launchEnvironmentProvider
      ? applyLaunchEnvironmentPath(
          buildCredentialFilteredUserEnvironment(),
          launchEnvironmentProvider
        )
      : server.environment
        ? buildCredentialFilteredUserEnvironment()
        : undefined
    const env = inherited
      ? Object.fromEntries(
          Object.entries({ ...inherited, ...server.environment }).filter(
            (entry): entry is [string, string] =>
              entry[1] !== undefined
          )
        )
      : undefined
    return new StdioClientTransport({
      command: server.command,
      args: server.args,
      ...(env ? { env } : {}),
      stderr: 'ignore',
      maxBufferSize: MCP_STDIO_MAX_MESSAGE_BYTES
    })
  }

  const url = new URL(server.url)
  const requestInit: RequestInit | undefined = server.secret
    ? {
        headers: {
          Authorization: `Bearer ${server.secret}`
        }
      }
    : undefined
  return server.transport === 'http'
    ? new StreamableHTTPClientTransport(url, {
        requestInit,
        ...(server.storeHeaders ? { fetch: storeMcpFetch(server.storeHeaders) } : {}),
        reconnectionOptions: {
          initialReconnectionDelay: 500,
          maxReconnectionDelay: 2_000,
          reconnectionDelayGrowFactor: 1.5,
          maxRetries: 0
        }
      })
    : new SSEClientTransport(url, {
        requestInit
      })
}
