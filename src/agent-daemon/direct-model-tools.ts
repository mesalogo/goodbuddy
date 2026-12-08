import { mkdtemp, open, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { ModelToolProvider } from '../main/agent/model-tool-provider'
import type { PagedOutputBackingStore } from '../main/agent/paged-output-store'
import { remoteModelToolNames, remoteModelToolsRequestSchema, remoteModelToolsResultSchema, type RemoteModelToolsResult } from '../shared/remote-model-tools-contracts'
import type { ProtocolMethodHandler } from './protocol-server'
import type { WorkspaceRegistry } from './workspace-registry'

// Output lives only for the call and its bounded transfer to Desktop's existing
// output owner. No model credentials or conversation history travel to the Host.
function outputBacking(directory: () => Promise<string>): PagedOutputBackingStore {
  const files = new Map<string, Awaited<ReturnType<typeof open>>>()
  const get = (handle: string) => {
    const file = files.get(handle)
    if (!file) throw new Error('Unknown remote tool output')
    return file
  }
  return {
    create: async (_owner, handle) => { files.set(handle, await open(join(await directory(), handle.replace(':', '-')), 'wx+')) },
    append: async (_owner, handle, bytes) => {
      let offset = 0
      while (offset < bytes.length) offset += (await get(handle).write(bytes, offset, bytes.length - offset)).bytesWritten
    },
    finish: async () => {},
    read: async (_owner, handle, cursor, length) => {
      const bytes = Buffer.alloc(length)
      const result = await get(handle).read(bytes, 0, length, cursor)
      return bytes.subarray(0, result.bytesRead)
    },
    release: async (_owner, handle) => {
      const file = files.get(handle)
      files.delete(handle)
      await file?.close()
      await rm(join(await directory(), handle.replace(':', '-')), { force: true })
    }
  }
}

export function createDirectModelTools(workspaces: WorkspaceRegistry, outputRoot: string, ripgrepExecutablePath = 'rg'): {
  handler: ProtocolMethodHandler; drain(): boolean; dispose(): Promise<void>
} {
  type Call = { controller: AbortController; provider: Promise<ModelToolProvider>; settled?: Promise<RemoteModelToolsResult>; cleanup(): Promise<void> }
  const calls = new Map<string, Call>()
  // Building a provider dominated per-call latency, so each canonical root keeps
  // one until shutdown. Calls stay isolated because each owns its outputs and
  // processes under its callId.
  const providers = new Map<string, Promise<ModelToolProvider>>()
  let outputDirectory: Promise<string> | undefined
  const outputStore = { backingStore: outputBacking(() => outputDirectory ??= mkdtemp(join(outputRoot, 'model-tools-'))) }
  let disposed = false
  let draining = false
  const providerFor = (root: string): Promise<ModelToolProvider> => {
    let provider = providers.get(root)
    if (!provider) {
      provider = (async () => {
        const [{ ModelToolProvider }, { LocalDirectModelProcessService }] = await Promise.all([
          import('../main/agent/model-tool-provider'), import('../main/agent/direct-model-process-service')
        ])
        return new ModelToolProvider(root, [], undefined, undefined, false, {
          outputStore, processService: new LocalDirectModelProcessService({ outputStore, toolBinDirectory: dirname(process.execPath) }), ripgrepExecutablePath
        })
      })()
      provider.catch(() => { if (providers.get(root) === provider) providers.delete(root) })
      providers.set(root, provider)
    }
    return provider
  }
  const handler: ProtocolMethodHandler = async (params, context) => {
    if (disposed) throw new Error('Remote model tools are shutting down')
    const request = remoteModelToolsRequestSchema.parse(params)
    const resolveProvider = async () => providerFor(
      (await workspaces.get(request.workspaceId, request.generation, context.controller, { signal: context.signal })).access.root.canonicalPath
    )
    const { action } = request
    const key = `${context.controller.connectionId}:${request.workspaceId}:${'callId' in action ? action.callId : ''}`
    if (action.kind === 'cancel' || action.kind === 'release') {
      const call = calls.get(key)
      call?.controller.abort(new Error('Remote model tool cancelled'))
      await call?.settled?.catch(() => undefined)
      if (action.kind === 'release') await call?.cleanup()
      return { kind: 'done' }
    }
    if (action.kind === 'read') {
      const call = calls.get(key)
      if (!call) throw new Error('Remote tool output has been released')
      const result = await (await call.provider).callTool('output_read', { handle: action.handle, cursor: action.cursor }, new AbortController().signal, { conversationId: action.callId, runtimeTarget: 'model' })
      const part = result.parts[0]
      if (part?.type !== 'text') throw new Error('Invalid remote output page')
      return remoteModelToolsResultSchema.parse({ kind: 'page', page: JSON.parse(part.text) })
    }
    if (action.kind === 'list') {
      const tools = await (await resolveProvider()).listTools({ conversationId: 'catalog', runtimeTarget: 'model' }, context.signal ?? new AbortController().signal)
      return remoteModelToolsResultSchema.parse({ kind: 'tools', tools: tools.filter(tool => (remoteModelToolNames as readonly string[]).includes(tool.name)) })
    }
    if (draining) throw new Error('Remote Agent is draining; new tool calls must use the current Agent')
    if (calls.has(key)) throw new Error('Remote tool call already exists')
    const controller = new AbortController()
    let cleanup: Promise<void> | undefined
    const provider = resolveProvider()
    const disconnected = () => { controller.abort(new Error('Remote connection closed')); void call.cleanup().catch(() => undefined) }
    const call: Call = { controller, provider, cleanup: () => cleanup ??= (async () => {
      controller.abort(new Error('Remote tool released'))
      await call.settled?.catch(() => undefined)
      await (await provider.catch(() => undefined))?.releaseConversation(action.callId)
      calls.delete(key)
      context.signal?.removeEventListener('abort', disconnected)
    })() }
    calls.set(key, call)
    context.signal?.addEventListener('abort', disconnected, { once: true })
    const signal = context.signal ? AbortSignal.any([controller.signal, context.signal]) : controller.signal
    call.settled = (async (): Promise<RemoteModelToolsResult> => {
      try {
        signal.throwIfAborted()
        const resolved = await provider
        signal.throwIfAborted()
        const result = await resolved.callTool(action.name, action.arguments, signal, { conversationId: action.callId, runtimeTarget: 'model' })
        return remoteModelToolsResultSchema.parse({ kind: 'result', result })
      } catch (error) {
        return { kind: 'error', message: error instanceof Error ? error.message : String(error),
          ...(error instanceof Error && error.name === 'RecoverableModelToolError' && 'nextAction' in error && typeof error.nextAction === 'string' ? { nextAction: error.nextAction } : {}) }
      }
    })()
    // An already-aborted connection does not dispatch another abort event.
    if (context.signal?.aborted) disconnected()
    const response = await call.settled
    // Desktop releases only calls whose output it still has to page in.
    if (response.kind !== 'result' || !response.result.outputReferences?.length) await call.cleanup()
    return response
  }
  return {
    handler,
    drain: () => { draining = true; return calls.size === 0 },
    dispose: async () => {
      disposed = true
      await Promise.all([...calls.values()].map(call => call.cleanup()))
      const cached = [...providers.values()]
      providers.clear()
      await Promise.allSettled(cached.map(async provider => (await provider).dispose()))
      const directory = await outputDirectory?.catch(() => undefined)
      if (directory) await rm(directory, { recursive: true, force: true })
    }
  }
}
