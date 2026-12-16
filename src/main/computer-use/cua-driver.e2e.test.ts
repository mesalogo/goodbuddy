import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { CapabilityService, type CapabilityCipher } from '../capabilities/capability-service'
import { KnowledgeMcpGateway } from '../agent/knowledge-mcp-gateway'
import { ModelToolProvider } from '../agent/model-tool-provider'
import type { KnowledgeService } from '../knowledge/knowledge-service'
import { isCuaDriverInstalled, resolveCuaDriverInstallation } from './cua-driver'
import { computerUseToolCatalog } from '../../shared/computer-use-tools'

/**
 * Drives the real bundled Cua Driver through GoodBuddy's MCP paths. It touches
 * the desktop, so it runs only on request:
 *   node build/cua-driver-resources.cjs
 *   GOODBUDDY_RUN_CUA_DRIVER_E2E=1 npx vitest run src/main/computer-use/cua-driver.e2e.test.ts
 */
const installation = resolveCuaDriverInstallation({
  appPath: process.cwd(),
  resourcesPath: '',
  packaged: false
})
const enabled =
  process.env.GOODBUDDY_RUN_CUA_DRIVER_E2E === '1' &&
  await isCuaDriverInstalled(installation)
const desktopTest = enabled ? it : it.skip

const cipher: CapabilityCipher = {
  isAvailable: () => true,
  encrypt: (value) => Buffer.from(value),
  decrypt: (value) => value.toString()
}
const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

async function createCapabilities(): Promise<CapabilityService> {
  const directory = await mkdtemp(join(tmpdir(), 'goodbuddy-cua-e2e-'))
  directories.push(directory)
  const service = new CapabilityService(
    join(directory, 'capabilities.json'),
    join(directory, 'builtin'),
    join(directory, 'imported'),
    cipher,
    { computerUse: installation }
  )
  await service.setBuiltinMcpServerEnabled('computer-use', true)
  return service
}

function textOf(parts: ReadonlyArray<{ type: string; text?: string }>): string {
  return parts.flatMap((part) => (part.type === 'text' && part.text ? [part.text] : [])).join('\n')
}

desktopTest('direct model: lists the driver tools and returns a full-size desktop screenshot', async () => {
  const servers = await (await createCapabilities()).getResolvedMcpServers('model')
  const workspace = await mkdtemp(join(tmpdir(), 'goodbuddy-cua-workspace-'))
  directories.push(workspace)
  const provider = new ModelToolProvider(workspace, servers)
  const signal = new AbortController().signal
  const context = { conversationId: 'cua-driver-e2e' } as const
  try {
    const allTools = await provider.listTools(context, signal)
    const tools = allTools.filter((tool) => tool.source === 'mcp')
    const definitionBytes = Buffer.byteLength(JSON.stringify(tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))))
    console.log(`Computer Use tool definitions: ${definitionBytes} bytes; all direct-model tools: ${Buffer.byteLength(JSON.stringify(allTools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))))} bytes`)
    // The direct-model runtime refuses more than 512KB of tool definitions in total.
    expect(definitionBytes).toBeLessThan(320 * 1024)
    const byName = new Map(tools.map((tool) => [tool.displayName?.split(' / ').at(-1), tool.name]))
    expect(new Set(byName.keys())).toEqual(new Set(computerUseToolCatalog.map((tool) => tool.name)))
    const description = (name: string) => tools.find((tool) => tool.name === byName.get(name))?.description ?? ''
    expect(description('browser_click')).toContain('GoodBuddy 内置浏览器')
    expect(description('click')).not.toContain('GoodBuddy 内置浏览器')

    const size = await provider.callTool(byName.get('get_screen_size')!, {}, signal, context)
    expect(textOf(size.parts)).toMatch(/\d+x\d+/u)

    const desktop = await provider.callTool(byName.get('get_desktop_state')!, {}, signal, context)
    const image = desktop.parts.find((part) => part.type === 'image')
    expect(image).toMatchObject({ mimeType: 'image/png' })
    // Larger than the former 256KB ceiling on any ordinary display.
    expect(Buffer.byteLength(image && image.type === 'image' ? image.data : '')).toBeGreaterThan(256 * 1024)

    if (process.platform === 'win32') {
      const launched = await provider.callTool(byName.get('launch_app')!, { path: 'C:\\Windows\\System32\\notepad.exe' }, signal, context)
      const launchText = textOf(launched.parts)
      const pid = Number(/"pid":\s*(\d+)/u.exec(launchText)?.[1])
      const windowId = Number(/"window_id":\s*(\d+)/u.exec(launchText)?.[1])
      expect(pid).toBeGreaterThan(0)
      try {
        const state = await provider.callTool(byName.get('get_window_state')!, {
          pid, window_id: windowId, include_screenshot: false, query: 'document|edit'
        }, signal, context)
        const stateText = textOf(state.parts)
        const snapshot = /"snapshot_id":"(s\d+)"/u.exec(stateText)?.[1]
        const row = /\[(\d+)\] (?:Document|Edit)/u.exec(stateText)?.[1]
        expect(snapshot && row).toBeTruthy()
        const typed = await provider.callTool(byName.get('type_text')!, {
          element_token: `${snapshot}:${row}`, text: 'GoodBuddy 电脑操作 e2e'
        }, signal, context)
        expect(textOf(typed.parts)).toContain('confirmed')
        const cleared = await provider.callTool(byName.get('get_window_state')!, {
          pid, window_id: windowId, include_screenshot: false, query: 'document|edit'
        }, signal, context)
        const clearedText = textOf(cleared.parts)
        await provider.callTool(byName.get('set_value')!, {
          element_token: `${/"snapshot_id":"(s\d+)"/u.exec(clearedText)?.[1]}:${/\[(\d+)\] (?:Document|Edit)/u.exec(clearedText)?.[1]}`,
          value: ''
        }, signal, context)
      } finally {
        await provider.callTool(byName.get('kill_app')!, { pid }, signal, context)
      }
    }
  } finally {
    await provider.dispose()
  }
}, 120_000)

desktopTest('Agent Runtime gateway: proxies the driver with a large image result', async () => {
  const servers = await (await createCapabilities()).getResolvedMcpServers('opencode')
  const gateway = new KnowledgeMcpGateway({} as unknown as KnowledgeService)
  await gateway.start()
  const controller = new AbortController()
  const token = gateway.grantCustomMcp('cua-driver-e2e', servers, controller.signal)!
  const client = new Client({ name: 'cua-driver-e2e', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(gateway.getEndpoint()!), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } }
  }))
  try {
    const { tools } = await client.listTools()
    const desktopTool = tools.find((tool) => tool.name.endsWith('_get_desktop_state'))
    expect(tools).toHaveLength(computerUseToolCatalog.length)
    expect(tools.find((tool) => tool.name.endsWith('_browser_click'))?.description).toContain('GoodBuddy 内置浏览器')
    const result = await client.callTool({ name: desktopTool!.name, arguments: {} }, undefined, { timeout: 60_000 })
    const image = (result.content as Array<{ type: string; data?: string }>).find((block) => block.type === 'image')
    expect(image?.data?.length ?? 0).toBeGreaterThan(256 * 1024)
  } finally {
    gateway.revoke(token)
    await client.close()
    controller.abort()
    await gateway.dispose()
  }
}, 120_000)
