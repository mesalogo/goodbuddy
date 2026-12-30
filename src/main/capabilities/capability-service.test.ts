import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import {
  afterEach,
  describe,
  expect,
  it,
  vi
} from 'vitest'
import {
  CapabilityService,
  type CapabilityCipher,
  type CapabilityServiceOptions
} from './capability-service'
import {
  BrowserProfileService,
  MemoryBrowserProfileStore
} from './browser-profile-service'
import { CapabilityDiagnostics } from './capability-diagnostics'
import { COMPUTER_USE_MCP_SERVER_ID } from '../computer-use/cua-driver'

const temporaryDirectories: string[] = []

const cipher: CapabilityCipher = {
  isAvailable: () => true,
  encrypt: (value) => Buffer.from(`encrypted:${value}`),
  decrypt: (value) => value.toString().replace(/^encrypted:/u, '')
}

class FailingBrowserProfileService extends BrowserProfileService {
  failNextAddAfterSave = false
  failNextRemoveAfterSave = false

  override async addReference(
    ...args: Parameters<BrowserProfileService['addReference']>
  ): ReturnType<BrowserProfileService['addReference']> {
    const result = await super.addReference(...args)
    if (this.failNextAddAfterSave) {
      this.failNextAddAfterSave = false
      throw new Error('Injected add reference failure')
    }
    return result
  }

  override async removeReference(
    ...args: Parameters<BrowserProfileService['removeReference']>
  ): ReturnType<BrowserProfileService['removeReference']> {
    const result = await super.removeReference(...args)
    if (this.failNextRemoveAfterSave) {
      this.failNextRemoveAfterSave = false
      throw new Error('Injected remove reference failure')
    }
    return result
  }
}

async function writeSkill(
  root: string,
  id: string,
  name: string,
  body = '仅用于离线测试。'
): Promise<void> {
  const directory = join(root, id)
  await mkdir(directory, { recursive: true })
  await writeFile(
    join(directory, 'SKILL.md'),
    [
      '---',
      `id: ${id}`,
      `name: ${name}`,
      `description: ${name}的测试说明`,
      'version: 1.0.0',
      'tags:',
      '  - 测试',
      '---',
      '',
      `# ${name}`,
      '',
      body
    ].join('\n'),
    'utf8'
  )
}

it('reads the device credentials of a store MCP only when connecting and never stores them', async () => {
  const getStoreMcpHeaders = vi.fn(async () => ({ Authorization: 'Bearer device-proof' }))
  const { service, filePath } = await createService({ platform: 'win32', architecture: 'x64', getStoreMcpHeaders })
  const url = 'http://10.0.0.2:8088/api/v1/device-sharing/store/mcp/search'
  const input = { name: 'Search', description: '', enabled: true, allowDynamicTools: false, assignments: ['model' as const], transport: 'http' as const }
  await service.saveMcpServer(undefined, { ...input, url, secret: { action: 'keep' } })
  await service.saveMcpServer(undefined, { ...input, name: 'Own token', url, secret: { action: 'replace', value: 'own' } })
  await service.saveMcpServer(undefined, { ...input, name: 'Other', url: 'https://mcp.example.com/mcp', secret: { action: 'keep' } })

  const servers = await service.getResolvedMcpServers('model')
  expect(servers.map(({ name, storeHeaders }) => [name, storeHeaders !== undefined])).toEqual(
    expect.arrayContaining([['Search', true], ['Own token', false], ['Other', false]]))
  expect(getStoreMcpHeaders).not.toHaveBeenCalled()
  await expect(servers.find(({ name }) => name === 'Search')!.storeHeaders!()).resolves.toEqual({ Authorization: 'Bearer device-proof' })
  expect(getStoreMcpHeaders).toHaveBeenCalledExactlyOnceWith(url)
  expect(await readFile(filePath, 'utf8')).not.toContain('device-proof')
})

async function createService(
  options: CapabilityServiceOptions = {
    platform: 'win32',
    architecture: 'x64',
    electronTarget: true,
    browserProfiles: new BrowserProfileService(
      new MemoryBrowserProfileStore()
    )
  }
): Promise<{
  directory: string
  filePath: string
  builtinRoot: string
  importedRoot: string
  service: CapabilityService
}> {
  const directory = await mkdtemp(join(tmpdir(), 'goodbuddy-capabilities-'))
  temporaryDirectories.push(directory)
  const filePath = join(directory, 'capabilities.json')
  const builtinRoot = join(directory, 'builtin')
  const importedRoot = join(directory, 'imported')
  await writeSkill(builtinRoot, 'document-writing', '文档写作')
  return {
    directory,
    filePath,
    builtinRoot,
    importedRoot,
    service: new CapabilityService(
      filePath,
      builtinRoot,
      importedRoot,
      cipher,
      options
    )
  }
}

afterEach(async () => {
  delete process.env.GOODBUDDY_CAPABILITY_SERVICE_SECRET
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })
    )
  )
})

