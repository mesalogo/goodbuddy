import { describe, expect, it, vi } from 'vitest'
import type { DesktopApi } from '../shared/contracts'
import { ipcChannels } from '../shared/ipc-channels'

const electron = vi.hoisted(() => ({
  contextBridge: { exposeInMainWorld: vi.fn() },
  ipcRenderer: { invoke: vi.fn(async () => []), on: vi.fn(), removeListener: vi.fn() },
  webUtils: { getPathForFile: vi.fn(() => 'C:\\notes.txt') }
}))
vi.mock('electron', () => electron)

describe('context file preload bridge', () => {
  it('resolves native File paths and sends only paths to Main', async () => {
    await import('./index')
    const api = electron.contextBridge.exposeInMainWorld.mock.calls[0]![1] as DesktopApi
    const file = {} as File
    const path = api.context.getFilePath(file)
    expect(electron.webUtils.getPathForFile).toHaveBeenCalledExactlyOnceWith(file)
    await expect(api.context.importFiles([path])).resolves.toEqual([])
    expect(electron.ipcRenderer.invoke).toHaveBeenCalledExactlyOnceWith(
      ipcChannels.contextImportFiles, { paths: ['C:\\notes.txt'] }
    )
  })

  it('forwards parsing control by ID and attachment changes until unsubscribed', async () => {
    await import('./index')
    const api = electron.contextBridge.exposeInMainWorld.mock.calls[0]![1] as DesktopApi
    await api.context.skipParsing('attachment')
    expect(electron.ipcRenderer.invoke).toHaveBeenLastCalledWith(ipcChannels.contextSkipParsing, 'attachment')
    await api.context.retryParsing('attachment')
    expect(electron.ipcRenderer.invoke).toHaveBeenLastCalledWith(ipcChannels.contextRetryParsing, 'attachment')
    const listener = vi.fn()
    const stop = api.context.onAttachmentChanged(listener)
    const [channel, handler] = electron.ipcRenderer.on.mock.lastCall!
    expect(channel).toBe(ipcChannels.contextAttachmentChanged)
    const attachment = { id: 'attachment' }
    handler({}, attachment)
    expect(listener).toHaveBeenCalledExactlyOnceWith(attachment)
    stop()
    expect(electron.ipcRenderer.removeListener).toHaveBeenLastCalledWith(channel, handler)
  })
})
