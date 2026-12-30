import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { DeviceSharingPage } from './DeviceSharingPage'
import type { DeviceSharingApi, SharedKnowledgeItem, SharingCatalog, SharingDistributionStatus, SharingKnowledgeShareResult, SharingLocalKnowledge } from '../../shared/device-sharing-contracts'
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const settings = { deviceId: 'mine', name: 'My desktop', serverUrl: 'http://127.0.0.1:8787' }
function setup(initial: Partial<SharingCatalog> = {}, distribution: SharingDistributionStatus | null = null) {
  const catalog: SharingCatalog = { devices: [], ...initial }
  const distributionListeners = new Set<(status: SharingDistributionStatus | null) => void>()
  const sharing = {
    getPersonas: vi.fn(async () => ({ personas: [], canCreate: true, models: [], skills: [], knowledgeBases: [], sources: [], subjects: { members: [], groups: [] } })),
    savePersona: vi.fn(async () => { throw new Error('Unconfigured fixture') }),
    transitionPersona: vi.fn(async () => { throw new Error('Unconfigured fixture') }),
    chatPersona: vi.fn(async () => { throw new Error('Unconfigured fixture') }),
    cancelPersonaChat: vi.fn(async () => undefined),
    pickPersonaKnowledge: vi.fn(async () => []),
    uploadPersonaKnowledge: vi.fn(async () => { throw new Error('unused') }),
    getDistributionStatus: vi.fn(async (): Promise<SharingDistributionStatus | null> => distribution),
    onDistributionChanged: vi.fn((listener: (status: SharingDistributionStatus | null) => void) => { distributionListeners.add(listener); return () => { distributionListeners.delete(listener) } }),
    checkDistributionNow: vi.fn(async (): Promise<SharingDistributionStatus | null> => distribution),
    getSettings: vi.fn(async () => settings), saveSettings: vi.fn(async input => ({ ...settings, ...input })),
    getCatalog: vi.fn(async () => structuredClone(catalog)),
    registerDevice: vi.fn(async () => {
      const device = { id: 'mine', name: 'My desktop', platform: 'win32', appVersion: '1', registeredAt: 'today', updatedAt: 'today' }
      catalog.devices.push(device); catalog.registrationStatus = 'approved'; return { ...device, registrationStatus: 'approved' as const }
    }),
    listLocalKnowledge: vi.fn(async (): Promise<SharingLocalKnowledge> => ({ libraries: [], documents: [] })),
    listSharedKnowledge: vi.fn(async (): Promise<SharedKnowledgeItem[]> => []),
    shareKnowledgeDocuments: vi.fn(async (): Promise<SharingKnowledgeShareResult[]> => []),
    unshareKnowledge: vi.fn(async () => undefined)
  } satisfies DeviceSharingApi
  vi.stubGlobal('goodbuddy', { sharing })
  const notify = vi.fn()
  render(<DeviceSharingPage notify={notify} />)
  return { sharing, catalog, notify, push: (status: SharingDistributionStatus | null) => act(() => { for (const listener of distributionListeners) listener(status) }) }
}
it('registers this device and derives the registered state from the approval status', async () => {
  const { sharing, notify } = setup()
  await waitFor(() => expect(screen.getByRole('button', { name: '注册本机' })).toBeEnabled())
  fireEvent.click(screen.getByRole('tab', { name: '知识库' }))
  expect(screen.getByText('请先保存服务器地址并完成设备注册。')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('tab', { name: '我的设备' }))
  fireEvent.click(screen.getByRole('button', { name: '注册本机' }))
  await waitFor(() => expect(screen.queryByText('暂无注册设备')).not.toBeInTheDocument())
  expect(sharing.registerDevice).toHaveBeenCalledWith({ mode: 'anonymous' })
  expect(notify).toHaveBeenCalledWith({ tone: 'success', message: '设备已接纳。' })
  // An anonymous device is registered but cannot share knowledge.
  fireEvent.click(screen.getByRole('tab', { name: '知识库' }))
  expect(screen.getByText('需要使用成员账号注册本设备才能分享知识库。')).toBeInTheDocument()
  expect(sharing.listSharedKnowledge).not.toHaveBeenCalled()
})
it('shows the distributed model status read-only and follows pushed updates', async () => {
  const { push } = setup({}, null)
  const section = await screen.findByRole('region', { name: '服务器下发的模型配置' })
  await waitFor(() => expect(within(section).getByText('尚未同步')).toBeInTheDocument())
  // The only control is the manual check; distributed configs themselves are read-only.
  expect(within(section).getAllByRole('button').map(button => button.textContent)).toEqual(['立即检查'])
  await push({ serverUrl: settings.serverUrl, checkedAt: '2026-12-01T08:00:00.000Z', status: 'failed', items: [
    { id: 'gateway', releaseId: 'r1', name: 'Team', model: 'chat', routeType: 'gateway', status: 'applied' },
    { id: 'custom', releaseId: 'r2', name: 'Own', model: 'bad model', routeType: 'custom', status: 'failed', message: 'modelName: 模型名称包含不支持的字符' }
  ] })
  await waitFor(() => {
    expect(within(section).getByText('Team · chat').closest('article')).toHaveTextContent('网关 · 已应用')
    expect(within(section).getByText('Own · bad model').closest('article')).toHaveTextContent('自定义 · 应用失败modelName: 模型名称包含不支持的字符')
    expect(within(section).getByText(/上次检查：/)).toBeInTheDocument()
    expect(within(section).getByText(/请在模型设置中为对应连接填写自己的 API Key/)).toBeInTheDocument()
  })
  await push({ serverUrl: settings.serverUrl, checkedAt: '2026-12-01T08:01:00.000Z', status: 'failed', message: 'Sharing HTTP 503: down', items: [] })
  await waitFor(() => {
    expect(within(section).getByText('同步失败，将在下次检查时重试：Sharing HTTP 503: down')).toBeInTheDocument()
    expect(within(section).getByText('暂无下发的模型配置')).toBeInTheDocument()
  })
})
it('checks now on request and reports an unreachable server', async () => {
  const { sharing } = setup({}, null)
  const section = await screen.findByRole('region', { name: '服务器下发的模型配置' })
  const status = { serverUrl: settings.serverUrl, checkedAt: '2026-12-01T08:00:00.000Z', status: 'applied' as const, items: [] }
  sharing.checkDistributionNow.mockResolvedValueOnce(status)
  fireEvent.click(within(section).getByRole('button', { name: '立即检查' }))
  await waitFor(() => expect(within(section).getByText('暂无下发的模型配置')).toBeInTheDocument())
  sharing.checkDistributionNow.mockRejectedValueOnce(new Error('fetch failed'))
  fireEvent.click(within(section).getByRole('button', { name: '立即检查' }))
  expect(await within(section).findByRole('alert')).toHaveTextContent('无法连接服务器：fetch failed')
    expect(within(section).getByText('暂无下发的模型配置')).toBeInTheDocument()
  expect(sharing.checkDistributionNow).toHaveBeenCalledTimes(2)
})
it('preserves unsaved input on failure', async () => {
  const { sharing, notify } = setup()
  await waitFor(() => expect(screen.getByRole('button', { name: '注册本机' })).toBeEnabled())
  await waitFor(() => expect(screen.getByLabelText('设备名称')).toBeEnabled())
  sharing.saveSettings.mockRejectedValueOnce(new Error('Disk full'))
  fireEvent.change(screen.getByLabelText('设备名称'), { target: { value: 'My edit' } })
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }))
  await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error', message: 'Error: Disk full' })))
  expect(screen.getByLabelText('设备名称')).toHaveValue('My edit')
  expect(screen.getByRole('button', { name: '注册本机' })).toBeDisabled()
})
it('separates my device from devices registered by others', async () => {
  const { catalog } = setup()
  catalog.devices.push({ id: 'theirs', name: 'Team laptop', platform: 'linux', appVersion: '1', registeredAt: 'today', updatedAt: 'today' })
  fireEvent.click(screen.getByRole('button', { name: '刷新列表' }))
  await waitFor(() => expect(screen.getByRole('tab', { name: '我的设备' })).toHaveAttribute('aria-selected', 'true'))
  expect(screen.queryByText('Team laptop')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('tab', { name: '共享给我的' }))
  expect(await screen.findByText('Team laptop')).toBeInTheDocument()
})
it('shows pending, rejection and disabled status without enabling knowledge sharing', async () => {
  const { catalog } = setup()
  for (const [status, message] of [['pending', '等待 ShareServer 管理员批准'], ['rejected', '设备注册申请已被拒绝'], ['disabled', '设备已被管理员停用']] as const) {
    await waitFor(() => expect(screen.getByRole('button', { name: '刷新列表' })).toBeEnabled())
    catalog.registrationStatus = status
    fireEvent.click(screen.getByRole('button', { name: '刷新列表' }))
    await screen.findByText(new RegExp(message))
    fireEvent.click(screen.getByRole('tab', { name: '知识库' }))
    expect(screen.getByText('请先保存服务器地址并完成设备注册。')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: '我的设备' }))
  }
})