describe('CapabilityService', () => {
  it('persists Obsidian scope independently of enablement and assignments', async () => {
    const { service, filePath, builtinRoot, importedRoot } = await createService()
    expect(await service.getObsidianSettings()).toEqual({ vaultPath: '' })
    const saved = await service.updateObsidianSettings({ vaultPath: '  /notes/work  ' })
    expect(saved.obsidian).toEqual({ vaultPath: '/notes/work' })
    expect(saved.builtinMcpServers).toContainEqual({
      id: 'obsidian', enabled: false, assignments: ['model', 'opencode', 'continue', 'pi']
    })
    await service.setBuiltinMcpServerEnabled('obsidian', true)
    await service.setBuiltinMcpServerAssignments('obsidian', ['continue'])
    const reloaded = new CapabilityService(filePath, builtinRoot, importedRoot, cipher)
    expect(await reloaded.getObsidianSettings()).toEqual({ vaultPath: '/notes/work' })
    expect((await reloaded.getSnapshot()).builtinMcpServers).toContainEqual({
      id: 'obsidian', enabled: true, assignments: ['continue']
    })
    const settings = await reloaded.getObsidianSettings()
    settings.vaultPath = '/mutated'
    expect(await reloaded.getObsidianSettings()).toEqual({ vaultPath: '/notes/work' })
    await expect(reloaded.updateObsidianSettings({ vaultPath: '', readOnly: true } as never)).rejects.toThrow()
    expect((await reloaded.updateObsidianSettings({ vaultPath: ' ' })).obsidian).toEqual({ vaultPath: '' })
  })

  it.each([1, 5, 6])('loads version %i without enabling Obsidian or losing existing settings', async (version) => {
    const { service, filePath, builtinRoot, importedRoot } = await createService()
    await service.setBuiltinMcpServerEnabled('knowledge-base', false)
    const stored = JSON.parse(await readFile(filePath, 'utf8'))
    delete stored.obsidian
    delete stored.builtinMcpServers.obsidian
    delete stored.builtinMcpServers['story-graph']
    delete stored.builtinMcpServers['goodbuddy-app']
    stored.version = version
    if (version === 5) {
      delete stored.builtinMcpServers['builtin-browser']
      delete stored.builtinMcpServers['computer-use']
    }
    // Versions before 8 also stored the Linux desktop preview.
    stored.computerCapabilities['linux-desktop-control'] = { enabled: false, browserProfileId: null }
    if (version === 1) {
      delete stored.builtinMcpServers
      delete stored.webSearch
      delete stored.computerCapabilities
    }
    await writeFile(filePath, JSON.stringify(stored))
    const reloaded = new CapabilityService(filePath, builtinRoot, importedRoot, cipher)
    const snapshot = await reloaded.getSnapshot()
    expect(snapshot.obsidian).toEqual({ vaultPath: '' })
    expect(snapshot.warnings).toBeUndefined()
    expect(snapshot.builtinMcpServers).toContainEqual({
      id: 'obsidian', enabled: false, assignments: ['model', 'opencode', 'continue', 'pi']
    })
    expect(snapshot.builtinMcpServers).toContainEqual({
      id: 'goodbuddy-app', enabled: false, assignments: ['model', 'opencode', 'continue', 'pi']
    })
    if (version !== 1) expect(snapshot.builtinMcpServers).toContainEqual({
      id: 'knowledge-base', enabled: false, assignments: ['model', 'opencode', 'continue', 'pi']
    })
  })

  it('derives image assignments from saved profiles without persisting or exposing connection data', async () => {
    const image = { id: '00000000-0000-4000-8000-000000000001', name: 'Image', protocol: 'openai-images-generations', allowConversationInvocation: true, apiKey: 'must-not-leak' }
    let profiles = [image]
    const getSavedModelProfiles = vi.fn(async () => profiles)
    const { service, filePath, builtinRoot, importedRoot } = await createService({ getSavedModelProfiles })
    const all = ['model', 'opencode', 'continue', 'deepseek-harness', 'pi']
    expect((await service.getSnapshot()).imageGeneration).toEqual({ modelProfiles: [{ id: image.id, name: image.name }], assignments: all })
    profiles = [image, { ...image, id: '00000000-0000-4000-8000-000000000002' }]
    expect((await service.getSnapshot()).imageGeneration?.modelProfiles).toHaveLength(2)
    profiles = [{ ...image, allowConversationInvocation: false }, profiles[1]!]
    expect((await service.getSnapshot()).imageGeneration).toMatchObject({ assignments: all, modelProfiles: [{ id: profiles[1]!.id }] })
    profiles = [{ ...image, allowConversationInvocation: false }, { ...image, protocol: 'openai-chat-completions' }]
    expect((await service.getSnapshot()).imageGeneration).toEqual({ modelProfiles: [], assignments: [] })
    profiles = []
    expect((await service.getSnapshot()).imageGeneration?.assignments).toEqual([])
    profiles = [image]
    const reloaded = new CapabilityService(filePath, builtinRoot, importedRoot, cipher, { getSavedModelProfiles })
    expect((await reloaded.getSnapshot()).imageGeneration?.assignments).toEqual(all)
    await service.setBuiltinMcpServerEnabled('knowledge-base', false)
    expect(await readFile(filePath, 'utf8')).not.toContain('imageGeneration')
    expect((await service.getSnapshot()).imageGeneration?.assignments).toEqual(all)
    expect((await new CapabilityService(filePath, builtinRoot, importedRoot, cipher).getSnapshot()).imageGeneration).toEqual({ modelProfiles: [], assignments: [] })
  })

  it('memoizes concurrent loads and retries after a failed load', async () => {
    const initialStore = {
      load: vi.fn(async () => undefined),
      save: vi.fn(async () => undefined)
    }
    const created = await createService({
      platform: 'win32',
      architecture: 'x64',
      electronTarget: true,
      browserProfiles: new BrowserProfileService(initialStore)
    })

    await Promise.all([
      created.service.getComputerCapabilityStatus('host-browser-control'),
      created.service.getComputerCapabilityStatus('host-browser-control'),
      created.service.getComputerCapabilityStatus('host-browser-control')
    ])
    expect(initialStore.load).toHaveBeenCalledOnce()

    let profileLoads = 0
    const browserProfiles = new BrowserProfileService({
      load: vi.fn(async () => {
        profileLoads += 1
        if (profileLoads === 1) {
          throw new Error('Injected profile load failure')
        }
        return undefined
      }),
      save: vi.fn(async () => undefined)
    })
    const retrying = new CapabilityService(
      created.filePath,
      created.builtinRoot,
      created.importedRoot,
      cipher,
      {
        platform: 'win32',
        architecture: 'x64',
        electronTarget: true,
        browserProfiles
      }
    )

    await expect(
      Promise.all([
        retrying.getComputerCapabilityStatus('host-browser-control'),
        retrying.getComputerCapabilityStatus('host-browser-control')
      ])
    ).rejects.toThrow('Injected profile load failure')
    await expect(
      retrying.getComputerCapabilityStatus('host-browser-control')
    ).resolves.toEqual({ enabled: true, supported: true })
    expect(profileLoads).toBe(2)
  })

  it('enables the browser by default and synchronizes its switch', async () => {
    const { service } = await createService()

    await expect(
      service.getComputerCapabilityStatus('host-browser-control')
    ).resolves.toEqual({ enabled: true, supported: true })

    await service.setBuiltinMcpServerEnabled('builtin-browser', false
    )
    await expect(
      service.getComputerCapabilityStatus('host-browser-control')
    ).resolves.toEqual({ enabled: false, supported: true })
    await expect(service.getSnapshot()).resolves.toMatchObject({
      builtinMcpServers: expect.arrayContaining([
        expect.objectContaining({
          id: 'builtin-browser',
          enabled: false
        })
      ])
    })
  })

  it('enables direct-model web search by default and persists its switch', async () => {
    const { filePath, builtinRoot, importedRoot, service } =
      await createService()

    await expect(service.getSnapshot()).resolves.toMatchObject({
      webSearch: {
        provider: 'exa',
        enabled: true,
        tools: ['web_search', 'web_fetch']
      }
    })
    await service.setWebSearchEnabled(false)
    await expect(
      service.getWebSearchCapabilityStatus()
    ).resolves.toEqual({ enabled: false })

    const reloaded = new CapabilityService(
      filePath,
      builtinRoot,
      importedRoot,
      cipher
    )
    await expect(reloaded.getSnapshot()).resolves.toMatchObject({
      webSearch: { enabled: false }
    })
  })

  it('keeps Computer Use off until the bundled driver exists, then serves it as stdio MCP', async () => {
    const { directory, service: withoutDriver } = await createService()
    await expect(withoutDriver.setBuiltinMcpServerEnabled('computer-use', true))
      .rejects.toThrow('未包含 Cua Driver')

    const driverDirectory = join(directory, 'cua-driver')
    await mkdir(driverDirectory, { recursive: true })
    const installation = {
      executable: join(driverDirectory, 'cua-driver'),
      policyFile: join(driverDirectory, 'goodbuddy-policy.rego')
    }
    await writeFile(installation.executable, '', { mode: 0o755 })
    await writeFile(installation.policyFile, 'package cua.policy\n')
    const { service } = await createService({ computerUse: installation })
    expect((await service.getSnapshot()).builtinMcpServers).toContainEqual({
      id: 'computer-use', enabled: false, assignments: ['model', 'opencode', 'continue', 'pi'], available: true
    })
    await expect(service.getResolvedMcpServers('model')).resolves.toEqual([])

    await service.setBuiltinMcpServerEnabled('computer-use', true)
    await service.setBuiltinMcpServerAssignments('computer-use', ['model', 'opencode'])
    const [server] = await service.getResolvedMcpServers('opencode')
    expect(server).toMatchObject({
      id: COMPUTER_USE_MCP_SERVER_ID,
      transport: 'stdio',
      command: installation.executable,
      args: ['mcp', '--direct'],
      assignments: ['model', 'opencode'],
      environment: {
        DO_NOT_TRACK: '1',
        CUA_DRIVER_RS_TELEMETRY_ENABLED: 'false',
        CUA_DRIVER_RS_UPDATE_CHECK: 'false',
        CUA_DRIVER_POLICY_FILE: installation.policyFile
      }
    })
    expect(server?.environment).toHaveProperty('CUA_DRIVER_PERMISSION_MODE', undefined)
    await expect(service.getResolvedMcpServers('continue')).resolves.toEqual([])
    await expect(service.getResolvedMcpServers('deepseek-harness')).resolves.toEqual([])
    await expect(service.getEnabledBuiltinMcpServerIds('model')).resolves.toContain('computer-use')
    // Remote projects run elsewhere, so they never drive this desktop.
    await expect(service.getResolvedMcpServers('opencode', { remoteProject: true })).resolves.toEqual([])
    await expect(service.getEnabledBuiltinMcpServerIds('model', { remoteProject: true }))
      .resolves.not.toContain('computer-use')
    // The synthesized server never appears among user-configured servers.
    expect((await service.getSnapshot()).mcpServers).toEqual([])

    await rm(installation.executable)
    await expect(service.getResolvedMcpServers('model')).resolves.toEqual([])
    await expect(service.getEnabledBuiltinMcpServerIds('model')).resolves.not.toContain('computer-use')
  })

  it('persists built-in MCP enablement and supported runtime assignments', async () => {
    const { filePath, builtinRoot, importedRoot, service } =
      await createService()

    await expect(service.getSnapshot()).resolves.toMatchObject({
      builtinMcpServers: [
        { id: 'story-graph', enabled: true, assignments: ['model', 'opencode', 'continue', 'deepseek-harness', 'pi'] },
        {
          id: 'knowledge-base',
          enabled: true,
          assignments: ['model', 'opencode', 'continue', 'pi']
        },
        {
          id: 'magic-notes',
          enabled: true,
          assignments: ['model', 'opencode', 'continue', 'pi']
        },
        {
          id: 'goodbuddy-config',
          enabled: true,
          assignments: ['model', 'opencode', 'continue', 'pi']
        },
        {
          id: 'goodbuddy-app',
          enabled: false,
          assignments: ['model', 'opencode', 'continue', 'pi']
        },
        {
          id: 'builtin-browser',
          enabled: true,
          assignments: ['model', 'opencode', 'continue', 'pi']
        },
        {
          id: 'obsidian',
          enabled: false,
          assignments: ['model', 'opencode', 'continue', 'pi']
        },
        {
          id: 'computer-use',
          enabled: false,
          assignments: ['model', 'opencode', 'continue', 'pi'],
          available: false
        }
      ]
    })

    await service.setBuiltinMcpServerEnabled('magic-notes', false)
    await service.setBuiltinMcpServerAssignments('knowledge-base', [
      'model'
    ])
    await service.setBuiltinMcpServerEnabled('builtin-browser', true)
    await service.setBuiltinMcpServerAssignments('builtin-browser', [
      'continue'
    ])
    expect(() =>
      service.setBuiltinMcpServerAssignments('knowledge-base', [
        'deepseek-harness'
      ])
    ).toThrow('DeepSeek Harness 当前不支持内置 MCP')

    await expect(
      service.getEnabledBuiltinMcpServerIds('model')
    ).resolves.toEqual(['story-graph', 'knowledge-base', 'goodbuddy-config'])
    await expect(
      service.getEnabledBuiltinMcpServerIds('opencode')
    ).resolves.toEqual(['story-graph', 'goodbuddy-config'])
    await expect(
      service.getEnabledBuiltinMcpServerIds('continue')
    ).resolves.toEqual([
      'story-graph',
      'goodbuddy-config',
      'builtin-browser'
    ])
    await expect(
      service.getEnabledBuiltinMcpServerIds('deepseek-harness')
    ).resolves.toEqual(['story-graph'])

    await service.setBuiltinMcpServerAssignments('story-graph', ['deepseek-harness'])
    await expect(service.getEnabledBuiltinMcpServerIds('model')).resolves.not.toContain('story-graph')
    await service.setBuiltinMcpServerEnabled('builtin-browser', false)

    const reloaded = new CapabilityService(
      filePath,
      builtinRoot,
      importedRoot,
      cipher
    )
    await expect(reloaded.getSnapshot()).resolves.toMatchObject({
      builtinMcpServers: expect.arrayContaining([
        expect.objectContaining({ id: 'story-graph', assignments: ['deepseek-harness'] }),
        expect.objectContaining({
          id: 'knowledge-base',
          assignments: ['model']
        }),
        expect.objectContaining({
          id: 'magic-notes',
          enabled: false
        }),
        expect.objectContaining({
          id: 'builtin-browser',
          enabled: false,
          assignments: ['continue']
        })
      ])
    })
  })

  it('discovers built-in skills and persists enablement and assignments', async () => {
    const { filePath, builtinRoot, importedRoot, service } =
      await createService()

    await expect(service.getSnapshot()).resolves.toMatchObject({
      skills: [
        {
          id: 'document-writing',
          source: 'builtin',
          enabled: true,
          assignments: [
            'model',
            'opencode',
            'continue',
            'deepseek-harness',
            'pi'
          ]
        }
      ]
    })

    await service.setSkillEnabled('document-writing', false)
    await service.setSkillAssignments('document-writing', ['model'])

    const reloaded = new CapabilityService(
      filePath,
      builtinRoot,
      importedRoot,
      cipher
    )
    await expect(reloaded.getSnapshot()).resolves.toMatchObject({
      skills: [
        {
          id: 'document-writing',
          enabled: false,
          assignments: ['model']
        }
      ]
    })
    await expect(
      reloaded.getSkillInstructions('continue', 10_000)
    ).resolves.toBe('')
    await reloaded.setSkillEnabled('document-writing', true)
    await expect(
      reloaded.getSkillInstructions('model', 10_000)
    ).resolves.toContain('仅用于离线测试')
    await expect(
      reloaded.getRuntimeSkillContext('model', 10_000)
    ).resolves.toMatchObject({
      instructions: expect.stringContaining('仅用于离线测试'),
      packages: [
        {
          id: 'document-writing',
          directory: join(builtinRoot, 'document-writing')
        }
      ]
    })
  })

  it('disables product marketing skills by default and preserves explicit enablement', async () => {
    const { filePath, builtinRoot, importedRoot, service } =
      await createService()
    await Promise.all([
      writeSkill(builtinRoot, 'product-marketing', '产品市场'),
      writeSkill(builtinRoot, 'product-evidence', '产品证据'),
      writeSkill(builtinRoot, 'product-presentation', '产品演示'),
      writeSkill(builtinRoot, 'deai-writing', '中文审校'),
      writeSkill(builtinRoot, 'longdoc-docx', '长文导出')
    ])

    const snapshot = await service.getSnapshot()
    expect(snapshot.skills).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'product-marketing',
          enabled: false
        }),
        expect.objectContaining({
          id: 'product-evidence',
          enabled: false
        }),
        expect.objectContaining({
          id: 'product-presentation',
          enabled: false
        }),
        expect.objectContaining({ id: 'deai-writing', enabled: true }),
        expect.objectContaining({ id: 'longdoc-docx', enabled: true })
      ])
    )

    await service.setSkillEnabled('product-marketing', true)
    const reloaded = new CapabilityService(
      filePath,
      builtinRoot,
      importedRoot,
      cipher
    )
    await expect(reloaded.getSnapshot()).resolves.toMatchObject({
      skills: expect.arrayContaining([
        expect.objectContaining({
          id: 'product-marketing',
          enabled: true
        })
      ])
    })
  })

  it('imports and removes a managed SKILL.md package', async () => {
    const { directory, service } = await createService()
    const packageRoot = join(directory, 'source-skill')
    await writeSkill(packageRoot, 'meeting-helper', '会议助手')
    const source = join(packageRoot, 'meeting-helper')
    await writeFile(join(source, 'template.txt'), 'template', 'utf8')

    const imported = await service.importSkill(source)
    expect(imported.skills).toContainEqual(
      expect.objectContaining({
        id: 'meeting-helper',
        source: 'imported'
      })
    )

    const removed = await service.removeSkill('meeting-helper')
    expect(removed.skills).not.toContainEqual(
      expect.objectContaining({ id: 'meeting-helper' })
    )
    await expect(
      service.removeSkill('document-writing')
    ).rejects.toThrow('只能删除已导入')
  })

  it('imports a standard SKILL.md that identifies itself by name', async () => {
    const { directory, service } = await createService()
    const source = join(directory, 'standard-source', 'summarize-diff')
    await mkdir(source, { recursive: true })
    await writeFile(
      join(source, 'SKILL.md'),
      [
        '---',
        'name: summarize-diff',
        'description: |',
        '  概括暂存的改动。',
        '  当用户需要待提交变更摘要时使用。',
        'allowed-tools:',
        '  - Read',
        '  - Grep',
        'compatibility: droid',
        '---',
        '',
        '# Summarize Diff',
        '',
        '仅用于离线测试。'
      ].join('\n'),
      'utf8'
    )

    const imported = await service.importSkill(source)

    expect(imported.skills).toContainEqual(
      expect.objectContaining({
        id: 'summarize-diff',
        source: 'imported',
        description: '概括暂存的改动。 当用户需要待提交变更摘要时使用。'
      })
    )
  })

  it('accepts a Skill directory whose name differs from its ID', async () => {
    const { directory, service } = await createService()
    const source = join(directory, '3d-print-skill')
    await mkdir(source, { recursive: true })
    await writeFile(
      join(source, 'SKILL.md'),
      [
        '---',
        'id: 3d-print',
        'name: 3D Print',
        'description: 3D 打印测试技能',
        '---',
        '',
        '# 3D Print',
        '',
        '仅用于离线测试。'
      ].join('\n'),
      'utf8'
    )

    const imported = await service.importSkill(source)

    expect(imported.skills).toContainEqual(
      expect.objectContaining({ id: '3d-print', source: 'imported' })
    )
  })

  it('imports every Skill found under a suite directory', async () => {
    const { directory, service } = await createService()
    const suite = join(directory, 'suite', 'skills')
    await writeSkill(suite, 'alpha-skill', 'Alpha')
    await writeSkill(suite, 'beta-skill', 'Beta')

    const imported = await service.importSkill(join(directory, 'suite'))

    expect(imported.skills.map((skill) => skill.id)).toEqual(
      expect.arrayContaining(['alpha-skill', 'beta-skill'])
    )
  })

  it('reports a readable error when the selected directory has no SKILL.md', async () => {
    const { directory, service } = await createService()
    const empty = join(directory, 'empty-directory')
    await mkdir(empty, { recursive: true })

    await expect(service.importSkill(empty)).rejects.toThrow(
      '没有找到 SKILL.md'
    )
  })

  it('exposes the skill directory and names skills dropped by the budget', async () => {
    const { builtinRoot, service } = await createService()
    await writeSkill(
      builtinRoot,
      'oversized-skill',
      '超长技能',
      '超长技能说明。'.repeat(80)
    )

    const instructions = await service.getSkillInstructions('model')
    expect(instructions).toContain(join(builtinRoot, 'document-writing'))
    expect(instructions).toContain(join(builtinRoot, 'oversized-skill'))

    const truncated = await service.getSkillInstructions('model', 200)
    expect(truncated).toContain('因超出注入上限未加载')
    expect(truncated).toContain('超长技能')

    const fullyTruncated = await service.getSkillInstructions('model', 1)
    expect(fullyTruncated).toContain('因超出注入上限未加载')
    expect(fullyTruncated).toContain('文档写作')
    expect(fullyTruncated).toContain('超长技能')
  })

  it('omits Skill names that exceed the OpenCode native limit', async () => {
    const { builtinRoot, service } = await createService()
    const longId = `a${'-a'.repeat(32)}`
    await writeSkill(builtinRoot, longId, '超长名称技能')

    const openCodeContext =
      await service.getRuntimeSkillContext('opencode')
    expect(openCodeContext.instructions).toContain(
      '超过 OpenCode 的 64 字符上限'
    )
    expect(openCodeContext.instructions).toContain('超长名称技能')
    expect(openCodeContext.packages).not.toContainEqual(
      expect.objectContaining({ id: longId })
    )

    const modelContext = await service.getRuntimeSkillContext('model')
    expect(modelContext.packages).toContainEqual(
      expect.objectContaining({ id: longId })
    )
  })

  it('imports a managed Skill from a ZIP package', async () => {
    const { directory, importedRoot, service } = await createService()
    const packageRoot = join(directory, 'zip-source')
    await writeSkill(packageRoot, 'meeting-helper', '会议助手')
    const skillMarkdown = await readFile(
      join(packageRoot, 'meeting-helper', 'SKILL.md')
    )
    const archivePath = join(directory, 'meeting-helper.zip')
    await writeFile(
      archivePath,
      zipSync({
        'meeting-helper/SKILL.md': skillMarkdown,
        'meeting-helper/template.txt': strToU8('template')
      })
    )

    const imported = await service.importSkill(archivePath)

    expect(imported.skills).toContainEqual(
      expect.objectContaining({
        id: 'meeting-helper',
        source: 'imported'
      })
    )
    await expect(
      readFile(
        join(importedRoot, 'meeting-helper', 'template.txt'),
        'utf8'
      )
    ).resolves.toBe('template')
  })

  describe('Skills from the store', () => {
    const storeSkill = (version: string, files: Record<string, string> = {}, frontmatter: string[] = []) => ({
      skillId: 'meeting-helper',
      name: '会议纪要',
      version,
      sha512: `sha512-${version}`,
      bytes: zipSync({
        'SKILL.md': strToU8([
          '---', 'id: meeting-helper', 'name: 会议助手', 'description: 整理会议纪要', ...frontmatter, '---', '', '正文'
        ].join('\n')),
        ...Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)]))
      })
    })
    const find = (snapshot: { skills: { id: string }[] }) =>
      snapshot.skills.find(({ id }) => id === 'meeting-helper')

    it('installs, keeps the user settings on update, and removes a Skill', async () => {
      const { importedRoot, service } = await createService()
      const first = find(await service.installStoreSkill(storeSkill('1.0.0', { 'old.txt': 'old', 'shared.txt': '1' })))
      expect(first).toMatchObject({ source: 'imported', name: '会议助手', storeName: '会议纪要', storeVersion: '1.0.0', enabled: true })
      expect((first as { assignments?: string[] }).assignments).toHaveLength(5)

      await service.setSkillAssignments('meeting-helper', ['model'])
      await service.setSkillEnabled('meeting-helper', false)
      // Only an attachment changed: the digest still differs, so Runtimes load it again.
      const second = find(await service.installStoreSkill(storeSkill('1.1.0', { 'shared.txt': '2' })))
      expect(second).toMatchObject({ storeVersion: '1.1.0', enabled: false, assignments: ['model'] })
      expect((second as { digest?: string }).digest).not.toBe((first as { digest?: string }).digest)
      expect((await readdir(join(importedRoot, 'meeting-helper'))).sort())
        .toEqual(['.goodbuddy-store.json', 'SKILL.md', 'shared.txt'])
      expect(await readdir(importedRoot)).toEqual(['meeting-helper'])

      expect(find(await service.removeSkill('meeting-helper'))).toBeUndefined()
    })

    it('never replaces a built-in Skill or one the user added', async () => {
      const { directory, service } = await createService()
      await writeSkill(join(directory, 'own'), 'meeting-helper', '我的会议助手')
      await service.importSkill(join(directory, 'own', 'meeting-helper'))
      await expect(service.installStoreSkill(storeSkill('1.0.0'))).rejects.toThrow('删除后才能从商店安装')
      expect(find(await service.getSnapshot())).toMatchObject({ name: '我的会议助手' })

      const builtin = storeSkill('1.0.0')
      builtin.skillId = 'document-writing'
      builtin.bytes = zipSync({ 'SKILL.md': strToU8('---\nid: document-writing\nname: 写作\ndescription: 写作\n---\n正文') })
      await expect(service.installStoreSkill(builtin)).rejects.toThrow('已内置同名 Skill')
    })

    it('keeps the installed version when an update cannot be used', async () => {
      const { importedRoot, service } = await createService()
      await service.installStoreSkill(storeSkill('1.0.0'))
      const invalid = storeSkill('1.1.0')
      invalid.bytes = zipSync({ 'SKILL.md': strToU8('---\nid: meeting-helper\nname: [\n---\n正文') })
      await expect(service.installStoreSkill(invalid)).rejects.toThrow('SKILL.md 格式不受支持')
      const other = storeSkill('1.1.0')
      other.bytes = zipSync({ 'SKILL.md': strToU8('---\nid: other\nname: Other\ndescription: Other\n---\n正文') })
      await expect(service.installStoreSkill(other)).rejects.toThrow('与商店中的不一致')
      expect(find(await service.getSnapshot())).toMatchObject({ storeVersion: '1.0.0' })
      expect(await readdir(importedRoot)).toEqual(['meeting-helper'])
    })

    it('accepts numeric versions and longer descriptions', async () => {
      const { service } = await createService()
      const long = storeSkill('1.0.0')
      long.bytes = zipSync({
        'SKILL.md': strToU8(`---\nid: meeting-helper\nname: 会议助手\nversion: 1.5\ndescription: ${'说'.repeat(1024)}\n---\n正文`)
      })
      expect(find(await service.installStoreSkill(long))).toMatchObject({ version: '1.5', description: '说'.repeat(1024) })
    })

    it('treats an imported copy of a store Skill as the user’s own', async () => {
      const source = await createService()
      await source.service.installStoreSkill(storeSkill('1.0.0'))
      const { service } = await createService()
      const copy = find(await service.importSkill(join(source.importedRoot, 'meeting-helper')))
      expect(copy).toMatchObject({ source: 'imported' })
      expect(copy).not.toHaveProperty('storeVersion')
    })
  })

  it('rejects unsafe paths in a Skill ZIP package', async () => {
    const { directory, importedRoot, service } = await createService()
    const packageRoot = join(directory, 'unsafe-source')
    await writeSkill(packageRoot, 'unsafe-skill', '不安全 Skill')
    const skillMarkdown = await readFile(
      join(packageRoot, 'unsafe-skill', 'SKILL.md')
    )
    const archivePath = join(directory, 'unsafe-skill.zip')
    await writeFile(
      archivePath,
      zipSync({
        '../escape.txt': strToU8('escape'),
        'unsafe-skill/SKILL.md': skillMarkdown
      })
    )

    await expect(service.importSkill(archivePath)).rejects.toThrow(
      'Skill ZIP 包含不安全路径'
    )
    await expect(
      readFile(join(importedRoot, 'escape.txt'), 'utf8')
    ).rejects.toThrow()
  })

  it('encrypts remote MCP secrets and never returns them publicly', async () => {
    const { filePath, service } = await createService()
    const snapshot = await service.saveMcpServer(undefined, {
      name: 'Remote MCP',
      description: 'Remote test server',
      enabled: true,
      allowDynamicTools: true,
      assignments: ['model'],
      secret: { action: 'replace', value: 'secret-token-value' },
      transport: 'http',
      url: 'https://mcp.example.com/mcp'
    })
    const server = snapshot.mcpServers[0]
    expect(server).toMatchObject({
      name: 'Remote MCP',
      transport: 'http',
      allowDynamicTools: true,
      secretConfigured: true
    })
    expect(JSON.stringify(snapshot)).not.toContain('secret-token-value')
    expect(await readFile(filePath, 'utf8')).not.toContain(
      'secret-token-value'
    )
    if (!server) {
      throw new Error('Expected saved MCP server')
    }
    await expect(
      service.getResolvedMcpServer(server.id)
    ).resolves.toMatchObject({
      secret: 'secret-token-value'
    })
  })

  it('stores stdio command and arguments as separate values', async () => {
    const { service } = await createService()
    const snapshot = await service.saveMcpServer(undefined, {
      name: 'Local MCP',
      description: '',
      enabled: true,
      allowDynamicTools: false,
      assignments: ['model'],
      secret: { action: 'keep' },
      transport: 'stdio',
      command: 'node',
      args: ['server.js', '--safe']
    })

    expect(snapshot.mcpServers[0]).toMatchObject({
      transport: 'stdio',
      command: 'node',
      args: ['server.js', '--safe']
    })
  })

  it('allows bearer tokens over the full IPv4 loopback range', async () => {
    const { service } = await createService()

    await expect(
      service.saveMcpServer(undefined, {
        name: 'Loopback MCP',
        description: '',
        enabled: true,
        allowDynamicTools: false,
        assignments: ['model'],
        secret: { action: 'replace', value: 'secret-token-value' },
        transport: 'http',
        url: 'http://127.0.0.2/mcp'
      })
    ).resolves.toMatchObject({
      mcpServers: [
        expect.objectContaining({
          name: 'Loopback MCP',
          url: 'http://127.0.0.2/mcp'
        })
      ]
    })
  })

  it('allows bearer tokens over HTTP on any configured host', async () => {
    const { service } = await createService()

    const snapshot = await service.saveMcpServer(undefined, {
      name: 'Intranet MCP',
      description: '',
      enabled: true,
      allowDynamicTools: false,
      assignments: ['model'],
      secret: { action: 'replace', value: 'secret-token-value' },
      transport: 'http',
      url: 'http://mcp.internal/mcp'
    })
    expect(snapshot).toMatchObject({
      mcpServers: [
        expect.objectContaining({
          name: 'Intranet MCP',
          secretConfigured: true,
          url: 'http://mcp.internal/mcp'
        })
      ]
    })
    const server = snapshot.mcpServers[0]
    if (!server) {
      throw new Error('Expected saved intranet MCP server')
    }
    await expect(
      service.getResolvedMcpServer(server.id)
    ).resolves.toMatchObject({ secret: 'secret-token-value' })
  })

  it('allows public HTTP MCP servers with or without bearer tokens', async () => {
    const { service } = await createService()

    await expect(
      service.saveMcpServer(undefined, {
        name: 'Public plaintext MCP',
        description: '',
        enabled: true,
        allowDynamicTools: false,
        assignments: ['model'],
        secret: { action: 'replace', value: 'secret-token-value' },
        transport: 'http',
        url: 'http://mcp.example.com/mcp'
      })
    ).resolves.toMatchObject({
      mcpServers: [
        expect.objectContaining({
          url: 'http://mcp.example.com/mcp',
          secretConfigured: true
        })
      ]
    })

    await expect(
      service.saveMcpServer(undefined, {
        name: 'Public MCP without token',
        description: '',
        enabled: true,
        allowDynamicTools: false,
        assignments: ['model'],
        secret: { action: 'clear' },
        transport: 'http',
        url: 'http://mcp.example.com/no-token'
      })
    ).resolves.toMatchObject({
      mcpServers: expect.arrayContaining([
        expect.objectContaining({
          url: 'http://mcp.example.com/no-token',
          secretConfigured: false
        })
      ])
    })
  })

  it('allows MCP assignment to every supported runtime', async () => {
    const { service } = await createService()

    await expect(
      service.saveMcpServer(undefined, {
        name: 'Harness MCP',
        description: '',
        enabled: true,
        allowDynamicTools: false,
        assignments: ['deepseek-harness'],
        secret: { action: 'keep' },
        transport: 'stdio',
        command: 'node',
        args: ['server.js']
      })
    ).resolves.toMatchObject({
      mcpServers: [
        expect.objectContaining({
          assignments: ['deepseek-harness']
        })
      ]
    })
    await expect(
      service.getResolvedMcpServers('deepseek-harness')
    ).resolves.toHaveLength(1)
    await expect(
      service.saveMcpServer(undefined, {
        name: 'Agent MCP',
        description: '',
        enabled: true,
        allowDynamicTools: false,
        assignments: ['opencode', 'continue'],
        secret: { action: 'keep' },
        transport: 'stdio',
        command: 'node',
        args: ['server.js']
      })
    ).resolves.toMatchObject({
      mcpServers: expect.arrayContaining([
        expect.objectContaining({
          assignments: ['opencode', 'continue']
        })
      ])
    })
    await expect(
      service.getResolvedMcpServers('opencode')
    ).resolves.toHaveLength(1)
    await expect(
      service.getResolvedMcpServers('continue')
    ).resolves.toHaveLength(1)
  })

  it('leaves tools that operate this desktop out of remote projects', async () => {
    const { service } = await createService()
    const base = {
      description: '',
      enabled: true,
      allowDynamicTools: false,
      assignments: ['model'] as ['model'],
      secret: { action: 'keep' as const }
    }
    await service.saveMcpServer(undefined, { ...base, name: 'Files', transport: 'stdio', command: 'node', args: ['server.js'] })
    await service.saveMcpServer(undefined, { ...base, name: 'Cloud', transport: 'http', url: 'https://mcp.example.com/mcp' })
    await service.saveMcpServer(undefined, { ...base, name: 'Loopback', transport: 'sse', url: 'http://127.0.0.1:9000/sse' })
    const names = async (remoteProject?: boolean): Promise<string[]> =>
      (await service.getResolvedMcpServers('model', { remoteProject })).map((server) => server.name)
    expect(await names()).toEqual(['Files', 'Cloud', 'Loopback'])
    expect(await names(false)).toEqual(['Files', 'Cloud', 'Loopback'])
    expect(await names(true)).toEqual(['Cloud'])

    await service.setBuiltinMcpServerEnabled('obsidian', true)
    const local = await service.getEnabledBuiltinMcpServerIds('model')
    const remote = await service.getEnabledBuiltinMcpServerIds('model', { remoteProject: true })
    expect(local).toContain('obsidian')
    expect(remote).toEqual(
      local.filter((id) => !['obsidian', 'builtin-browser', 'computer-use'].includes(id))
    )
    expect(remote).toEqual(expect.arrayContaining(['story-graph', 'knowledge-base', 'magic-notes', 'goodbuddy-config']))
  })

  it('preserves stored OpenCode MCP assignments', async () => {
    const { filePath, builtinRoot, importedRoot } = await createService()
    await writeFile(
      filePath,
      JSON.stringify({
        version: 1,
        skills: {},
        mcpServers: [
          {
            id: 'd2ef774b-146c-4467-a909-6feb112a9c2c',
            name: 'Legacy MCP',
            description: '',
            enabled: true,
            assignments: ['opencode'],
            transport: 'stdio',
            command: 'node',
            args: ['server.js']
          }
        ]
      }),
      'utf8'
    )
    const service = new CapabilityService(
      filePath,
      builtinRoot,
      importedRoot,
      cipher
    )

    await expect(service.getSnapshot()).resolves.toMatchObject({
      mcpServers: [
        expect.objectContaining({ assignments: ['opencode'] })
      ]
    })
    expect(await readFile(filePath, 'utf8')).toContain(
      '"assignments": [\n        "opencode"'
    )
    await expect(service.getResolvedMcpServers('opencode')).resolves.toHaveLength(1)
    await expect(service.getResolvedMcpServers('model')).resolves.toEqual([])
  })

  it('migrates v1 to v5 without losing skills, MCP configuration, or encrypted secrets', async () => {
    const { filePath, builtinRoot, importedRoot } = await createService()
    const credential = Buffer.from(
      'encrypted:{"version":1,"serverId":"d2ef774b-146c-4467-a909-6feb112a9c2c","secret":"preserved-secret"}'
    ).toString('base64')
    await writeFile(
      filePath,
      JSON.stringify({
        version: 1,
        skills: {
          'document-writing': {
            enabled: false,
            assignments: ['model']
          }
        },
        mcpServers: [
          {
            id: 'd2ef774b-146c-4467-a909-6feb112a9c2c',
            name: 'Preserved MCP',
            description: 'migration',
            enabled: true,
            assignments: ['model'],
            credential: {
              formatVersion: 1,
              scheme: 'electron-safe-storage',
              ciphertextBase64: credential
            },
            transport: 'http',
            url: 'https://mcp.example.com/mcp'
          }
        ]
      }),
      'utf8'
    )
    const service = new CapabilityService(
      filePath,
      builtinRoot,
      importedRoot,
      cipher,
      {
        platform: 'win32',
        architecture: 'x64',
        electronTarget: true,
        browserProfiles: new BrowserProfileService(
          new MemoryBrowserProfileStore()
        )
      }
    )

    await expect(service.getSnapshot()).resolves.toMatchObject({
      skills: [
        expect.objectContaining({
          id: 'document-writing',
          enabled: false,
          assignments: ['model']
        })
      ],
      mcpServers: [
        expect.objectContaining({
          name: 'Preserved MCP',
          allowDynamicTools: false,
          secretConfigured: true
        })
      ],
      computerCapabilities: [
        expect.objectContaining({
          id: 'host-browser-control',
          enabled: true
        })
      ],
      webSearch: {
        provider: 'exa',
        enabled: true
      }
    })
    const persisted = await readFile(filePath, 'utf8')
    expect(persisted).toContain('"version": 8')
    expect(persisted).toContain(credential)
    expect(persisted).not.toContain('preserved-secret')
  })

  it('migrates v2 capabilities with web search enabled by default', async () => {
    const { filePath, builtinRoot, importedRoot } = await createService()
    await writeFile(
      filePath,
      JSON.stringify({
        version: 2,
        skills: {},
        mcpServers: [],
        computerCapabilities: {
          'host-browser-control': {
            enabled: false,
            browserProfileId: null
          },
          'linux-desktop-control': {
            enabled: false,
            browserProfileId: null
          }
        }
      }),
      'utf8'
    )
    const service = new CapabilityService(
      filePath,
      builtinRoot,
      importedRoot,
      cipher
    )

    await expect(service.getSnapshot()).resolves.toMatchObject({
      webSearch: { enabled: true }
    })
    expect(await readFile(filePath, 'utf8')).toContain('"version": 8')
  })

  it('migrates v3 MCP servers with dynamic tools disabled', async () => {
    const { filePath, builtinRoot, importedRoot } = await createService()
    await writeFile(
      filePath,
      JSON.stringify({
        version: 3,
        skills: {},
        mcpServers: [
          {
            id: 'd2ef774b-146c-4467-a909-6feb112a9c2c',
            name: 'Legacy dynamic MCP',
            description: '',
            enabled: true,
            assignments: ['model'],
            transport: 'http',
            url: 'https://mcp.example.com/mcp'
          }
        ],
        webSearch: { enabled: true },
        computerCapabilities: {
          'host-browser-control': {
            enabled: false,
            browserProfileId: null
          },
          'linux-desktop-control': {
            enabled: false,
            browserProfileId: null
          }
        }
      }),
      'utf8'
    )
    const service = new CapabilityService(
      filePath,
      builtinRoot,
      importedRoot,
      cipher
    )

    await expect(service.getSnapshot()).resolves.toMatchObject({
      mcpServers: [
        expect.objectContaining({
          allowDynamicTools: false
        })
      ]
    })
    const persisted = await readFile(filePath, 'utf8')
    expect(persisted).toContain('"version": 8')
    expect(persisted).toContain('"allowDynamicTools": false')
  })

  it('migrates v4 capabilities with built-in MCP enabled for supported runtimes', async () => {
    const { filePath, builtinRoot, importedRoot } = await createService()
    await writeFile(
      filePath,
      JSON.stringify({
        version: 4,
        skills: {},
        mcpServers: [],
        webSearch: { enabled: true },
        computerCapabilities: {
          'host-browser-control': {
            enabled: false,
            browserProfileId: null
          },
          'linux-desktop-control': {
            enabled: false,
            browserProfileId: null
          }
        }
      }),
      'utf8'
    )
    const service = new CapabilityService(
      filePath,
      builtinRoot,
      importedRoot,
      cipher
    )

    await expect(service.getSnapshot()).resolves.toMatchObject({
      builtinMcpServers: expect.arrayContaining([
        expect.objectContaining({
          id: 'knowledge-base',
          enabled: true,
          assignments: ['model', 'opencode', 'continue', 'pi']
        })
      ])
    })
    expect(await readFile(filePath, 'utf8')).toContain('"version": 8')
  })

  it.each([true, false])('preserves the legacy browser switch (%s) during migration', async (enabled) => {
    const { filePath, builtinRoot, importedRoot } = await createService()
    await writeFile(
      filePath,
      JSON.stringify({
        version: 5,
        skills: {},
        builtinMcpServers: {
          'knowledge-base': {
            enabled: true,
            assignments: ['model', 'opencode', 'continue', 'pi']
          },
          'magic-notes': {
            enabled: true,
            assignments: ['model', 'opencode', 'continue', 'pi']
          },
          'goodbuddy-config': {
            enabled: true,
            assignments: ['model', 'opencode', 'continue', 'pi']
          }
        },
        mcpServers: [],
        webSearch: { enabled: true },
        computerCapabilities: {
          'host-browser-control': {
            enabled,
            browserProfileId: null
          },
          'linux-desktop-control': {
            enabled: false,
            browserProfileId: null
          }
        }
      }),
      'utf8'
    )
    const service = new CapabilityService(
      filePath,
      builtinRoot,
      importedRoot,
      cipher
    )

    await expect(service.getSnapshot()).resolves.toMatchObject({
      builtinMcpServers: expect.arrayContaining([
        {
          id: 'builtin-browser',
          enabled,
          // v5 → v6 restores the browser assignments; v6 → v7 then adds Pi.
          assignments: ['model', 'opencode', 'continue', 'pi']
        }
      ])
    })
    expect(await readFile(filePath, 'utf8')).toContain('"version": 8')
  })

  it('adds Pi once to settings saved before Pi existed and keeps a later removal', async () => {
    const { filePath, builtinRoot, importedRoot } = await createService()
    const withoutPi = ['model', 'opencode', 'continue']
    const builtin = (enabled = true) => ({ enabled, assignments: withoutPi })
    await writeFile(
      filePath,
      JSON.stringify({
        version: 6,
        obsidian: { vaultPath: '' },
        skills: {
          'everywhere': { enabled: true, assignments: ['model', 'opencode', 'continue', 'deepseek-harness'] },
          'opencode-only': { enabled: true, assignments: ['opencode'] },
          'direct-only': { enabled: true, assignments: ['model'] }
        },
        builtinMcpServers: {
          'knowledge-base': builtin(),
          'magic-notes': builtin(),
          'goodbuddy-config': builtin(),
          'story-graph': { enabled: true, assignments: ['model', 'opencode', 'continue', 'deepseek-harness'] },
          obsidian: builtin(false),
          'builtin-browser': builtin()
        },
        mcpServers: [],
        webSearch: { enabled: true },
        computerCapabilities: {
          'host-browser-control': { enabled: true, browserProfileId: null },
          'linux-desktop-control': { enabled: false, browserProfileId: null }
        }
      }),
      'utf8'
    )
    const service = new CapabilityService(filePath, builtinRoot, importedRoot, cipher)
    const snapshot = await service.getSnapshot()
    // Every built-in MCP server now includes Pi, enabled or not.
    for (const server of snapshot.builtinMcpServers ?? []) {
      expect(server.assignments, server.id).toContain('pi')
    }
    const stored = JSON.parse(await readFile(filePath, 'utf8')) as {
      version: number
      skills: Record<string, { assignments: string[] }>
    }
    expect(stored.version).toBe(8)
    // Skills gain Pi only when they served all Agent Runtimes; narrowed choices stay narrowed.
    expect(stored.skills.everywhere?.assignments).toContain('pi')
    expect(stored.skills['opencode-only']?.assignments).toEqual(['opencode'])
    expect(stored.skills['direct-only']?.assignments).toEqual(['model'])

    // The step runs once: removing Pi afterwards survives a reload.
    await service.setBuiltinMcpServerAssignments('knowledge-base', withoutPi as never)
    const reloaded = new CapabilityService(filePath, builtinRoot, importedRoot, cipher)
    const knowledge = (await reloaded.getSnapshot()).builtinMcpServers?.find((server) => server.id === 'knowledge-base')
    expect(knowledge?.assignments).toEqual(withoutPi)
  })

  it('preserves capabilities created by a newer unsupported version', async () => {
    const { directory, filePath, builtinRoot, importedRoot } =
      await createService()
    const futureCapabilities = JSON.stringify({
      version: 99,
      skills: {
        'document-writing': {
          enabled: false,
          assignments: ['model']
        }
      },
      mcpServers: [{ futureTransport: 'keep-me' }],
      webSearch: { enabled: false },
      futureField: 'keep-me'
    })
    await writeFile(filePath, futureCapabilities, 'utf8')
    const service = new CapabilityService(
      filePath,
      builtinRoot,
      importedRoot,
      cipher
    )

    await expect(service.getSnapshot()).rejects.toThrow(
      '不支持能力设置版本 99'
    )
    expect(await readFile(filePath, 'utf8')).toBe(futureCapabilities)
    expect(
      (await readdir(directory)).some((name) =>
        name.startsWith('capabilities.json.corrupt-')
      )
    ).toBe(false)
  })

  it('continues isolating truly corrupt capability settings', async () => {
    const { directory, filePath, service } = await createService()
    await writeFile(filePath, '{not-json', 'utf8')

    await expect(service.getSnapshot()).resolves.toMatchObject({
      webSearch: { enabled: false },
      mcpServers: [],
      warnings: [{ code: 'capability-settings-recovered' }]
    })
    const entries = await readdir(directory)
    expect(
      entries.some((name) =>
        name.startsWith('capabilities.json.corrupt-')
      )
    ).toBe(true)
  })

  it('clears the recovery warning after a reviewed capability change', async () => {
    const { filePath, service } = await createService()
    await writeFile(filePath, '{not-json', 'utf8')

    await expect(service.getSnapshot()).resolves.toMatchObject({
      warnings: [{ code: 'capability-settings-recovered' }]
    })
    await expect(
      service.setWebSearchEnabled(true)
    ).resolves.not.toHaveProperty('warnings')
  })

  it('preserves corrupt capability settings when isolation fails', async () => {
    const { directory, filePath } = await createService()
    const corruptContents = '{not-json'
    await writeFile(filePath, corruptContents, 'utf8')
    const service = new CapabilityService(
      filePath,
      join(directory, 'builtin'),
      join(directory, 'imported'),
      cipher,
      {
        browserProfiles: new BrowserProfileService(
          new MemoryBrowserProfileStore()
        ),
        settingsFileOperations: {
          rename: vi.fn(async () => {
            throw Object.assign(new Error('rename denied'), {
              code: 'EACCES'
            })
          })
        }
      }
    )

    await expect(service.getSnapshot()).rejects.toThrow(
      '能力设置已损坏且无法隔离'
    )
    expect(await readFile(filePath, 'utf8')).toBe(corruptContents)
  })

  it('gates enablement on the supported platform and architecture', async () => {
    const unsupported = await createService({
      platform: 'freebsd',
      architecture: 'x64',
      electronTarget: true,
      browserProfiles: new BrowserProfileService(
        new MemoryBrowserProfileStore()
      )
    })
    await expect(
      unsupported.service.setBuiltinMcpServerEnabled('builtin-browser', true
      )
    ).rejects.toThrow('不支持')
    const { service } = await createService({
      platform: 'darwin',
      architecture: 'arm64',
      electronTarget: true,
      browserProfiles: new BrowserProfileService(
        new MemoryBrowserProfileStore()
      )
    })

    const snapshot = await service.setBuiltinMcpServerEnabled('builtin-browser', true
    )
    expect(snapshot.computerCapabilities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'host-browser-control',
          enabled: true
        })
      ])
    )
  })

  it('maintains browser profile references and rejects unknown profiles', async () => {
    const { service } = await createService()
    await expect(
      service.setComputerCapabilityBrowserProfile(
        'host-browser-control',
        'b7f29e4c-1c4a-4aa0-ac58-5165451dde07'
      )
    ).rejects.toThrow('不存在')

    const created = await service.createBrowserProfile('隔离工作配置')
    const profileId = created.browserProfiles?.profiles[0]?.id
    if (!profileId) {
      throw new Error('Expected browser profile')
    }
    await service.setComputerCapabilityBrowserProfile(
      'host-browser-control',
      profileId
    )
    await expect(service.removeBrowserProfile(profileId)).rejects.toThrow(
      'Referenced'
    )
    await service.setComputerCapabilityBrowserProfile(
      'host-browser-control',
      null
    )
    await expect(service.removeBrowserProfile(profileId)).resolves.toMatchObject(
      {
        browserProfiles: { profiles: [], defaultProfileId: null }
      }
    )
  })

  it('compensates browser profile references when add or capability persistence fails', async () => {
    const addProfiles = new FailingBrowserProfileService(
      new MemoryBrowserProfileStore()
    )
    const addCase = await createService({
      platform: 'win32',
      architecture: 'x64',
      electronTarget: true,
      browserProfiles: addProfiles
    })
    const addCreated = await addCase.service.createBrowserProfile(
      '添加失败配置'
    )
    const addProfileId = addCreated.browserProfiles?.profiles[0]?.id
    if (!addProfileId) {
      throw new Error('Expected add-failure browser profile')
    }
    addProfiles.failNextAddAfterSave = true

    await expect(
      addCase.service.setComputerCapabilityBrowserProfile(
        'host-browser-control',
        addProfileId
      )
    ).rejects.toThrow('Injected add reference failure')
    await expect(
      addCase.service.removeBrowserProfile(addProfileId)
    ).resolves.toMatchObject({
      browserProfiles: { profiles: [], defaultProfileId: null }
    })

    const persistProfiles = new BrowserProfileService(
      new MemoryBrowserProfileStore()
    )
    const persistCase = await createService({
      platform: 'win32',
      architecture: 'x64',
      electronTarget: true,
      browserProfiles: persistProfiles
    })
    const persistCreated =
      await persistCase.service.createBrowserProfile('保存失败配置')
    const persistProfileId =
      persistCreated.browserProfiles?.profiles[0]?.id
    if (!persistProfileId) {
      throw new Error('Expected persistence-failure browser profile')
    }
    await mkdir(persistCase.filePath)

    await expect(
      persistCase.service.setComputerCapabilityBrowserProfile(
        'host-browser-control',
        persistProfileId
      )
    ).rejects.toThrow()
    await expect(
      persistCase.service.removeBrowserProfile(persistProfileId)
    ).resolves.toMatchObject({
      browserProfiles: { profiles: [], defaultProfileId: null }
    })
  })

  it('rolls back capability and profile stores when old-reference removal fails', async () => {
    const browserProfiles = new FailingBrowserProfileService(
      new MemoryBrowserProfileStore()
    )
    const { service } = await createService({
      platform: 'win32',
      architecture: 'x64',
      electronTarget: true,
      browserProfiles
    })
    const first = await service.createBrowserProfile('原配置')
    const firstId = first.browserProfiles?.profiles[0]?.id
    const second = await service.createBrowserProfile('新配置')
    const secondId = second.browserProfiles?.profiles[1]?.id
    if (!firstId || !secondId) {
      throw new Error('Expected two browser profiles')
    }
    await service.setComputerCapabilityBrowserProfile(
      'host-browser-control',
      firstId
    )
    browserProfiles.failNextRemoveAfterSave = true

    await expect(
      service.setComputerCapabilityBrowserProfile(
        'host-browser-control',
        secondId
      )
    ).rejects.toThrow('Injected remove reference failure')
    await expect(service.getSnapshot()).resolves.toMatchObject({
      computerCapabilities: expect.arrayContaining([
        expect.objectContaining({
          id: 'host-browser-control',
          browserProfileId: firstId
        })
      ])
    })
    await expect(service.removeBrowserProfile(secondId)).resolves.toBeDefined()
    await expect(service.removeBrowserProfile(firstId)).rejects.toThrow(
      'Referenced'
    )
  })

  it('redacts injected diagnostics and never claims browser availability outside Electron', async () => {
    process.env.GOODBUDDY_CAPABILITY_SERVICE_SECRET =
      'service-diagnostic-secret-value'
    const diagnostics = new CapabilityDiagnostics([
      {
        id: 'browser-executable',
        run: async () => ({
          status: 'available',
          summary:
            'token=visible-token service-diagnostic-secret-value C:\\Users\\Alice\\browser'
        })
      },
      {
        id: 'managed-profile-root',
        run: async () => ({
          status: 'available',
          summary: 'managed storage ready'
        })
      }
    ])
    const { service } = await createService({
      platform: 'win32',
      architecture: 'x64',
      electronTarget: true,
      browserProfiles: new BrowserProfileService(
        new MemoryBrowserProfileStore()
      ),
      diagnostics
    })
    await service.setBuiltinMcpServerEnabled('builtin-browser', true)
    const report = await service.diagnoseComputerCapability(
      'host-browser-control'
    )
    expect(report.status).toBe('available')
    expect(JSON.stringify(report)).not.toContain('visible-token')
    expect(JSON.stringify(report)).not.toContain(
      'service-diagnostic-secret-value'
    )

    const outsideElectron = await createService({
      platform: 'win32',
      architecture: 'x64',
      electronTarget: false,
      browserProfiles: new BrowserProfileService(
        new MemoryBrowserProfileStore()
      ),
      diagnostics
    })
    await outsideElectron.service.setBuiltinMcpServerEnabled('builtin-browser', false)
    await expect(
      outsideElectron.service.setBuiltinMcpServerEnabled('builtin-browser', true
      )
    ).rejects.toThrow('诊断不可用')
    await expect(
      outsideElectron.service.getComputerCapabilityStatus(
        'host-browser-control'
      )
    ).resolves.toEqual({ enabled: false, supported: true })
    delete process.env.GOODBUDDY_CAPABILITY_SERVICE_SECRET
  })

  it('upgrades version 7 settings to version 8 without the Linux desktop preview', async () => {
    const { service, filePath, builtinRoot, importedRoot } = await createService()
    await service.setBuiltinMcpServerEnabled('knowledge-base', false)
    const stored = JSON.parse(await readFile(filePath, 'utf8'))
    expect(stored.version).toBe(8)
    stored.version = 7
    delete stored.builtinMcpServers['computer-use']
    stored.computerCapabilities['linux-desktop-control'] = { enabled: false, browserProfileId: null }
    await writeFile(filePath, JSON.stringify(stored))

    const reloaded = new CapabilityService(filePath, builtinRoot, importedRoot, cipher)
    const snapshot = await reloaded.getSnapshot()
    expect(snapshot.warnings).toBeUndefined()
    expect(snapshot.computerCapabilities?.map(({ id }) => id)).toEqual(['host-browser-control'])
    expect(snapshot.builtinMcpServers).toContainEqual(
      expect.objectContaining({ id: 'knowledge-base', enabled: false })
    )
    expect(snapshot.builtinMcpServers).toContainEqual(
      expect.objectContaining({ id: 'computer-use', enabled: false })
    )
    const upgraded = JSON.parse(await readFile(filePath, 'utf8'))
    expect(upgraded.version).toBe(8)
    expect(upgraded.computerCapabilities).toEqual({
      'host-browser-control': { enabled: true, browserProfileId: null }
    })
  })

  it('refuses settings written by a newer GoodBuddy instead of resetting them', async () => {
    const { service, filePath, builtinRoot, importedRoot } = await createService()
    await service.setBuiltinMcpServerEnabled('knowledge-base', false)
    const stored = JSON.parse(await readFile(filePath, 'utf8'))
    stored.version = 9
    const contents = JSON.stringify(stored)
    await writeFile(filePath, contents)
    await expect(new CapabilityService(filePath, builtinRoot, importedRoot, cipher).getSnapshot())
      .rejects.toThrow('不支持能力设置版本 9')
    expect(await readFile(filePath, 'utf8')).toBe(contents)
  })
})
