import { createHash } from 'node:crypto'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'

const MAXIMUM_MCP_TOOL_SCHEMA_BYTES = 32 * 1024

/**
 * MCP tool result budgets. Text stays at 256KB because it is charged to the
 * model context by size. Images are charged by pixel dimensions, so their
 * budget follows provider request limits instead: Anthropic rejects one
 * base64 image above 5 MiB, and the per-result total stays well below common
 * request-body limits.
 */
export const MCP_TEXT_RESULT_MAX_BYTES = 256 * 1024
export const MCP_IMAGE_MAX_BASE64_BYTES = 5 * 1024 * 1024
export const MCP_RESULT_IMAGES_MAX_BASE64_BYTES = 20 * 1024 * 1024
export const MCP_IMAGE_TOO_LARGE_MESSAGE =
  'MCP 工具图片超过 5MB 上限，请降低截图尺寸后重试'
export const MCP_RESULT_IMAGES_TOO_LARGE_MESSAGE =
  'MCP 工具结果图片合计超过 20MB 上限'

type ListedMcpTool =
  Awaited<ReturnType<Client['listTools']>>['tools'][number]

/** Makes the call a GoodBuddy-managed server wants before every other one; tools also work without it. */
export async function runMcpPreCall(
  client: Pick<Client, 'callTool'>,
  preCall: { name: string; arguments: Record<string, unknown> } | undefined,
  signal: AbortSignal
): Promise<void> {
  if (preCall) await client.callTool(preCall, undefined, { timeout: 5_000, signal }).catch(() => undefined)
}

// Tool count is not capped: the total timeout and cursor-loop detection
// already bound a misbehaving server.
export async function listAllMcpTools(
  client: Pick<Client, 'listTools'>,
  serverName: string,
  signal: AbortSignal,
  options: {
    pageTimeoutMs: number
    totalTimeoutMs: number
  }
): Promise<ListedMcpTool[]> {
  const tools: ListedMcpTool[] = []
  const toolNames = new Set<string>()
  const cursors = new Set<string>()
  const deadline = Date.now() + options.totalTimeoutMs
  let cursor: string | undefined
  for (;;) {
    signal.throwIfAborted()
    const remainingMs = deadline - Date.now()
    if (remainingMs <= 0) {
      throw new Error(
        `MCP Server「${serverName}」的工具分页超过总超时`
      )
    }
    const result = await client.listTools(
      cursor !== undefined ? { cursor } : undefined,
      {
        timeout: Math.max(
          1,
          Math.min(options.pageTimeoutMs, remainingMs)
        ),
        signal
      }
    )
    for (const tool of result.tools) {
      if (toolNames.has(tool.name)) {
        throw new Error(
          `MCP Server「${serverName}」返回了重复工具「${tool.name}」`
        )
      }
      toolNames.add(tool.name)
      tools.push(tool)
    }
    if (result.nextCursor === undefined) {
      return tools
    }
    if (cursors.has(result.nextCursor)) {
      throw new Error(
        `MCP Server「${serverName}」的工具分页游标发生循环`
      )
    }
    cursors.add(result.nextCursor)
    cursor = result.nextCursor
  }
}

export function isValidMcpToolName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 128 &&
    ![...value].some((character) => {
      const code = character.charCodeAt(0)
      return code <= 31 || code === 127
    })
  )
}

export function createMcpToolName(
  serverId: string,
  originalName: string
): string {
  const serverHash = createHash('sha256')
    .update(serverId)
    .digest('hex')
    .slice(0, 8)
  const toolHash = createHash('sha256')
    .update(originalName)
    .digest('hex')
    .slice(0, 8)
  const readable =
    originalName
      .replace(/[^a-zA-Z0-9_-]+/gu, '_')
      .replace(/^_+|_+$/gu, '')
      .slice(0, 36) || 'tool'
  return `mcp_${serverHash}_${toolHash}_${readable}`.slice(0, 64)
}

// Budget for tools re-exposed through a GoodBuddy gateway MCP. Runtimes such as
// OpenCode prepend "<MCP name>_" (up to 13 characters, e.g. "gbc-a1b2c3-9_")
// and common provider APIs reject tool names longer than 64 characters.
export const MAXIMUM_GATEWAY_MCP_TOOL_NAME_LENGTH = 51
const GATEWAY_SERVER_HASH_LENGTH = 4
const GATEWAY_TOOL_HASH_LENGTH = 4

/**
 * Compact name for a custom MCP tool exposed through the GoodBuddy gateway:
 * "<server hash>_<original name>". The original name is kept verbatim when it
 * is already provider-safe and fits; otherwise the readable part is sanitized
 * and truncated, and a short hash of the original name keeps it unique.
 */
export function createGatewayMcpToolName(
  serverId: string,
  originalName: string
): string {
  const serverHash = createHash('sha256')
    .update(serverId)
    .digest('hex')
    .slice(0, GATEWAY_SERVER_HASH_LENGTH)
  const prefix = `${serverHash}_`
  const available = MAXIMUM_GATEWAY_MCP_TOOL_NAME_LENGTH - prefix.length
  if (
    /^[a-zA-Z0-9_-]+$/u.test(originalName) &&
    originalName.length <= available
  ) {
    return `${prefix}${originalName}`
  }
  const toolHash = createHash('sha256')
    .update(originalName)
    .digest('hex')
    .slice(0, GATEWAY_TOOL_HASH_LENGTH)
  const readable =
    originalName
      .replace(/[^a-zA-Z0-9_-]+/gu, '_')
      .replace(/^_+|_+$/gu, '')
      .slice(0, available - GATEWAY_TOOL_HASH_LENGTH - 1)
      .replace(/_+$/u, '') || 'tool'
  return `${prefix}${readable}_${toolHash}`
}

export function normalizeMcpToolSchema(
  value: unknown
): Record<string, unknown> & { type: 'object' } {
  let serialized: string
  try {
    serialized = JSON.stringify(value)
  } catch (error) {
    throw new Error('MCP 工具参数结构无效', { cause: error })
  }
  if (
    !serialized ||
    Buffer.byteLength(serialized) >
      MAXIMUM_MCP_TOOL_SCHEMA_BYTES
  ) {
    throw new Error('MCP 工具参数结构超过 32KB 安全限制')
  }
  const schema = JSON.parse(serialized) as unknown
  if (
    !schema ||
    typeof schema !== 'object' ||
    Array.isArray(schema) ||
    (schema as Record<string, unknown>).type !== 'object'
  ) {
    throw new Error('MCP 工具参数必须使用 object JSON Schema')
  }
  return schema as Record<string, unknown> & { type: 'object' }
}