it('registers with a member account, clears the submitted password and preserves the username on failure', async () => {
  const { sharing, notify } = setup()
  await waitFor(() => expect(screen.getByRole('button', { name: '注册本机' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: '用户名和密码' }))
  expect(screen.getByRole('button', { name: '注册本机' })).toBeDisabled()
  fireEvent.change(screen.getByLabelText('成员用户名'), { target: { value: 'member-one' } })
  fireEvent.change(screen.getByLabelText('成员密码'), { target: { value: 'test-only-password' } })
  sharing.registerDevice.mockRejectedValueOnce(new Error('Sharing HTTP 401: 账号或密码错误'))
  fireEvent.keyDown(screen.getByLabelText('成员密码'), { key: 'Enter' })
  await waitFor(() => {
    expect(sharing.registerDevice).toHaveBeenCalledWith({ mode: 'account', username: 'member-one', password: 'test-only-password' })
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error', message: expect.stringContaining('401') }))
    expect(screen.getByLabelText('成员密码')).toHaveValue('')
    expect(screen.getByLabelText('成员用户名')).toHaveValue('member-one')
  })
  expect(sharing.saveSettings).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('成员密码'), { target: { value: 'another-password' } })
  fireEvent.change(screen.getByLabelText('服务地址'), { target: { value: 'http://other.example:8088' } })
  expect(screen.getByLabelText('成员密码')).toHaveValue('')
})

