import { access, constants } from 'node:fs/promises'
import { join } from 'node:path'
import type { RuntimeTarget } from '../../shared/capability-contracts'
import type { ResolvedMcpServer } from '../capabilities/capability-service'

/** Version pinned in resources/cua-driver-artifacts.lock.json. */
export const CUA_DRIVER_VERSION = '0.73.7'

/** Stable identity of the built-in Computer Use MCP server (tool names derive from it). */
export const COMPUTER_USE_MCP_SERVER_ID = '7c1f3e2a-5b8d-4c6e-9a1f-2d3b4c5e6f70'

/** The MCP servers one request may use; a request can be barred from Computer Use. */
export function requestMcpServers(
  servers: readonly ResolvedMcpServer[] | undefined,
  request: { excludeComputerUse?: boolean }
): readonly ResolvedMcpServer[] {
  if (!servers) return []
  return request.excludeComputerUse
    ? servers.filter((server) => server.id !== COMPUTER_USE_MCP_SERVER_ID)
    : servers
}

export const CUA_DRIVER_POLICY_FILE_NAME = 'goodbuddy-policy.rego'

/** Driver tools that operate a browser on this computer, as opposed to GoodBuddy's built-in browser. */
export const COMPUTER_USE_BROWSER_TOOL_NAMES = [
  'browser_prepare',
  'get_browser_state',
  'page',
  'browser_navigate',
  'browser_click',
  'browser_type',
  'browser_select',
  'browser_pointer',
  'browser_dialog',
  'browser_set_input_files',
  'browser_download',
  'browser_motion_policy'
] as const

export const COMPUTER_USE_BROWSER_TOOL_NOTE =
  '此工具操作这台电脑上真实的 Chrome、Edge 或 Electron 窗口。普通网页查询与操作请优先使用 GoodBuddy 内置浏览器工具（如可用）；仅在任务需要本机已安装的浏览器或其中已打开的页面时使用。'

export type CuaDriverInstallation = {
  executable: string
  policyFile: string
}

/**
 * Packaged builds ship the driver in resources/runtimes/cua-driver; development
 * uses the folder prepared by build/cua-driver-resources.cjs.
 */
export function resolveCuaDriverInstallation(input: {
  appPath: string
  resourcesPath: string
  packaged: boolean
  platform?: NodeJS.Platform
  arch?: string
}): CuaDriverInstallation {
  const platform = input.platform ?? process.platform
  const directory = input.packaged
    ? join(input.resourcesPath, 'runtimes', 'cua-driver')
    : join(input.appPath, '.runtime-resources', `cua-driver-${input.arch ?? process.arch}`)
  return {
    executable: join(directory, platform === 'win32' ? 'cua-driver.exe' : 'cua-driver'),
    policyFile: join(directory, CUA_DRIVER_POLICY_FILE_NAME)
  }
}

export async function isCuaDriverInstalled(
  installation: CuaDriverInstallation,
  platform: NodeJS.Platform = process.platform
): Promise<boolean> {
  try {
    await access(
      installation.executable,
      platform === 'win32' ? constants.F_OK : constants.X_OK
    )
    await access(installation.policyFile, constants.R_OK)
    return true
  } catch {
    return false
  }
}

/**
 * The stdio MCP server GoodBuddy launches for Computer Use. `--direct` keeps the
 * runtime inside this child process (no shared daemon), so on macOS the
 * Accessibility and Screen Recording grants belong to GoodBuddy. Telemetry and
 * update checks are off: the version is pinned and updated with GoodBuddy.
 */
export function createComputerUseMcpServer(
  installation: CuaDriverInstallation,
  assignments: RuntimeTarget[]
): ResolvedMcpServer {
  return {
    id: COMPUTER_USE_MCP_SERVER_ID,
    name: '电脑操作',
    description: `GoodBuddy 内置 Cua Driver ${CUA_DRIVER_VERSION}，操作本机真实桌面`,
    enabled: true,
    allowDynamicTools: false,
    assignments,
    secretConfigured: false,
    transport: 'stdio',
    command: installation.executable,
    args: ['mcp', '--direct'],
    environment: {
      DO_NOT_TRACK: '1',
      CUA_TELEMETRY: '0',
      CUA_DRIVER_RS_TELEMETRY_ENABLED: 'false',
      CUA_DRIVER_RS_UPDATE_CHECK: 'false',
      CUA_DRIVER_POLICY_FILE: installation.policyFile,
      // A user-installed driver may export settings that widen permissions or
      // change the transport; GoodBuddy's launch never inherits them.
      CUA_DRIVER_PERMISSION_MODE: undefined,
      CUA_DRIVER_DANGEROUSLY_BYPASS_APPROVALS: undefined,
      CUA_DRIVER_CAPABILITY_MANIFEST_FILE: undefined,
      CUA_DRIVER_CAPABILITY_MANIFEST_APPROVED: undefined,
      CUA_DRIVER_MCP_ENVELOPES: undefined,
      CUA_DRIVER_RS_MCP_HTTP_PORT: undefined,
      CUA_DRIVER_RS_MCP_HTTP_TOKEN: undefined,
      CUA_DRIVER_EMBEDDED: undefined
    },
    toolNotes: Object.fromEntries(
      COMPUTER_USE_BROWSER_TOOL_NAMES.map((name) => [name, COMPUTER_USE_BROWSER_TOOL_NOTE])
    ),
    // The default cursor glide delays every action by at least 0.6 s. Without a session name
    // this applies to the calls that name none, as models normally do. The driver forgets it
    // after 5 idle minutes; setting it again takes about 3 ms.
    preCall: {
      name: 'start_session',
      arguments: { cursor_motion: { timing: 'fixed', glide_duration_ms: 100, dwell_after_click_ms: 0 } }
    }
  }
}
