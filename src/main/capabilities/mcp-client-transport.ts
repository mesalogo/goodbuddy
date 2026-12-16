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
