import { dirname } from 'node:path'
import type { ModelToolProvider } from '../main/agent/model-tool-provider'
import { remoteModelToolNames, remoteModelToolsRequestSchema, remoteModelToolsResultSchema, type RemoteModelToolsResult } from '../shared/remote-model-tools-contracts'
import type { ProtocolMethodHandler } from './protocol-server'
import type { WorkspaceRegistry } from './workspace-registry'

export function createDirectModelTools(workspaces: WorkspaceRegistry, _outputRoot: string, ripgrepExecutablePath = 'rg'): {
  handler: ProtocolMethodHandler; drain(): boolean; dispose(): Promise<void>
} {
  type Call = { controller: AbortController; provider: Promise<ModelToolProvider>; settled?: Promise<RemoteModelToolsResult>; cleanup(): Promise<void> }
  const calls = new Map<string, Call>()
  const providers = new Map<string, Promise<ModelToolProvider>>()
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
          processService: new LocalDirectModelProcessService({ toolBinDirectory: dirname(process.execPath) }), ripgrepExecutablePath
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
    if (context.signal?.aborted) disconnected()
    const response = await call.settled
    await call.cleanup()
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
    }
  }
}
