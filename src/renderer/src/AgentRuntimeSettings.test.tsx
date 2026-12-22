import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DesktopApi, RuntimeSettings } from '../../shared/contracts'
import type { MarketplaceRuntimeInventory } from '../../shared/marketplace-runtime-contracts'
import { AgentRuntimeSettings } from './AgentRuntimeSettings'
import { ApplicationCenter } from './ApplicationCenter'
import { changeUiLocale } from './i18n'

const defaultProfile = '00000000-0000-4000-8000-000000000001'
const responsesProfile = '00000000-0000-4000-8000-000000000002'
const imageProfile = '00000000-0000-4000-8000-000000000003'

const profile = (
  id: string,
  name: string,
  protocol: RuntimeSettings['modelProfiles'][number]['protocol']
): RuntimeSettings['modelProfiles'][number] => ({
  id,
  name,
  baseUrl: 'https://example.test/v1',
  modelName: `${name}-model`,
  protocol,
  authentication: 'none',
  imageGenerationQuality: 'auto',
  apiKeyConfigured: false,
  credentialSource: 'none'
})

let settings: RuntimeSettings
const getRuntime = vi.fn(async () => settings)
const updateAgentRuntimes = vi.fn<DesktopApi['settings']['updateAgentRuntimes']>(async (input) => {
  settings = {
    ...settings,
    ...Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)),
    configured: undefined
  } as RuntimeSettings
  return settings
})
const testRuntime = vi.fn<DesktopApi['settings']['testRuntime']>(async (selection) => ({
  id: selection.provider === 'model' ? 'model' : selection.provider,
  label: 'Runtime',
  available: true,
  supportsToolExecution: true,
  detail: 'Ready'
}))
const selectRuntimeFile = vi.fn<DesktopApi['settings']['selectRuntimeFile']>(async () => 'C:\\Tools\\opencode.exe')
const piInventory: MarketplaceRuntimeInventory = {
  runtimes: [{
    runtimeId: 'pi',
    state: 'installed',
    version: '1.7.0',
    installedVersion: '1.7.0',
    source: 'bundled',
    bundledVersion: '1.7.0',
    selectable: true,
    installedBytes: 17_960_000,
    inUse: false
  }, {
    runtimeId: 'dsh',
    state: 'installed',
    version: '0.3.0-rc.2',
    installedVersion: '0.3.0-rc.2',
    source: 'bundled',
    bundledVersion: '0.3.0-rc.2',
    selectable: true,
    installedBytes: 517_000_000,
    inUse: false
  }]
} as MarketplaceRuntimeInventory

beforeEach(async () => {
  vi.clearAllMocks()
  await changeUiLocale('zh-CN')
  settings = {
    provider: 'model',
    modelBaseUrl: 'https://example.test/v1',
    modelName: 'default-model',
    modelProtocol: 'anthropic-messages',
    modelAuthentication: 'none',
    imageGenerationQuality: 'auto',
    opencodeBaseUrl: '',
    opencodeEmbedded: true,
    opencodeBinaryPath: '',
    opencodeConfigPath: '',
    continueBinaryPath: '',
    continueConfigPath: '',
    continueMode: 'chat',
    subagentSmartRoutingEnabled: false,
    knowledgeEmbeddingEnabled: false,
    knowledgeEmbeddingBaseUrl: 'http://127.0.0.1:11434/v1/embeddings',
    knowledgeEmbeddingModel: 'nomic-embed-text',
    knowledgeEmbeddingApiKeyConfigured: false,
    knowledgeEmbeddingCredentialSource: 'none',
    workspacePath: 'C:\\Workspace',
    apiKeyConfigured: false,
    credentialSource: 'none',
    modelProfiles: [
      profile(defaultProfile, 'Claude', 'anthropic-messages'),
      profile(responsesProfile, 'GPT', 'openai-responses'),
      profile(imageProfile, 'Images', 'openai-images-generations')
    ],
    defaultModelProfileId: defaultProfile,
    opencodeModelSource: { kind: 'default' },
    continueModelSource: { kind: 'default' },
    deepseekHarnessModelSource: { kind: 'platform' },
    deepseekHarnessPlatformModel: { source: 'unavailable' },
    piModelSource: { kind: 'default' },
    secureStorageAvailable: true
  }
  Object.defineProperty(window, 'goodbuddy', {
    configurable: true,
    value: {
      settings: {
        getRuntime,
        updateAgentRuntimes,
        testRuntime,
        selectRuntimeFile,
        openRuntimeConfig: vi.fn(async () => {}),
        detectAgentRuntimes: vi.fn(async () => ({
          opencode: { available: true, path: 'bundled://opencode', version: '1.19.3', source: 'bundled', detail: '' },
          continue: { available: true, path: 'bundled://continue', version: '1.5.47', source: 'bundled', detail: '' },
          deepseekHarness: { available: true, path: 'bundled://dsh', version: '0.2.1', source: 'bundled', detail: '' }
        }))
      },
      runtimeCustomization: {
        getSettings: vi.fn(async () => ({ opencode: {}, continue: { presets: [] } })),
        updateSettings: vi.fn(async (value: unknown) => value),
        getNativeSnapshot: vi.fn(async (input: { provider: string }) => ({
          provider: input.provider,
          available: true,
          inventoryStatus: 'available',
          detail: 'Ready',
          agents: [],
          tools: [],
          toolsSupported: true,
          commands: [],
          lsp: [],
          formatters: [],
          mcpServers: [],
          skills: [],
          rules: [],
          prompts: [],
          resources: [],
          resourcesSupported: false,
          context: { strategy: 'native', manualCompact: true, compressionReport: 'tokens', detail: '' }
        }))
      },
      runtimeExtensions: {
        getSnapshot: vi.fn(async () => ({ marketplaceEnabled: true, catalog: [], installed: [] })),
        apply: vi.fn()
      },
      marketplaceRuntimes: {
        getInventory: vi.fn(async () => piInventory),
        onChanged: vi.fn(() => () => {})
      }
    } as unknown as DesktopApi
  })
})

