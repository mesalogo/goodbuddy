import { runtimeTargetSchema, type McpServerInput } from '../../shared/capability-contracts'
import type { McpStoreOffer } from '../../shared/marketplace-runtime-contracts'
import type { StoreCatalogSource } from '../device-sharing-service'

/** MCP services of the catalog, addressed the way an installed server stores its URL. */
export function mcpOffers({ serverUrl, apps }: Pick<StoreCatalogSource, 'serverUrl' | 'apps'>): McpStoreOffer[] {
  return apps.flatMap(({ name, description, publisher, mcp }) => mcp
    ? [{ url: new URL(`${serverUrl}${mcp.url}`).href, name, description, publisher, toolCount: mcp.toolCount }]
    : [])
}

/** The custom MCP server to save for a store service; the device credentials are added when connecting. */
export function storeMcpServerInput(source: StoreCatalogSource, url: string): McpServerInput {
  const offer = mcpOffers(source).find((item) => item.url === url)
  if (!offer) throw new Error('此 MCP 已从商店移除，请刷新后重试')
  if (!source.headers) throw new Error('请先在设备共享中注册当前设备，再安装 MCP')
  return {
    transport: 'http',
    url,
    name: offer.name.replace(/\p{Cc}+/gu, ' ').trim().slice(0, 80).trim() || 'ShareServer MCP',
    description: offer.description.trim().slice(0, 500),
    enabled: true,
    // ShareServer does not announce tool changes; the list is read again on every connection.
    allowDynamicTools: false,
    assignments: [...runtimeTargetSchema.options],
    secret: { action: 'keep' }
  }
}
