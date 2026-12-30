import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { McpSettingsSection } from './McpSettingsSection'
import i18n from './i18n'
import { connectorBuiltinMcpServerIds } from '../../shared/builtin-mcp-servers'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('defaults Obsidian off and tests draft scope without saving or enabling it', async () => {
  const snapshot = { mcpServers: [], skills: [], obsidian: { vaultPath: '' } }
  const getSnapshot = vi.fn().mockResolvedValue(snapshot)
  const updateObsidianSettings = vi.fn(async (input) => ({ ...snapshot, obsidian: input }))
  const testObsidianConnection = vi.fn().mockResolvedValue({
    vaults: [{ id: 'work', name: 'Work', path: '/notes/work' }], toolCount: 24
  })
  const selectObsidianVault = vi.fn().mockResolvedValue('/notes/work')
  const setBuiltinMcpServerEnabled = vi.fn()
  vi.stubGlobal('goodbuddy', { capabilities: {
    getSnapshot, updateObsidianSettings, testObsidianConnection,
    selectObsidianVault, setBuiltinMcpServerEnabled
  } })
  render(<McpSettingsSection connectorServerIds={connectorBuiltinMcpServerIds} onOpenImageModelSettings={vi.fn()} />)
  const testButton = screen.getByRole('button', { name: i18n.t('integrations:mcp.obsidian.test') })
  await waitFor(() => expect(testButton).toBeEnabled())
  expect(screen.getByRole('switch', { name: i18n.t('integrations:mcp.builtin.enableAriaLabel', { name: 'Obsidian' }) })).not.toBeChecked()
  fireEvent.click(testButton)
  await waitFor(() => {
    expect(testObsidianConnection).toHaveBeenCalledWith({ vaultPath: '' })
    expect(screen.getByText('/notes/work')).toBeVisible()
    expect(testButton).toBeEnabled()
  })
  expect(updateObsidianSettings).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: i18n.t('integrations:mcp.obsidian.select') }))
  await waitFor(() => {
    expect(screen.getByRole('textbox', { name: i18n.t('integrations:mcp.obsidian.path') })).toHaveValue('/notes/work')
    expect(testButton).toBeEnabled()
  })
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: i18n.t('integrations:mcp.editor.save') }))
  await waitFor(() => {
    expect(updateObsidianSettings).toHaveBeenCalledWith({ vaultPath: '/notes/work' })
    expect(screen.getByText(i18n.t('integrations:mcp.obsidian.savedScope', { path: '/notes/work' }))).toBeVisible()
    expect(testButton).toBeEnabled()
  })
  fireEvent.change(screen.getByRole('combobox', { name: i18n.t('integrations:mcp.obsidian.scope') }), { target: { value: 'all' } })
  fireEvent.click(screen.getByRole('button', { name: i18n.t('integrations:mcp.editor.save') }))
  await waitFor(() => {
    expect(updateObsidianSettings).toHaveBeenLastCalledWith({ vaultPath: '' })
    expect(testButton).toBeEnabled()
  })
  expect(setBuiltinMcpServerEnabled).not.toHaveBeenCalled()
})

it.each(['loaded', 'saved'] as const)('keeps a %s specified vault selected when its draft path is cleared', async (source) => {
  const snapshot = { mcpServers: [], skills: [], obsidian: { vaultPath: '/notes/original' } }
  const updateObsidianSettings = vi.fn(async (input) => ({ ...snapshot, obsidian: input }))
  const testObsidianConnection = vi.fn().mockResolvedValue({
    vaults: [{ id: 'work', name: 'Work', path: '/notes/discovered' }], toolCount: 24
  })
  vi.stubGlobal('goodbuddy', { capabilities: {
    getSnapshot: vi.fn().mockResolvedValue(snapshot),
    updateObsidianSettings, testObsidianConnection
  } })
  render(<McpSettingsSection connectorServerIds={connectorBuiltinMcpServerIds} onOpenImageModelSettings={vi.fn()} />)
  const input = await screen.findByRole('textbox', { name: i18n.t('integrations:mcp.obsidian.path') })
  const scope = screen.getByRole('combobox', { name: i18n.t('integrations:mcp.obsidian.scope') })
  const saveButton = screen.getByRole('button', { name: i18n.t('integrations:mcp.editor.save') })
  const testButton = screen.getByRole('button', { name: i18n.t('integrations:mcp.obsidian.test') })
  const savedPath = source === 'saved' ? '/notes/saved' : '/notes/original'
  if (source === 'saved') {
    fireEvent.change(input, { target: { value: savedPath } })
    fireEvent.click(saveButton)
    await waitFor(() => {
      expect(updateObsidianSettings).toHaveBeenCalledWith({ vaultPath: savedPath })
      expect(screen.getByText(i18n.t('integrations:mcp.obsidian.savedScope', { path: savedPath }))).toBeVisible()
      expect(saveButton).toBeEnabled()
    })
    updateObsidianSettings.mockClear()
  }
  fireEvent.click(testButton)
  await waitFor(() => {
    expect(screen.getByText('/notes/discovered')).toBeVisible()
    expect(testButton).toBeEnabled()
  })
  testObsidianConnection.mockClear()
  fireEvent.change(input, { target: { value: '' } })
  expect(scope).toHaveValue('folder')
  expect(input).toBeVisible()
  expect(input).toHaveValue('')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  for (const button of [saveButton, testButton]) {
    fireEvent.click(button)
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(i18n.t('integrations:mcp.obsidian.folderRequired'))
      expect(scope).toHaveValue('folder')
      expect(input).toBeVisible()
      expect(input).toHaveValue('')
      expect(screen.getByText(i18n.t('integrations:mcp.obsidian.savedScope', { path: savedPath }))).toBeVisible()
      expect(button).toBeEnabled()
    })
  }
  expect(updateObsidianSettings).not.toHaveBeenCalled()
  expect(testObsidianConnection).not.toHaveBeenCalled()
})

