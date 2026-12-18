// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { RemoteModelTools } from './remote-model-tools'
import { RecoverableModelToolError } from '../agent/model-tool-provider'
import type { RemoteWorkspaceAccess } from '../workspace/remote-workspace-access'
import type { RemoteModelToolsAction, RemoteModelToolsResult } from '../../shared/remote-model-tools-contracts'
import type { PagedOutputBackingStore } from '../agent/paged-output-store'
import { AgentProtocolClientError } from './agent-protocol-client'
import { ProtocolRemoteWorkspaceTransportError } from './protocol-remote-workspace-transport'

const context = { conversationId: 'conversation', runtimeTarget: 'model' as const }
function fixture(invoke: (action: RemoteModelToolsAction) => Promise<RemoteModelToolsResult>) {
  const modelTools = vi.fn(invoke)
  const importFile = vi.fn<(path: string, data: Buffer, signal?: AbortSignal) => Promise<void>>(async () => undefined)
  const workspace = { getIdentity: vi.fn(async () => ({})), modelTools, importFile } as unknown as RemoteWorkspaceAccess
  return { modelTools, importFile, workspace }
}
function memoryBacking(): { stored: Map<string, Buffer>; backingStore: PagedOutputBackingStore } {
  const stored = new Map<string, Buffer>()
  return { stored, backingStore: {
    create: async (_owner, handle) => { stored.set(handle, Buffer.alloc(0)) },
    append: async (_owner, handle, value) => { stored.set(handle, Buffer.concat([stored.get(handle)!, value])) },
    finish: async () => {}, read: async (_owner, handle, cursor, length) => stored.get(handle)!.subarray(cursor, cursor + length),
    release: async (_owner, handle) => { stored.delete(handle) }
  } }
}