it('restores account mode from device status without retaining or auto-submitting a password', async () => {
  const { sharing } = setup({ authenticationMode: 'account', member: { id: 'member-1', username: 'member-one', displayName: 'Member one' } })
  await waitFor(() => {
    expect(screen.getByRole('button', { name: '用户名和密码' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('成员用户名')).toHaveValue('member-one')
    expect(screen.getByLabelText('成员密码')).toHaveValue('')
  })
  expect(screen.getByText('设备已关联成员：Member one（member-one）')).toBeInTheDocument()
  expect(sharing.registerDevice).not.toHaveBeenCalled()
})

it('shares selected knowledge documents, shows per-document failures, updates changed files and stops sharing after confirmation', async () => {
  const { sharing, notify } = setup({ registrationStatus: 'approved', authenticationMode: 'account', member: { id: 'member-1', username: 'member-one', displayName: 'Member one' } })
  sharing.listLocalKnowledge.mockResolvedValue({ libraries: [{ id: 'kb', name: 'Team KB' }, { id: 'kb2', name: 'Other KB' }], selectedLibraryId: 'kb', documents: [
    { id: 'd1', name: 'Notes', filename: 'notes.md', size: 5 },
    { id: 'd2', name: 'Plan', filename: 'plan.pdf', size: 10 },
    { id: 'd3', name: 'Huge', filename: 'huge.pdf', size: 20 * 1024 * 1024 }
  ] })
  const shared: SharedKnowledgeItem = { id: 'r1', name: 'Notes', key: 'kb:d1', collection: 'Team KB', version: 2, filename: 'notes.md', size: 5, sha256: 'a'.repeat(64), updatedAt: '2026-12-01T08:00:00.000Z', localStatus: 'changed' }
  sharing.listSharedKnowledge.mockResolvedValue([shared])
  sharing.shareKnowledgeDocuments.mockResolvedValueOnce([{ documentId: 'd1', ok: true, changed: true }, { documentId: 'd2', ok: false, error: '本地文件不存在。' }])
  fireEvent.click(await screen.findByRole('tab', { name: '知识库' }))
  const section = await screen.findByRole('region', { name: '分享知识库文档' })
  await waitFor(() => expect(within(section).getByRole('checkbox', { name: 'Notes' })).toBeEnabled())
  expect(within(section).getByRole('checkbox', { name: 'Huge' })).toBeDisabled()
  expect(within(section).getByText('notes.md · 已分享 v2')).toBeInTheDocument()
  expect(within(section).getByRole('button', { name: '分享所选' })).toBeDisabled()
  fireEvent.click(within(section).getByRole('checkbox', { name: 'Notes' }))
  fireEvent.click(within(section).getByRole('checkbox', { name: 'Plan' }))
  fireEvent.click(within(section).getByRole('button', { name: '分享所选' }))
  await waitFor(() => expect(within(section).getByRole('alert')).toHaveTextContent('分享失败：本地文件不存在。'))
  expect(sharing.shareKnowledgeDocuments).toHaveBeenCalledWith({ knowledgeBaseId: 'kb', documentIds: ['d1', 'd2'] })
  expect(notify).toHaveBeenCalledWith({ tone: 'success', message: '已分享 1 个文档' })
  // The failed document stays selected for a retry.
  expect(within(section).getByRole('checkbox', { name: 'Plan' })).toBeChecked()
  expect(within(section).getByRole('checkbox', { name: 'Notes' })).not.toBeChecked()

  const group = within(section).getByRole('group', { name: 'Team KB' })
  expect(group).toHaveTextContent('v2')
  expect(group).toHaveTextContent('本地已修改')
  sharing.shareKnowledgeDocuments.mockResolvedValueOnce([{ documentId: 'd1', ok: true, changed: true }])
  fireEvent.click(within(group).getByRole('button', { name: '更新' }))
  await waitFor(() => expect(notify).toHaveBeenCalledWith({ tone: 'success', message: '已更新分享' }))
  expect(sharing.shareKnowledgeDocuments).toHaveBeenLastCalledWith({ knowledgeBaseId: 'kb', documentIds: ['d1'] })

  await waitFor(() => expect(within(group).getByRole('button', { name: '取消分享' })).toBeEnabled())
  fireEvent.click(within(group).getByRole('button', { name: '取消分享' }))
  expect(sharing.unshareKnowledge).not.toHaveBeenCalled()
  fireEvent.click(within(group).getByRole('button', { name: '确认取消分享' }))
  await waitFor(() => expect(notify).toHaveBeenCalledWith({ tone: 'success', message: '已取消分享' }))
  expect(sharing.unshareKnowledge).toHaveBeenCalledWith('r1')

  fireEvent.change(within(section).getByLabelText('本地知识库'), { target: { value: 'kb2' } })
  await waitFor(() => expect(sharing.listLocalKnowledge).toHaveBeenLastCalledWith('kb2'))
})