it('clears Obsidian connection results when changing scope', async () => {
  const testObsidianConnection = vi.fn().mockResolvedValue({
    vaults: [{ id: 'work', name: 'Work', path: '/notes/discovered' }], toolCount: 24
  })
  vi.stubGlobal('goodbuddy', { capabilities: {
    getSnapshot: vi.fn().mockResolvedValue({ mcpServers: [], skills: [], obsidian: { vaultPath: '/notes/work' } }),
    testObsidianConnection
  } })
  render(<McpSettingsSection connectorServerIds={connectorBuiltinMcpServerIds} onOpenImageModelSettings={vi.fn()} />)
  const testButton = screen.getByRole('button', { name: i18n.t('integrations:mcp.obsidian.test') })
  await waitFor(() => expect(testButton).toBeEnabled())
  fireEvent.click(testButton)
  await waitFor(() => {
    expect(screen.getByText('/notes/discovered')).toBeVisible()
    expect(testButton).toBeEnabled()
  })
  fireEvent.change(screen.getByRole('combobox', { name: i18n.t('integrations:mcp.obsidian.scope') }), { target: { value: 'all' } })
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.queryByRole('textbox', { name: i18n.t('integrations:mcp.obsidian.path') })).not.toBeInTheDocument()
})

it('preserves the Obsidian draft after failures and folder-picker cancellation', async () => {
  const selectObsidianVault = vi.fn().mockResolvedValue(null)
  const updateObsidianSettings = vi.fn().mockRejectedValue(new Error('Disk unavailable'))
  vi.stubGlobal('goodbuddy', { capabilities: {
    getSnapshot: vi.fn().mockResolvedValue({ mcpServers: [], skills: [], obsidian: { vaultPath: '/notes/original' } }),
    selectObsidianVault, updateObsidianSettings
  } })
  render(<McpSettingsSection connectorServerIds={connectorBuiltinMcpServerIds} onOpenImageModelSettings={vi.fn()} />)
  const input = await screen.findByRole('textbox', { name: i18n.t('integrations:mcp.obsidian.path') })
  fireEvent.change(input, { target: { value: '/notes/draft' } })
  const selectButton = screen.getByRole('button', { name: i18n.t('integrations:mcp.obsidian.select') })
  fireEvent.click(selectButton)
  await waitFor(() => {
    expect(selectObsidianVault).toHaveBeenCalledOnce()
    expect(selectButton).toBeEnabled()
    expect(input).toHaveValue('/notes/draft')
  })
  fireEvent.click(screen.getByRole('button', { name: i18n.t('integrations:mcp.editor.save') }))
  await waitFor(() => {
    expect(screen.getByRole('alert')).toHaveTextContent('Disk unavailable')
    expect(input).toHaveValue('/notes/draft')
    expect(selectButton).toBeEnabled()
  })
})

