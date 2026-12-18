import { randomUUID } from 'node:crypto'
import { posix } from 'node:path'
import {
  imageSaveMimeTypeForPath,
  imageSaveToolInputSchema,
  type ImageSaveResult
} from '../../shared/image-generation-contracts'
import { remoteModelToolNames, remoteModelToolsActionSchema } from '../../shared/remote-model-tools-contracts'
import { RecoverableModelToolError, type ModelToolCallContext, type ModelToolDefinition, type ModelToolProviderProgrammingOptions, type ModelToolResult } from '../agent/model-tool-provider'
import { PagedOutputStore } from '../agent/paged-output-store'
import type { RemoteWorkspaceAccess } from '../workspace/remote-workspace-access'
import { AgentProtocolClientError } from './agent-protocol-client'
import { ProtocolRemoteWorkspaceTransportError } from './protocol-remote-workspace-transport'
import type { AgentFile } from '../agent/runtime'

export class RemoteModelTools {
  private readonly outputs: PagedOutputStore
  constructor(private readonly workspace: RemoteWorkspaceAccess, private readonly options: Pick<ModelToolProviderProgrammingOptions, 'outputStore' | 'outputAdopt'>) {
    this.outputs = new PagedOutputStore('remote', options.outputStore)
  }

  async prepareFiles(files: AgentFile[], context: ModelToolCallContext, signal: AbortSignal): Promise<Record<string, string>> {
    const paths: Record<string, string> = {}
    for (const file of files) {
      if (!file.dataBase64) throw new Error(`附件 ${file.name} 的原始内容不可用`)
      const raw = Buffer.from(file.dataBase64, 'base64')
      if (raw.byteLength !== file.size) throw new Error(`附件 ${file.name} 的大小校验失败`)
      const extension = file.name.match(/\.[a-z0-9]{1,16}$/iu)?.[0]?.toLowerCase() ?? '.bin'
      const remotePath = `.goodbuddy/sessions/${context.conversationId}/attachments/${file.attachmentId}/original${extension}`
      // importFile only appends to an existing regular file inside the workspace.
      await this.callTool('process_execute', { command: `mkdir -p .goodbuddy/sessions/${shellPath(context.conversationId)}/attachments/${shellPath(file.attachmentId)} && : > ${shellPath(remotePath)}` }, signal, context)
      await this.workspace.importFile(remotePath, raw, signal)
      paths[file.path] = remotePath
    }
    return paths
  }

  owns(name: string, args: Record<string, unknown>): boolean {
    return (remoteModelToolNames as readonly string[]).includes(name) || (name === 'output_read' && typeof args.handle === 'string' && args.handle.startsWith('remote:'))
  }

  async listTools(signal: AbortSignal): Promise<ModelToolDefinition[]> {
    const response = await this.workspace.modelTools({ kind: 'list' }, signal)
    if (response.kind !== 'tools') throw new Error('Invalid remote tool catalog')
    return response.tools
  }

