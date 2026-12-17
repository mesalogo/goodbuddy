/**
 * Where a tool source runs, independent of the Runtime that calls it.
 * - local: on this desktop, using its apps, browser, desktop or local files.
 * - anywhere: in GoodBuddy Desktop, touching only GoodBuddy data or cloud
 *   services; the project host does not matter.
 * - project: on the host that owns the project workspace.
 */
export type ToolLocation = 'local' | 'anywhere' | 'project'

export const toolLocations = ['local', 'anywhere', 'project'] as const satisfies readonly ToolLocation[]

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/gu, '')
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '::1' ||
    host === '0.0.0.0' ||
    /^127(?:\.\d{1,3}){3}$/u.test(host)
  )
}

/**
 * stdio servers start on this desktop with local commands and paths. Remote
 * servers count as location-independent unless their URL points back to this
 * computer.
 */
export function customMcpServerLocation(
  server: { transport: 'stdio' } | { transport: 'http' | 'sse'; url: string }
): Exclude<ToolLocation, 'project'> {
  if (server.transport === 'stdio') return 'local'
  try {
    return isLoopbackHost(new URL(server.url).hostname) ? 'local' : 'anywhere'
  } catch {
    return 'local'
  }
}