afterEach(() => cleanup())

describe('AgentRuntimeSettings', () => {
  it('pins Pi to a compatible connection and saves only the Pi field', async () => {
    const onNotify = vi.fn()
    render(<AgentRuntimeSettings provider="pi" onNotify={onNotify} />)
    const select = await screen.findByRole('combobox', { name: 'Pi GoodBuddy 模型连接' })
    // Pi has no own configuration, and image-generation connections are not offered.
    expect(within(select).queryByRole('option', { name: /自有|管理员/u })).not.toBeInTheDocument()
    expect(within(select).getByRole('option', { name: /Images/u })).toBeDisabled()
    expect(screen.getByText(/已安装 · 已安装 1\.7\.0 · 随 GoodBuddy 安装|已安装/u)).toBeInTheDocument()

    fireEvent.change(select, { target: { value: responsesProfile } })
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }))

    await waitFor(() =>
      expect(updateAgentRuntimes).toHaveBeenCalledWith({
        piModelSource: { kind: 'profile', profileId: responsesProfile }
      })
    )
    expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }))
  })

  it('tests the Runtime with its saved connection after saving', async () => {
    render(<AgentRuntimeSettings provider="pi" />)
    fireEvent.change(await screen.findByRole('combobox', { name: 'Pi GoodBuddy 模型连接' }), {
      target: { value: responsesProfile }
    })
    fireEvent.click(screen.getByRole('button', { name: '保存并测试 Pi' }))
    await waitFor(() =>
      expect(testRuntime).toHaveBeenCalledWith({ provider: 'pi', profileId: responsesProfile })
    )
  })

  it('sends only OpenCode fields, including a selected custom binary', async () => {
    render(<AgentRuntimeSettings provider="opencode" />)
    fireEvent.click(await screen.findByText('高级设置'))
    fireEvent.click(
      within(screen.getByLabelText('OpenCode 可执行文件路径').closest('.field')!)
        .getByRole('button', { name: '选择' })
    )
    await screen.findByDisplayValue('C:\\Tools\\opencode.exe')
    expect(screen.getByText(/自定义 OpenCode/u)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }))

    await waitFor(() => expect(updateAgentRuntimes).toHaveBeenCalledTimes(1))
    const input = updateAgentRuntimes.mock.calls[0]![0]
    expect(Object.keys(input).sort()).toEqual([
      'opencodeBaseUrl',
      'opencodeBinaryPath',
      'opencodeConfigPath',
      'opencodeEmbedded',
      'opencodeModelSource'
    ])
    expect(input.opencodeBinaryPath).toBe('C:\\Tools\\opencode.exe')
  })

  it('keeps save disabled until something changes', async () => {
    render(<AgentRuntimeSettings provider="continue" />)
    expect(await screen.findByRole('button', { name: '保存设置' })).toBeDisabled()
  })

  it.each([
    ['opencode', 'OpenCode', true],
    ['continue', 'Continue', true],
    ['pi', 'Pi', false]
  ] as const)(
    'shows the %s model connection the same way, outside advanced settings',
    async (provider, name, ownSource) => {
      const onOpenModelSettings = vi.fn()
      render(<AgentRuntimeSettings provider={provider} onOpenModelSettings={onOpenModelSettings} />)
      const select = await screen.findByRole('combobox', { name: `${name} GoodBuddy 模型连接` })
      expect(select.closest('details')).toBeNull()
      expect(within(select).getByRole('option', { name: '跟随全局默认模型' })).toBeInTheDocument()
      expect(screen.getByText(/选择默认项会跟随全局默认模型/u)).toBeInTheDocument()
      expect(screen.queryByRole('group', { name: '模型配置来源' }) !== null).toBe(ownSource)
      fireEvent.click(screen.getByRole('button', { name: '管理模型连接' }))
      expect(onOpenModelSettings).toHaveBeenCalledTimes(1)
    }
  )

  it('offers the DeepSeek Harness administrator source as a source choice, not a connection option', async () => {
    settings = {
      ...settings,
      modelProfiles: [{ ...profile(responsesProfile, 'GPT', 'openai-responses'), authentication: 'api-key', apiKeyConfigured: true }],
      defaultModelProfileId: responsesProfile
    }
    render(<AgentRuntimeSettings provider="deepseek-harness" onOpenModelSettings={vi.fn()} />)
    const sources = await screen.findByRole('group', { name: '模型配置来源' })
    expect(within(sources).getByRole('radio', { name: /管理员环境优先/u })).toBeChecked()
    expect(screen.queryByRole('combobox', { name: 'DeepSeek Harness GoodBuddy 模型连接' })).not.toBeInTheDocument()

    fireEvent.click(within(sources).getByRole('radio', { name: /使用 GoodBuddy 模型连接/u }))
    const select = screen.getByRole('combobox', { name: 'DeepSeek Harness GoodBuddy 模型连接' })
    expect(within(select).queryByRole('option', { name: /管理员/u })).not.toBeInTheDocument()
    fireEvent.change(select, { target: { value: responsesProfile } })
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }))
    await waitFor(() =>
      expect(updateAgentRuntimes).toHaveBeenCalledWith({
        deepseekHarnessModelSource: { kind: 'profile', profileId: responsesProfile }
      })
    )
  })

  it('shows the direct model without Runtime save actions and links to model connections', async () => {
    const onOpenModelSettings = vi.fn()
    render(<AgentRuntimeSettings provider="model" onOpenModelSettings={onOpenModelSettings} />)
    fireEvent.click(await screen.findByRole('button', { name: '管理模型连接' }))
    expect(onOpenModelSettings).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: '保存设置' })).not.toBeInTheDocument()
  })
})

