// @vitest-environment node
import { expect, it } from 'vitest'
import { mcpServerInputSchema } from '../../shared/capability-contracts'
import { isStoreMcpServer, isStoreMcpUrl } from '../../shared/store-mcp'
import type { StoreApp } from '../device-sharing-service'
import { mcpOffers, storeMcpServerInput } from './mcp-store'

const path = '/api/v1/device-sharing/store/mcp/search'
const app = (overrides: Partial<StoreApp> = {}): StoreApp =>
  ({ id: 'search', name: 'Search', description: 'Finds documents', category: 'mcp', publisher: 'Ops', versions: [], mcp: { url: path, toolCount: 3 }, ...overrides })
const source = (apps: StoreApp[], headers: Record<string, string> | undefined = { Authorization: 'Bearer device' }) =>
  ({ serverUrl: 'http://10.0.0.2:8088', member: true, apps, headers })
const url = `http://10.0.0.2:8088${path}`

it('recognises store services by their address and leaves servers with a token alone', () => {
  expect(isStoreMcpUrl(url)).toBe(true)
  expect(isStoreMcpUrl(`https://share.example.com/base${path}`)).toBe(true)
  for (const other of [`${url}?key=1`, `${url}/more`, 'http://10.0.0.2:8088/mcp-proxy/search', 'not a url']) expect(isStoreMcpUrl(other)).toBe(false)
  expect(isStoreMcpServer({ transport: 'http', url, secretConfigured: false })).toBe(true)
  expect(isStoreMcpServer({ transport: 'http', url, secretConfigured: true })).toBe(false)
  expect(isStoreMcpServer({ transport: 'sse', url, secretConfigured: false })).toBe(false)
  expect(isStoreMcpServer({ transport: 'stdio' })).toBe(false)
})

it('offers catalog entries that this device can use as an MCP service', () => {
  expect(mcpOffers(source([app(), app({ id: 'locked', mcp: undefined })]))).toEqual([
    { url, name: 'Search', description: 'Finds documents', publisher: 'Ops', toolCount: 3 }
  ])
})

it('saves an enabled server for every Runtime and stores no credentials', () => {
  const input = storeMcpServerInput(source([app()]), url)
  expect(input).toMatchObject({ transport: 'http', url, name: 'Search', enabled: true, allowDynamicTools: false, secret: { action: 'keep' } })
  expect(input.assignments).toEqual(expect.arrayContaining(['model', 'opencode', 'continue', 'deepseek-harness', 'pi']))
  expect(JSON.stringify(input)).not.toContain('Bearer')
  expect(mcpServerInputSchema.safeParse(input).success).toBe(true)

  // Names and descriptions of the market may be longer than those of a server, or have line breaks.
  const long = storeMcpServerInput(source([app({ name: `A\nB${'c'.repeat(100)}`, description: 'd'.repeat(2000) })]), url)
  expect(long.name).toMatch(/^A Bc+$/u)
  expect(mcpServerInputSchema.safeParse(long).success).toBe(true)
  expect(storeMcpServerInput(source([app({ name: ' \n ' })]), url).name).toBe('ShareServer MCP')
})

it('refuses a withdrawn service and an unregistered device', () => {
  expect(() => storeMcpServerInput(source([]), url)).toThrow('已从商店移除')
  expect(() => storeMcpServerInput(source([app()]), 'http://example.com/mcp')).toThrow('已从商店移除')
  expect(() => storeMcpServerInput({ ...source([app()]), headers: undefined }, url)).toThrow('注册当前设备')
})
