import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { registerDeviceSharingIpc } from './device-sharing-ipc'
import { ipcChannels } from '../shared/ipc-channels'
const handlers = vi.hoisted(() => new Map<string, (event: unknown, input?: unknown) => unknown>())
const showOpenDialog = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({ dialog: { showOpenDialog }, ipcMain: {
  handle: (channel: string, handler: (event: unknown, input?: unknown) => unknown) => handlers.set(channel, handler),
  removeHandler: (channel: string) => handlers.delete(channel)
} }))
it('checks the trusted main frame on every explicit method and validates mutation input', () => {
  const webContents = { mainFrame: { url: 'file:///app.html' }, getURL: () => 'file:///app.html', send: vi.fn() }
  let distributionListener: ((status: unknown) => void) | undefined
  const removeDistributionListener = vi.fn()
  const service = { getSettings: vi.fn(), saveSettings: vi.fn(), registerDevice: vi.fn(), getCatalog: vi.fn(), listLocalKnowledge: vi.fn(), listSharedKnowledge: vi.fn(), shareKnowledgeDocuments: vi.fn(), unshareKnowledge: vi.fn(), getDistributionStatus: vi.fn(), checkDistributionNow: vi.fn(), disposePersonaRequests: vi.fn(),
    onDistributionChanged: vi.fn((listener: (status: unknown) => void) => { distributionListener = listener; return removeDistributionListener }) }
  const dispose = registerDeviceSharingIpc({ webContents, isDestroyed: () => false } as never, service as never)
  const event = { sender: webContents, senderFrame: webContents.mainFrame }
  expect(handlers.size).toBe(17)
  for (const handler of handlers.values()) {
    expect(() => handler({ sender: {}, senderFrame: webContents.mainFrame })).toThrow('IPC')
    expect(() => handler({ sender: webContents, senderFrame: { url: 'file:///app.html' } })).toThrow('IPC')
  }
  expect(() => handlers.get(ipcChannels.sharingSettingsSave)!(event, { deviceId: 'forged', name: 'x', serverUrl: 'http://localhost' })).toThrow()
  handlers.get(ipcChannels.sharingLocalKnowledge)!(event)
  expect(service.listLocalKnowledge).toHaveBeenCalledWith(undefined)
  handlers.get(ipcChannels.sharingLocalKnowledge)!(event, 'kb')
  expect(service.listLocalKnowledge).toHaveBeenLastCalledWith('kb')
  expect(() => handlers.get(ipcChannels.sharingLocalKnowledge)!(event, 42)).toThrow()
  handlers.get(ipcChannels.sharingKnowledgeList)!(event, { ignored: true })
  expect(service.listSharedKnowledge).toHaveBeenCalledWith()
  expect(() => handlers.get(ipcChannels.sharingKnowledgeShare)!(event, { knowledgeBaseId: 'kb', documentIds: [] })).toThrow()
  expect(() => handlers.get(ipcChannels.sharingKnowledgeShare)!(event, { knowledgeBaseId: 'kb', documentIds: ['d1'], path: '/etc/passwd' })).toThrow()
  handlers.get(ipcChannels.sharingKnowledgeShare)!(event, { knowledgeBaseId: 'kb', documentIds: ['d1'] })
  expect(service.shareKnowledgeDocuments).toHaveBeenCalledWith({ knowledgeBaseId: 'kb', documentIds: ['d1'] })
  expect(() => handlers.get(ipcChannels.sharingKnowledgeUnshare)!(event, '')).toThrow()
  handlers.get(ipcChannels.sharingKnowledgeUnshare)!(event, 'r1')
  expect(service.unshareKnowledge).toHaveBeenCalledWith('r1')
  handlers.get(ipcChannels.sharingDistributionStatus)!(event, { ignored: true })
  expect(service.getDistributionStatus).toHaveBeenCalledWith()
  handlers.get(ipcChannels.sharingDistributionCheck)!(event, { ignored: true })
  expect(service.checkDistributionNow).toHaveBeenCalledWith()
  distributionListener!(null)
  expect(webContents.send).toHaveBeenCalledWith(ipcChannels.sharingDistributionChanged, null)
  expect(() => handlers.get(ipcChannels.sharingPersonaSave)!(event, { ownerId: 'forged' })).toThrow()
  expect(() => handlers.get(ipcChannels.sharingPersonaChat)!(event, { message: 'Hello' })).toThrow()
  handlers.get(ipcChannels.sharingRegister)!(event)
  expect(service.registerDevice).toHaveBeenCalledOnce()
  expect(service.registerDevice).toHaveBeenCalledWith({ mode: 'anonymous' })
  expect(() => handlers.get(ipcChannels.sharingRegister)!(event, { mode: 'account', username: 'member', password: '' })).toThrow()
  handlers.get(ipcChannels.sharingRegister)!(event, { mode: 'account', username: 'member', password: 'test-password' })
  expect(service.registerDevice).toHaveBeenLastCalledWith({ mode: 'account', username: 'member', password: 'test-password' })
  dispose(); expect(handlers.size).toBe(0); expect(removeDistributionListener).toHaveBeenCalledOnce()
})

it('uploads only files picked in the system dialog, by token', async () => {
  const webContents = { mainFrame: { url: 'file:///app.html' }, getURL: () => 'file:///app.html', send: vi.fn() }
  const service = { uploadPersonaKnowledge: vi.fn(async () => ({ id: 'source', name: 'notes', kind: 'knowledge', owned: true })), disposePersonaRequests: vi.fn(), onDistributionChanged: vi.fn(() => () => undefined) }
  registerDeviceSharingIpc({ webContents, isDestroyed: () => false } as never, service as never)
  const event = { sender: webContents, senderFrame: webContents.mainFrame }
  const directory = await mkdtemp(join(tmpdir(), 'persona-pick-')), path = join(directory, 'notes.md')
  await writeFile(path, 'twelve bytes')
  showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [path] })
  const [file] = await handlers.get(ipcChannels.sharingPersonaKnowledgePick)!(event) as { token: string; name: string; size: number }[]
  expect(file).toMatchObject({ name: 'notes.md', size: 12 })
  await expect(handlers.get(ipcChannels.sharingPersonaKnowledgeUpload)!(event, '/etc/passwd')).rejects.toThrow('重新选择')
  await handlers.get(ipcChannels.sharingPersonaKnowledgeUpload)!(event, file!.token)
  expect(service.uploadPersonaKnowledge).toHaveBeenCalledWith(path)
  await expect(handlers.get(ipcChannels.sharingPersonaKnowledgeUpload)!(event, file!.token)).rejects.toThrow('重新选择')
  await rm(directory, { recursive: true, force: true })
})