describe('Application Center Runtime tab', () => {
  const center = (props: Partial<Parameters<typeof ApplicationCenter>[0]> = {}): React.JSX.Element => (
    <ApplicationCenter
      capabilities={{ magicNotesEnabled: false, onOpenImageModelSettings: vi.fn() }}
      onClose={vi.fn()}
      onOpen={vi.fn()}
      onRetry={vi.fn()}
      onUpdate={vi.fn(async () => true)}
      pending={false}
      {...props}
    />
  )

  it('lists every Runtime, changes the default, and opens Runtime settings', async () => {
    render(center())
    fireEvent.click(within(screen.getByRole('tablist', { name: '应用中心分类' })).getByRole('tab', { name: 'Runtime' }))

    const defaultSelect = await screen.findByRole('combobox', { name: '默认 Runtime' })
    fireEvent.change(defaultSelect, { target: { value: 'pi' } })
    await waitFor(() => expect(updateAgentRuntimes).toHaveBeenCalledWith({ provider: 'pi' }))

    for (const name of ['直连模型', 'OpenCode', 'Continue', 'DeepSeek Harness']) {
      expect(screen.getByRole('button', { name: `${name} 应用设置` })).toBeInTheDocument()
    }
    // Versions of the programs in use; the direct model has no program and no version.
    expect(await screen.findByText('版本 1.19.3 · 随 GoodBuddy 安装')).toBeInTheDocument()
    expect(screen.getByText('版本 1.5.47 · 随 GoodBuddy 安装')).toBeInTheDocument()
    // DeepSeek Harness is listed once, with its package card, not also as a built-in Runtime.
    expect(screen.getAllByRole('button', { name: 'DeepSeek Harness 应用设置' })).toHaveLength(1)
    expect(await screen.findByText(/已安装 0\.3\.0-rc\.2 .* 随 GoodBuddy 安装/u)).toBeInTheDocument()
    const directCard = screen.getByRole('button', { name: '直连模型 应用设置' }).closest('article')!
    expect(within(directCard).queryByText(/版本/u)).not.toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Pi 应用设置' }))

    expect(await screen.findByRole('heading', { level: 2, name: 'Pi' })).toBeInTheDocument()
    const tabs = screen.getByRole('tablist', { name: '应用' })
    expect(within(tabs).getByRole('tab', { name: 'Pi' })).toHaveAttribute('aria-selected', 'true')
    expect(within(tabs).getByRole('tab', { name: 'OpenCode' })).toBeInTheDocument()
  })

  it('opens straight into the settings view from the Apps menu shortcut', async () => {
    render(center({ initialSettings: true }))
    const tabs = await screen.findByRole('tablist', { name: '应用' })
    expect(within(tabs).getAllByRole('tab')[0]).toHaveAttribute('aria-selected', 'true')
    // Runtimes are listed in the same settings view.
    expect(within(tabs).getByRole('tab', { name: 'Pi' })).toBeInTheDocument()
    expect(within(tabs).getByRole('tab', { name: '直连模型' })).toBeInTheDocument()
  })

  it('opens a Runtime directly when requested', async () => {
    render(center({ initialRuntime: 'opencode' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'OpenCode' })).toBeInTheDocument()
  })

  it('shows a custom program and a Runtime that is not ready', async () => {
    vi.mocked(window.goodbuddy.settings.detectAgentRuntimes).mockResolvedValueOnce({
      opencode: { available: true, path: 'C:\\Tools\\opencode.exe', version: '1.20.0', source: 'configured', detail: '' },
      continue: { available: false, detail: '未检测到 Continue' },
      deepseekHarness: { available: true, path: 'bundled://dsh', source: 'bundled', detail: '' }
    })
    render(center())
    fireEvent.click(within(screen.getByRole('tablist', { name: '应用中心分类' })).getByRole('tab', { name: 'Runtime' }))
    expect(await screen.findByText('版本 1.20.0 · 自定义程序')).toBeInTheDocument()
    expect(screen.getByText('尚未就绪')).toBeInTheDocument()
  })

  it('groups Runtimes as built-in, installed and available to install', async () => {
    render(center())
    fireEvent.click(within(screen.getByRole('tablist', { name: '应用中心分类' })).getByRole('tab', { name: 'Runtime' }))
    const builtin = await screen.findByRole('region', { name: '内置 Runtime' })
    expect(within(builtin).getByRole('button', { name: 'OpenCode 应用设置' })).toBeInTheDocument()
    // The bundled Pi has an installed copy, so it is listed as installed.
    const installed = await screen.findByRole('region', { name: '已安装 Runtime' })
    expect(within(installed).getByRole('button', { name: 'Pi 应用设置' })).toBeInTheDocument()
    expect(within(installed).getByRole('button', { name: 'DeepSeek Harness 应用设置' })).toBeInTheDocument()
    expect(within(builtin).queryByRole('button', { name: 'DeepSeek Harness 应用设置' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '可安装 Runtime' })).not.toBeInTheDocument()
  })

  it('lists an uninstalled Runtime as available to install from the shipped archive', async () => {
    vi.mocked(window.goodbuddy.marketplaceRuntimes!.getInventory).mockResolvedValueOnce({
      runtimes: [{ ...piInventory.runtimes[0]!, state: 'not-installed', installedVersion: null, source: null,
        installedBytes: null, selectable: false }]
    } as MarketplaceRuntimeInventory)
    render(center())
    fireEvent.click(within(screen.getByRole('tablist', { name: '应用中心分类' })).getByRole('tab', { name: 'Runtime' }))
    const available = await screen.findByRole('region', { name: '可安装 Runtime' })
    expect(within(available).getByRole('button', { name: '安装 Pi' })).toBeInTheDocument()
    expect(within(available).getByRole('button', { name: '导入离线包 Pi' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '已安装 Runtime' })).not.toBeInTheDocument()
  })

  it('keeps DeepSeek Harness settings reachable when its install status cannot be read', async () => {
    vi.mocked(window.goodbuddy.marketplaceRuntimes!.getInventory).mockRejectedValueOnce(new Error('offline'))
    render(center())
    fireEvent.click(within(screen.getByRole('tablist', { name: '应用中心分类' })).getByRole('tab', { name: 'Runtime' }))
    expect((await screen.findAllByText(/无法读取安装状态/u))).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'DeepSeek Harness 应用设置' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'DeepSeek Harness' })).toBeInTheDocument()
  })

  it('keeps Pi settings reachable when its install status cannot be read', async () => {
    vi.mocked(window.goodbuddy.marketplaceRuntimes!.getInventory).mockRejectedValueOnce(new Error('offline'))
    render(center())
    fireEvent.click(within(screen.getByRole('tablist', { name: '应用中心分类' })).getByRole('tab', { name: 'Runtime' }))
    expect((await screen.findAllByText(/无法读取安装状态/u))).toHaveLength(2)
    expect(screen.getByRole('region', { name: '可选 Runtime（安装状态未知）' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Pi 应用设置' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Pi' })).toBeInTheDocument()
  })
})