describe('RemoteModelTools', () => {
  it.each([
    new AgentProtocolClientError('connection closed', 'closed'),
    new ProtocolRemoteWorkspaceTransportError('connection generation lost', 'stale-generation')
  ])('keeps a known tool result when the connection closes during release: %s', async error => {
    const test = fixture(async action => {
      if (action.kind === 'call') return { kind: 'result', result: { parts: [{ type: 'text', text: 'write completed' }], contextBytes: 15, outputReferences: [{ handle: 'process:host', nextCursor: 1, totalBytes: 2 }] } }
      if (action.kind === 'read') return { kind: 'page', page: { handle: 'process:host', content: 'xy', cursor: 0, nextCursor: 2, totalBytes: 2, eof: true } }
      throw error
    })
    const tools = new RemoteModelTools(test.workspace, { outputStore: { backingStore: memoryBacking().backingStore } })
    try {
      await expect(tools.callTool('process_execute', { command: 'write once' }, new AbortController().signal, context)).resolves.toMatchObject({ parts: [{ text: 'write completed' }] })
      expect(test.modelTools.mock.calls.map(([action]) => action.kind)).toEqual(['call', 'read', 'release'])
    } finally { await tools.dispose() }
  })

  it('sends no release for a completed call without output references', async () => {
    const result = { parts: [{ type: 'text' as const, text: 'done' }], contextBytes: 4 }
    const test = fixture(async () => ({ kind: 'result', result }))
    const tools = new RemoteModelTools(test.workspace, {})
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
    const tools = new RemoteModelTools(test.workspace, {})
    try {
      await expect(tools.callTool('process_execute', { command: 'work' }, new AbortController().signal, context)).rejects.toBe(original)
      expect(test.modelTools.mock.calls.map(([action]) => action.kind)).toEqual(['call', 'release'])
    } finally { await tools.dispose() }
  })

  it('stops copying long output when cancelled and releases partial Desktop output', async () => {
    const controller = new AbortController()
    const cancellation = new Error('cancel output transfer')
    let reads = 0
    const stored = new Map<string, Buffer>()
    const backingStore: PagedOutputBackingStore = {
      create: async (_owner, handle) => { stored.set(handle, Buffer.alloc(0)) },
      append: async (_owner, handle, bytes) => { stored.set(handle, Buffer.concat([stored.get(handle)!, bytes])) },
      finish: async () => {}, read: async () => Buffer.alloc(0),
      release: async (_owner, handle) => { stored.delete(handle) }
    }
    const test = fixture(async action => {
      if (action.kind === 'call') return { kind: 'result', result: { parts: [{ type: 'text', text: 'long output' }], contextBytes: 11, outputReferences: [{ handle: 'process:host', nextCursor: 1, totalBytes: 2 }] } }
      if (action.kind === 'read') {
        reads++
        controller.abort(cancellation)
        return { kind: 'page', page: { handle: 'process:host', content: 'x', cursor: action.cursor, nextCursor: action.cursor + 1, totalBytes: 2, eof: action.cursor === 1 } }
      }
      return { kind: 'done' }
    })
    const tools = new RemoteModelTools(test.workspace, { outputStore: { backingStore } })
    try {
      await expect(tools.callTool('process_execute', { command: 'work' }, controller.signal, context)).rejects.toBe(cancellation)
      expect(reads).toBe(1)
      expect(stored.size).toBe(0)
      expect(test.modelTools.mock.calls.at(-1)?.[0].kind).toBe('release')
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
    const tools = new RemoteModelTools(test.workspace, {})
    const controller = new AbortController()
    const pending = tools.callTool('process_execute', { command: 'long-running' }, controller.signal, context)
    await started
    controller.abort()
    await pending
    expect(test.modelTools.mock.calls.map(([action]) => action.kind)).toEqual(['call', 'cancel'])
    await tools.dispose()
  })

  it('never dispatches an already cancelled command and preserves recoverable read failures', async () => {
    const test = fixture(async action => action.kind === 'call'
      ? { kind: 'error', message: 'File missing', nextAction: 'Search the workspace' }
      : { kind: 'done' })
    const tools = new RemoteModelTools(test.workspace, {})
    await expect(tools.callTool('process_execute', { command: 'echo' }, AbortSignal.abort(), context)).rejects.toThrow()
    expect(test.modelTools).not.toHaveBeenCalled()
    await expect(tools.callTool('workspace_read_text', { path: 'missing' }, new AbortController().signal, context)).rejects.toBeInstanceOf(RecoverableModelToolError)
    expect(test.modelTools.mock.calls.map(([action]) => action.kind)).toEqual(['call'])
    await tools.dispose()
  })

  it('adopts complete output before releasing the Host and pages it without another remote call', async () => {
    const data = 'prefix-中文-tail'
    const bytes = Buffer.from(data)
    const stored = new Map<string, Buffer>()
    const backingStore: PagedOutputBackingStore = {
      create: async (_owner, handle) => { stored.set(handle, Buffer.alloc(0)) },
      append: async (_owner, handle, value) => { stored.set(handle, Buffer.concat([stored.get(handle)!, value])) },
      finish: async () => {}, read: async (_owner, handle, cursor, length) => stored.get(handle)!.subarray(cursor, cursor + length),
      release: async (_owner, handle) => { stored.delete(handle) }
    }
    let adopted = false
    const test = fixture(async action => {
      if (action.kind === 'call') return { kind: 'result', result: { parts: [{ type: 'text', text: JSON.stringify({ stdoutReference: { handle: 'process:host', nextCursor: 7, totalBytes: bytes.length } }) }], contextBytes: 100,
        outputReferences: [{ handle: 'process:host', nextCursor: 7, totalBytes: bytes.length }] } }
      if (action.kind === 'read') return { kind: 'page', page: { handle: 'process:host', content: data, cursor: 0, nextCursor: bytes.length, totalBytes: bytes.length, eof: true } }
      expect(adopted).toBe(true)
      return { kind: 'done' }
    })
    const outputAdopt = vi.fn(async (_owner: string, handle: string) => {
      expect(stored.get(handle)?.toString()).toBe(data)
      adopted = true
      return 'artifact'
    })
    const tools = new RemoteModelTools(test.workspace, { outputStore: { backingStore }, outputAdopt })
    const result = await tools.callTool('process_execute', { command: 'output' }, new AbortController().signal, { ...context, outputHistory: { conversationId: 'history', messageId: 'message' } })
    const reference = result.outputReferences![0]!
    expect(reference.handle).toMatch(/^remote:/u)
    expect(result.parts[0]).toMatchObject({ text: expect.stringContaining(reference.handle) })
    expect(outputAdopt).toHaveBeenCalledWith('conversation', reference.handle, 'history', 'message', 'message')
    const remoteCalls = test.modelTools.mock.calls.length
    const page = await tools.callTool('output_read', { handle: reference.handle, cursor: 7 }, new AbortController().signal, context)
    expect(page.parts[0]).toMatchObject({ text: expect.stringContaining('中文-tail') })
    expect(test.modelTools).toHaveBeenCalledTimes(remoteCalls)
    await expect(tools.callTool('output_read', { handle: reference.handle }, new AbortController().signal, { conversationId: 'other' })).rejects.toThrow()
    await tools.releaseConversation(context.conversationId)
    expect(stored.size).toBe(0)
    await tools.dispose()
  })

  it('creates the attachment once and streams its bytes through workspace import', async () => {
    const test = fixture(async action => action.kind === 'call'
      ? { kind: 'result', result: { parts: [{ type: 'text', text: 'ok' }], contextBytes: 2 } }
      : { kind: 'done' })
    const tools = new RemoteModelTools(test.workspace, {})
    try {
      const file = { attachmentId: 'attachment', name: 'archive.zip', mimeType: 'application/zip', size: 700_000, path: 'C:\\local\\archive.zip', dataBase64: Buffer.alloc(700_000, 7).toString('base64') }
      const paths = await tools.prepareFiles([file], context, new AbortController().signal)
      expect(paths[file.path]).toBe('.goodbuddy/sessions/conversation/attachments/attachment/original.zip')
      const commands = test.modelTools.mock.calls
        .map(([action]) => action)
        .filter((action): action is Extract<RemoteModelToolsAction, { kind: 'call' }> => action.kind === 'call')
        .map(action => String(action.arguments.command))
      expect(commands).toEqual(['mkdir -p .goodbuddy/sessions/conversation/attachments/attachment && : > .goodbuddy/sessions/conversation/attachments/attachment/original.zip'])
      expect(test.importFile).toHaveBeenCalledExactlyOnceWith(paths[file.path], Buffer.alloc(700_000, 7), expect.any(AbortSignal))
    } finally { await tools.dispose() }
  })

  it('saves images only inside the remote project and reports the remote path', async () => {
    const writeFile = vi.fn(async () => undefined)
    const workspace = { remoteRootPath: '/srv/project', writeFile } as unknown as RemoteWorkspaceAccess
    const tools = new RemoteModelTools(workspace, {})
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
