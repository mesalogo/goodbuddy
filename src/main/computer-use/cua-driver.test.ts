import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  COMPUTER_USE_BROWSER_TOOL_NAMES,
  COMPUTER_USE_BROWSER_TOOL_NOTE,
  COMPUTER_USE_MCP_SERVER_ID,
  CUA_DRIVER_VERSION,
  createComputerUseMcpServer,
  isCuaDriverInstalled,
  requestMcpServers,
  resolveCuaDriverInstallation
} from './cua-driver'
import { mcpServerSummarySchema } from '../../shared/capability-contracts'
import { computerUseToolCatalog } from '../../shared/computer-use-tools'

const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe('Cua Driver installation', () => {
  it('resolves the packaged and development locations', () => {
    expect(resolveCuaDriverInstallation({
      appPath: 'app', resourcesPath: 'resources', packaged: true, platform: 'win32'
    })).toEqual({
      executable: join('resources', 'runtimes', 'cua-driver', 'cua-driver.exe'),
      policyFile: join('resources', 'runtimes', 'cua-driver', 'goodbuddy-policy.rego')
    })
    expect(resolveCuaDriverInstallation({
      appPath: 'app', resourcesPath: 'resources', packaged: false, platform: 'linux', arch: 'arm64'
    })).toEqual({
      executable: join('app', '.runtime-resources', 'cua-driver-arm64', 'cua-driver'),
      policyFile: join('app', '.runtime-resources', 'cua-driver-arm64', 'goodbuddy-policy.rego')
    })
  })

  it('requires both the executable and the policy', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'goodbuddy-cua-driver-'))
    directories.push(directory)
    const installation = {
      executable: join(directory, 'cua-driver'),
      policyFile: join(directory, 'goodbuddy-policy.rego')
    }
    await expect(isCuaDriverInstalled(installation)).resolves.toBe(false)
    await mkdir(directory, { recursive: true })
    await writeFile(installation.executable, '', { mode: 0o755 })
    await expect(isCuaDriverInstalled(installation)).resolves.toBe(false)
    await writeFile(installation.policyFile, '')
    await expect(isCuaDriverInstalled(installation)).resolves.toBe(true)
  })

  it('launches a valid direct stdio server with telemetry and updates off', () => {
    const server = createComputerUseMcpServer(
      { executable: '/opt/goodbuddy/cua-driver', policyFile: '/opt/goodbuddy/goodbuddy-policy.rego' },
      ['model', 'pi']
    )
    const { environment, toolNotes, preCall, ...summary } = server
    expect(preCall?.name).toBe('start_session')
    expect(mcpServerSummarySchema.parse(summary)).toEqual(summary)
    expect(Object.keys(toolNotes ?? {})).toEqual([...COMPUTER_USE_BROWSER_TOOL_NAMES])
    expect(server).toMatchObject({
      id: COMPUTER_USE_MCP_SERVER_ID,
      args: ['mcp', '--direct'],
      assignments: ['model', 'pi']
    })
    expect(environment).toMatchObject({
      DO_NOT_TRACK: '1',
      CUA_TELEMETRY: '0',
      CUA_DRIVER_RS_TELEMETRY_ENABLED: 'false',
      CUA_DRIVER_RS_UPDATE_CHECK: 'false',
      CUA_DRIVER_POLICY_FILE: '/opt/goodbuddy/goodbuddy-policy.rego'
    })
    for (const inherited of ['CUA_DRIVER_PERMISSION_MODE', 'CUA_DRIVER_DANGEROUSLY_BYPASS_APPROVALS']) {
      expect(environment).toHaveProperty(inherited, undefined)
    }
  })

  it('withholds only Computer Use from a request that excludes it', () => {
    const computerUse = createComputerUseMcpServer({ executable: 'cua-driver', policyFile: 'policy.rego' }, ['model'])
    const other = { ...computerUse, id: '00000000-0000-4000-8000-000000000001', name: 'Other' }
    expect(requestMcpServers([computerUse, other], {})).toEqual([computerUse, other])
    expect(requestMcpServers([computerUse, other], { excludeComputerUse: true })).toEqual([other])
    expect(requestMcpServers(undefined, { excludeComputerUse: true })).toEqual([])
  })

  it('stays in step with the pinned artifacts', () => {
    const lock = JSON.parse(readFileSync(join(process.cwd(), 'resources', 'cua-driver-artifacts.lock.json'), 'utf8')) as {
      version: string
      targets: Record<string, { url: string; size: number; sha256: string }>
    }
    expect(lock.version).toBe(CUA_DRIVER_VERSION)
    expect(Object.keys(lock.targets).sort()).toEqual([
      'darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64'
    ])
    for (const target of Object.values(lock.targets)) {
      expect(target.url).toContain(`/cua-driver-rs-v${CUA_DRIVER_VERSION}/`)
      expect(target.sha256).toMatch(/^[a-f0-9]{64}$/u)
      expect(target.size).toBeGreaterThan(0)
    }
  })

  it('describes every tool the policy leaves available', () => {
    const names: string[] = computerUseToolCatalog.map((tool) => tool.name)
    for (const browserTool of COMPUTER_USE_BROWSER_TOOL_NAMES) expect(names).toContain(browserTool)
    const server = createComputerUseMcpServer({ executable: 'cua-driver', policyFile: 'policy.rego' }, ['model'])
    expect(server.toolNotes?.browser_click).toBe(COMPUTER_USE_BROWSER_TOOL_NOTE)
    expect(server.toolNotes).not.toHaveProperty('click')
    expect(new Set(names).size).toBe(names.length)
    expect(names).toHaveLength(59)
    for (const withheld of ['install_extension', 'get_accessibility_tree', 'replay_trajectory', 'install_ffmpeg']) {
      expect(names).not.toContain(withheld)
    }
  })
})