  async callTool(name: string, args: Record<string, unknown>, signal: AbortSignal, context: ModelToolCallContext): Promise<ModelToolResult> {
    if (name === 'output_read') {
      const page = await this.outputs.read(context.conversationId, String(args.handle), args.cursor as number | undefined, args.limitBytes as number | undefined)
      const text = JSON.stringify(page)
      return { parts: [{ type: 'text', text }], contextBytes: Buffer.byteLength(text) }
    }
    signal.throwIfAborted()
    const callId = randomUUID()
    const action = remoteModelToolsActionSchema.parse({ kind: 'call', callId, name, arguments: args })
    // Open before dispatch so cancellation cannot overtake connection setup.
    await this.workspace.getIdentity()
    signal.throwIfAborted()
    const operation = this.workspace.modelTools(action)
    let cancellation: Promise<unknown> | undefined
    const cancel = () => { cancellation ??= this.workspace.modelTools({ kind: 'cancel', callId }).catch(() => undefined) }
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) cancel()
    let failed = false
    let released = false
    try {
      const response = await operation
      // The Host frees a call without output references when it completes.
      released = response.kind !== 'result' || !response.result.outputReferences?.length
      if (response.kind === 'error') {
        signal.throwIfAborted()
        if (response.nextAction) throw new RecoverableModelToolError(response.message, response.nextAction)
        throw new Error(response.message)
      }
      if (response.kind !== 'result') throw new Error('Invalid remote tool result')
      const result = response.result
      // Move long output into the same Desktop storage owner used by local
      // calls before releasing Host output; history and output_read share it.
      for (const reference of result.outputReferences ?? []) {
        const oldHandle = reference.handle
        const writer = await this.outputs.create(context.conversationId, 1)
        try {
          let cursor = 0
          while (cursor < reference.totalBytes) {
            signal.throwIfAborted()
            const response = await this.workspace.modelTools({ kind: 'read', callId, handle: oldHandle, cursor }, signal)
            signal.throwIfAborted()
            if (response.kind !== 'page' || response.page.cursor !== cursor || response.page.nextCursor <= cursor || response.page.totalBytes !== reference.totalBytes) throw new Error('Invalid remote output page')
            await writer.append(response.page.content)
            cursor = response.page.nextCursor
          }
          const retained = await writer.finish()
          if (!retained.reference) throw new Error('Remote output was not retained')
          reference.handle = retained.reference.handle
          for (const part of result.parts) part.text = part.text.replaceAll(oldHandle, reference.handle)
          if (context.outputHistory) {
            if (!this.options.outputAdopt) throw new Error('Output history storage owner is not configured')
            await this.options.outputAdopt(context.conversationId, reference.handle, context.outputHistory.conversationId, 'message', context.outputHistory.messageId)
          }
        } catch (error) { await writer.abort(); throw error }
      }
      result.contextBytes = result.parts.reduce((total, part) => total + Buffer.byteLength(part.text), 0)
      return result
    } catch (error) {
      failed = true
      throw error
    } finally {
      signal.removeEventListener('abort', cancel)
      await cancellation
      if (!released) await this.workspace.modelTools({ kind: 'release', callId }).catch((error: unknown) => {
        // A disconnected transport often rejects both requests. Preserve the
        // actual execution/transfer failure rather than replacing it with cleanup.
        const disconnected = (error instanceof AgentProtocolClientError && error.code === 'closed') ||
          (error instanceof ProtocolRemoteWorkspaceTransportError &&
            (error.reason === 'closed' || error.reason === 'stale-generation'))
        // All output has already reached Desktop if the call succeeded. Losing
        // the release ACK cannot turn that known side effect into a failed tool.
        if (!failed && !disconnected) throw error
      })
    }
  }

  async releaseConversation(id: string): Promise<void> { await this.outputs.releaseOwner(id) }
  async dispose(): Promise<void> { await this.outputs.dispose() }

  /** Tells the model where save_image may write in this remote project. */
  describeImageSave(description: string): string {
    return `${description}\nThis is a remote project: path must be an absolute path inside ${this.workspace.remoteRootPath} on the remote host.`
  }

  /** Writes a conversation image into the remote project, mirroring the local save_image contract. */
  async saveImage(
    argumentsValue: unknown,
    read: (mimeType: ImageSaveResult['mimeType']) => Promise<Buffer>,
    signal: AbortSignal
  ): Promise<ImageSaveResult> {
    const input = imageSaveToolInputSchema.parse(argumentsValue)
    const root = this.workspace.remoteRootPath
    if (!posix.isAbsolute(input.path)) throw new Error(`path must be an absolute path inside ${root}`)
    const relativePath = posix.relative(root, posix.normalize(input.path))
    if (!relativePath || relativePath === '..' || relativePath.startsWith('../') || posix.isAbsolute(relativePath)) {
      throw new Error(`path must be inside the remote project ${root}`)
    }
    const mimeType = imageSaveMimeTypeForPath(input.path)
    if (!mimeType) throw new Error('path must end with .png, .jpg, .jpeg or .webp')
    const bytes = await read(mimeType)
    signal.throwIfAborted()
    await this.workspace.writeFile(relativePath, bytes, { overwrite: input.overwrite }, signal)
    return { artifactId: input.artifactId, path: posix.join(root, relativePath), mimeType, byteSize: bytes.byteLength }
  }
}

function shellPath(value: string): string {
  if (!/^[A-Za-z0-9._:/-]+$/u.test(value)) throw new Error('远端附件路径包含无效字符')
  return value
}