it('lists Obsidian as a connector instead of a built-in MCP card', async () => {
  const getSnapshot = vi.fn().mockResolvedValue({ mcpServers: [], skills: [], obsidian: { vaultPath: '' } })
  vi.stubGlobal('goodbuddy', { capabilities: { getSnapshot } })
  const obsidianSwitch = { name: i18n.t('integrations:mcp.builtin.enableAriaLabel', { name: 'Obsidian' }) }
  const { unmount } = render(<McpSettingsSection onOpenImageModelSettings={vi.fn()} />)
  await waitFor(() => expect(getSnapshot).toHaveBeenCalledOnce())
  expect(screen.queryByRole('switch', obsidianSwitch)).not.toBeInTheDocument()
  expect(screen.getByRole('switch', { name: i18n.t('integrations:mcp.builtin.enableAriaLabel', { name: '知识库' }) })).toBeInTheDocument()
  unmount()

  render(<McpSettingsSection connectorServerIds={connectorBuiltinMcpServerIds} onOpenImageModelSettings={vi.fn()} />)
  expect(screen.getByRole('switch', obsidianSwitch)).toBeInTheDocument()
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  expect(screen.queryByRole('switch', { name: i18n.t('integrations:mcp.builtin.enableAriaLabel', { name: '知识库' }) })).not.toBeInTheDocument()
  expect(screen.queryByText(i18n.t('integrations:conversationImages.title'))).not.toBeInTheDocument()
})

it('lists the image generation and save tools on the managed image card', async () => {
  const getSnapshot = vi.fn().mockResolvedValue({ mcpServers: [], skills: [] })
  vi.stubGlobal('goodbuddy', { capabilities: { getSnapshot } })
  render(<McpSettingsSection onOpenImageModelSettings={vi.fn()} />)
  await waitFor(() => expect(getSnapshot).toHaveBeenCalledOnce())
  const name = i18n.t('integrations:conversationImages.title')
  const toggle = screen.getByRole('button', { name: i18n.t('integrations:mcp.builtin.expandServer', { name }) })
  expect(toggle).toHaveTextContent(i18n.t('integrations:mcp.builtin.toolCount', { count: 2 }))
  expect(screen.queryByText('save_image')).not.toBeInTheDocument()
  fireEvent.click(toggle)
  const tools = screen.getByRole('region', { name: i18n.t('integrations:mcp.builtin.toolsAriaLabel', { name }) })
  expect(tools).toHaveTextContent('generate_image')
  expect(tools).toHaveTextContent('save_image')
  expect(tools).toHaveTextContent(i18n.t('integrations:conversationImages.tools.save_image'))
})

it('shows GoodBuddy Control off by default and says what the switch covers', async () => {
  const control = { id: 'goodbuddy-app', enabled: false, assignments: ['model', 'opencode', 'continue', 'pi'] }
  const getSnapshot = vi.fn().mockResolvedValue({ mcpServers: [], skills: [], builtinMcpServers: [control] })
  const setBuiltinMcpServerEnabled = vi.fn().mockResolvedValue({
    mcpServers: [], skills: [], builtinMcpServers: [{ ...control, enabled: true }]
  })
  vi.stubGlobal('goodbuddy', { capabilities: { getSnapshot, setBuiltinMcpServerEnabled } })
  render(<McpSettingsSection onOpenImageModelSettings={vi.fn()} />)
  const toggle = await screen.findByRole('switch', {
    name: i18n.t('integrations:mcp.builtin.enableAriaLabel', { name: 'GoodBuddy 控制' })
  })
  await waitFor(() => expect(toggle).toBeEnabled())
  expect(toggle).not.toBeChecked()
  expect(screen.getByText(i18n.t('integrations:mcp.appControl.note'))).toBeVisible()
  expect(screen.getByText(i18n.t('integrations:mcp.appControl.risk'))).toBeVisible()
  fireEvent.click(toggle)
  await waitFor(() => expect(setBuiltinMcpServerEnabled).toHaveBeenCalledWith('goodbuddy-app', true))
  await waitFor(() => expect(toggle).toBeChecked())
})

