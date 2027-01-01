// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { RemoteModelTools } from './remote-model-tools'
import { RecoverableModelToolError } from '../agent/model-tool-provider'
import type { RemoteWorkspaceAccess } from '../workspace/remote-workspace-access'
import type { RemoteModelToolsAction, RemoteModelToolsResult } from '../../shared/remote-model-tools-contracts'

const context = { conversationId: 'conversation', runtimeTarget: 'model' as const }
function fixture(invoke: (action: RemoteModelToolsAction) => Promise<RemoteModelToolsResult>) {
  const modelTools = vi.fn(invoke)
  const importFile = vi.fn<(path: string, data: Buffer, signal?: AbortSignal) => Promise<void>>(async () => undefined)
  const workspace = { getIdentity: vi.fn(async () => ({})), modelTools, importFile } as unknown as RemoteWorkspaceAccess
  return { modelTools, importFile, workspace }
}

describe('RemoteModelTools', () => {
  it('sends no release for a completed call without output references', async () => {
    const result = { parts: [{ type: 'text' as const, text: 'done' }], contextBytes: 4 }
    const test = fixture(async () => ({ kind: 'result', result }))
    const tools = new RemoteModelTools(test.workspace)
    try {
      await expect(tools.callTool('process_execute', { command: 'echo' }, new AbortController().signal, context)).resolves.toEqual(result)
      expect(test.modelTools.mock.calls.map(([action]) => action.kind)).toEqual(['call'])
    } finally { await tools.dispose() }
  })

  it('preserves the original execution error when release also fails after disconnect', async () => {
    const original = new Error('transport closed during tool execution')
    const test = fixture(async action => {
      if (action.kind === 'call') throw original
      throw new Error('release failed on closed transport')
    })
    const tools = new RemoteModelTools(test.workspace)
    try {
      await expect(tools.callTool('process_execute', { command: 'work' }, new AbortController().signal, context)).rejects.toBe(original)
      expect(test.modelTools.mock.calls.map(([action]) => action.kind)).toEqual(['call', 'release'])
    } finally { await tools.dispose() }
  })

  it('waits for remote cancellation settlement before releasing the call', async () => {
    let finish!: (value: RemoteModelToolsResult) => void
    let start!: () => void
    const started = new Promise<void>(resolve => { start = resolve })
    const test = fixture(async action => {
      if (action.kind === 'call') {
        start()
        return new Promise(resolve => { finish = resolve })
      }
      if (action.kind === 'cancel') finish({ kind: 'result', result: { parts: [{ type: 'text', text: 'cancelled' }], contextBytes: 9 } })
      return { kind: 'done' }
    })
    const tools = new RemoteModelTools(test.workspace)
    const controller = new AbortController()
    const pending = tools.callTool('process_execute', { command: 'long-running' }, controller.signal, context)
    await started
    controller.abort()
    await pending
    expect(test.modelTools.mock.calls.map(([action]) => action.kind)).toEqual(['call', 'cancel'])
    await tools.dispose()
  })

  it('never dispatches an already cancelled command and preserves recoverable failures', async () => {
    const test = fixture(async action => action.kind === 'call'
      ? { kind: 'error', message: 'File missing', nextAction: 'Search the workspace' }
      : { kind: 'done' })
    const tools = new RemoteModelTools(test.workspace)
    await expect(tools.callTool('process_execute', { command: 'echo' }, AbortSignal.abort(), context)).rejects.toThrow()
    expect(test.modelTools).not.toHaveBeenCalled()
    await expect(tools.callTool('workspace_read_text', { path: 'missing' }, new AbortController().signal, context)).rejects.toBeInstanceOf(RecoverableModelToolError)
    expect(test.modelTools.mock.calls.map(([action]) => action.kind)).toEqual(['call'])
    await tools.dispose()
  })

  it('passes complete remote tool results through without local paging', async () => {
    const result = { parts: [{ type: 'text' as const, text: 'x'.repeat(300_000) }], contextBytes: 300_000 }
    const test = fixture(async () => ({ kind: 'result', result }))
    const tools = new RemoteModelTools(test.workspace)
    try {
      await expect(tools.callTool('process_execute', { command: 'output' }, new AbortController().signal, context)).resolves.toEqual(result)
      expect(test.modelTools).toHaveBeenCalledOnce()
    } finally { await tools.dispose() }
  })

  it('saves images only inside the remote project and reports the remote path', async () => {
    const writeFile = vi.fn(async () => undefined)
    const workspace = { remoteRootPath: '/srv/project', writeFile } as unknown as RemoteWorkspaceAccess
    const tools = new RemoteModelTools(workspace)
    const artifactId = '00000000-0000-4000-8000-000000000001'
    const read = vi.fn(async () => Buffer.from('jpeg-bytes'))
    const signal = new AbortController().signal
    try {
      expect(tools.describeImageSave('Save image.')).toContain('inside /srv/project on the remote host')
      await expect(tools.saveImage({ artifactId, path: '/srv/project/out/../art/pic.jpg', overwrite: true }, read, signal))
        .resolves.toEqual({ artifactId, path: '/srv/project/art/pic.jpg', mimeType: 'image/jpeg', byteSize: 10 })
      expect(read).toHaveBeenCalledWith('image/jpeg')
      expect(writeFile).toHaveBeenCalledExactlyOnceWith('art/pic.jpg', Buffer.from('jpeg-bytes'), { overwrite: true }, signal)
      for (const path of ['/srv/other/pic.png', '/srv/project/../pic.png', '/srv/project', 'pic.png', 'C:\\pic.png']) {
        await expect(tools.saveImage({ artifactId, path }, read, signal)).rejects.toThrow('/srv/project')
      }
      await expect(tools.saveImage({ artifactId, path: '/srv/project/pic.gif' }, read, signal)).rejects.toThrow('.png')
      expect(writeFile).toHaveBeenCalledOnce()
    } finally { await tools.dispose() }
  })
})
