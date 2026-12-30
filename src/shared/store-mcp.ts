const storeMcpPath = /\/api\/v1\/device-sharing\/store\/mcp\/[^/]+$/u

/**
 * Whether a URL is an MCP service of a ShareServer store. Installed store services are
 * recognised by it alone; which ShareServer it belongs to is checked when connecting.
 */
export function isStoreMcpUrl(url: string): boolean {
  try {
    const { pathname, search } = new URL(url)
    return !search && storeMcpPath.test(pathname)
  } catch {
    return false
  }
}

/** A custom MCP server that signs in as this device instead of with a token of its own. */
export function isStoreMcpServer(
  server: { transport: 'stdio' } | { transport: 'http' | 'sse'; url: string; secretConfigured: boolean }
): boolean {
  return server.transport === 'http' && !server.secretConfigured && isStoreMcpUrl(server.url)
}