it('locks Computer Use when the driver is missing and warns once it can run', async () => {
  const computerUse = { id: 'computer-use', enabled: false, assignments: ['model', 'opencode', 'continue', 'pi'] }
  const getSnapshot = vi.fn().mockResolvedValue({
    mcpServers: [], skills: [], builtinMcpServers: [{ ...computerUse, available: false }]
  })
  const setBuiltinMcpServerEnabled = vi.fn().mockResolvedValue({
    mcpServers: [], skills: [], builtinMcpServers: [{ ...computerUse, enabled: true, available: true }]
  })
  vi.stubGlobal('goodbuddy', { capabilities: { getSnapshot, setBuiltinMcpServerEnabled } })
  const switchName = { name: i18n.t('integrations:mcp.builtin.enableAriaLabel', { name: '电脑操作' }) }
  const computerTab = { name: i18n.t('integrations:mcp.tabs.computer') }
  const { unmount } = render(<McpSettingsSection onOpenImageModelSettings={vi.fn()} />)
  await waitFor(() => expect(getSnapshot).toHaveBeenCalledOnce())
  // Computer Use lives on the computer tab, not among the other built-in servers.
  expect(screen.queryByRole('switch', switchName)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('tab', computerTab))
  await waitFor(() => expect(screen.getByRole('switch', switchName)).toBeDisabled())
  expect(screen.getAllByText(i18n.t('integrations:mcp.computerUse.unavailable')).length).toBeGreaterThan(0)
  expect(screen.queryByText(i18n.t('integrations:mcp.computerUse.risk'))).not.toBeInTheDocument()
  unmount()

  getSnapshot.mockResolvedValue({ mcpServers: [], skills: [], builtinMcpServers: [{ ...computerUse, available: true }] })
  render(<McpSettingsSection onOpenImageModelSettings={vi.fn()} />)
  fireEvent.click(screen.getByRole('tab', computerTab))
  const toggle = await screen.findByRole('switch', switchName)
  await waitFor(() => expect(toggle).toBeEnabled())
  expect(toggle).not.toBeChecked()
  expect(screen.getByText(i18n.t('integrations:mcp.computerUse.risk'))).toBeVisible()
  expect(screen.getByText(i18n.t('integrations:mcp.computerUse.browserNote'))).toBeVisible()
  fireEvent.click(toggle)
  await waitFor(() => expect(setBuiltinMcpServerEnabled).toHaveBeenCalledWith('computer-use', true))
  await waitFor(() => expect(toggle).toBeChecked())
})

it('labels where each built-in, direct-model and custom tool source runs', async () => {
  const common = { description: '', enabled: true, allowDynamicTools: false, assignments: ['model'], secretConfigured: false }
  const getSnapshot = vi.fn().mockResolvedValue({
    skills: [],
    mcpServers: [
      { ...common, id: 'files', name: 'Files', transport: 'stdio', command: 'npx', args: [] },
      { ...common, id: 'cloud', name: 'Cloud', transport: 'http', url: 'https://mcp.example.com/mcp' },
      { ...common, id: 'loopback', name: 'Loopback', transport: 'sse', url: 'http://127.0.0.1:9000/sse' }
    ]
  })
  vi.stubGlobal('goodbuddy', { capabilities: { getSnapshot } })
  render(<McpSettingsSection onOpenImageModelSettings={vi.fn()} />)
  await waitFor(() => expect(getSnapshot).toHaveBeenCalledOnce())
  const local = i18n.t('integrations:mcp.location.local.label')
  const anywhere = i18n.t('integrations:mcp.location.anywhere.label')
  const project = i18n.t('integrations:mcp.location.project.label')
  const titleOf = (name: string): HTMLElement =>
    screen.getAllByText(name, { selector: 'strong' })[0]!.closest('.tool-location-title') as HTMLElement
  const badgeOf = (name: string): string | null =>
    within(titleOf(name)).getByText((_, element) => element?.classList.contains('tool-location-badge') ?? false).textContent

  expect(badgeOf('知识库')).toBe(anywhere)
  expect(badgeOf('内置浏览器')).toBe(local)
  expect(badgeOf(i18n.t('integrations:conversationImages.title'))).toBe(anywhere)
  const badge = within(titleOf('知识库')).getByText(anywhere)
  expect(badge).toHaveAttribute('title', i18n.t('integrations:mcp.location.anywhere.description'))

  fireEvent.click(screen.getByRole('tab', { name: i18n.t('integrations:mcp.tabs.computer') }))
  expect(badgeOf('电脑操作')).toBe(local)

  fireEvent.click(screen.getByRole('tab', { name: i18n.t('integrations:mcp.tabs.modelTools') }))
  expect(badgeOf(i18n.t('integrations:mcp.webSearch.title'))).toBe(anywhere)
  expect(badgeOf('工作区文件')).toBe(project)
  expect(badgeOf('开发工具')).toBe(project)

  fireEvent.click(screen.getByRole('tab', { name: i18n.t('integrations:mcp.tabs.custom') }))
  expect(badgeOf('Files')).toBe(local)
  expect(badgeOf('Cloud')).toBe(anywhere)
  expect(badgeOf('Loopback')).toBe(local)
  const help = screen.getByRole('button', { name: i18n.t('integrations:mcp.location.helpLabel') })
  fireEvent.click(help)
  const tooltip = await screen.findByRole('tooltip')
  expect(tooltip).toHaveTextContent(i18n.t('integrations:mcp.location.local.description'))
  expect(tooltip).toHaveTextContent(i18n.t('integrations:mcp.location.project.description'))
  expect(tooltip).toHaveTextContent(i18n.t('integrations:mcp.location.customRule'))
})

it('edits a store server without its address and sign-in', async () => {
  const common = { description: '', enabled: true, allowDynamicTools: false, assignments: ['model'], transport: 'http' }
  const server = { ...common, id: 'store', name: 'Search', url: 'http://10.0.0.2:8088/api/v1/device-sharing/store/mcp/search', secretConfigured: false }
  const snapshot = { skills: [], mcpServers: [server, { ...common, id: 'own', name: 'Own', url: 'https://mcp.example.com/mcp', secretConfigured: false }] }
  const saveMcpServer = vi.fn(async () => snapshot)
  vi.stubGlobal('goodbuddy', { capabilities: { getSnapshot: vi.fn(async () => snapshot), saveMcpServer } })
  render(<McpSettingsSection onOpenImageModelSettings={vi.fn()} />)
  fireEvent.click(screen.getByRole('tab', { name: i18n.t('integrations:mcp.tabs.custom') }))
  const edit = (name: string) => screen.findByRole('button', { name: i18n.t('integrations:mcp.custom.editAriaLabel', { name }) })
  const card = (await edit('Search')).closest('article')!
  expect(card).toHaveTextContent('ShareServer')
  expect((await edit('Own')).closest('article')).toHaveTextContent('自行添加')

  fireEvent.click(await edit('Search'))
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByText(i18n.t('integrations:mcp.editor.storeNotice'))).toBeVisible()
  expect(within(dialog).queryByText(i18n.t('integrations:mcp.editor.transport'))).toBeNull()
  expect(within(dialog).queryByLabelText(i18n.t('integrations:mcp.editor.allowDynamicTools'))).toBeNull()
  expect(within(dialog).queryByDisplayValue(server.url)).toBeNull()
  fireEvent.click(within(dialog).getByRole('switch', { name: i18n.t('integrations:mcp.editor.enable') }))
  fireEvent.click(within(dialog).getByRole('button', { name: i18n.t('integrations:mcp.editor.save') }))
  await waitFor(() => expect(saveMcpServer).toHaveBeenCalledWith('store', expect.objectContaining({
    transport: 'http', url: server.url, enabled: false, allowDynamicTools: false, secret: { action: 'keep' }
  })))
})

it('removes the redundant MCP title and places the custom action in content', async () => {
  const getSnapshot = vi.fn().mockResolvedValue({ mcpServers: [], skills: [] })
  vi.stubGlobal('goodbuddy', { capabilities: { getSnapshot } })
  render(<McpSettingsSection onOpenImageModelSettings={vi.fn()} />)
  await waitFor(() => expect(getSnapshot).toHaveBeenCalledOnce())
  expect(
    screen.queryByRole('heading', {
      name: i18n.t('integrations:mcp.title')
    })
  ).not.toBeInTheDocument()
  expect(screen.queryByText(i18n.t('integrations:mcp.description'))).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('tab', { name: i18n.t('integrations:mcp.tabs.custom') }))
  expect(screen.getByText(i18n.t('integrations:mcp.customNotice'))).toBeVisible()
  expect(
    screen.getByRole('button', {
      name: i18n.t('integrations:mcp.addServer')
    })
  ).toBeVisible()
})

it('names and describes the built-in servers in the interface language', async () => {
  const getSnapshot = vi.fn().mockResolvedValue({ mcpServers: [], skills: [] })
  vi.stubGlobal('goodbuddy', { capabilities: { getSnapshot } })
  await i18n.changeLanguage('en-US')
  try {
    render(<McpSettingsSection onOpenImageModelSettings={vi.fn()} />)
    await waitFor(() => expect(getSnapshot).toHaveBeenCalledOnce())
    const card = screen.getByRole('switch', { name: 'Enable the built-in Knowledge base MCP' }).closest('article')!
    expect(card).not.toHaveTextContent(/\p{Script=Han}/u)
    fireEvent.click(screen.getByRole('tab', { name: 'Computer control' }))
    expect(screen.getByRole('switch', { name: 'Enable the built-in Computer Use MCP' })).toBeInTheDocument()
  } finally {
    cleanup()
    await i18n.changeLanguage('zh-CN')
  }
})
