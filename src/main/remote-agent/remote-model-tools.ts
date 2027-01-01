import { randomUUID } from 'node:crypto'
import { posix } from 'node:path'
import {
  imageSaveMimeTypeForPath,
  imageSaveToolInputSchema,
  type ImageSaveResult
} from '../../shared/image-generation-contracts'
import { remoteModelToolNames, remoteModelToolsActionSchema } from '../../shared/remote-model-tools-contracts'
import { RecoverableModelToolError, type ModelToolCallContext, type ModelToolDefinition, type ModelToolProviderProgrammingOptions, type ModelToolResult } from '../agent/model-tool-provider'
import type { RemoteWorkspaceAccess } from '../workspace/remote-workspace-access'
import { AgentProtocolClientError } from './agent-protocol-client'
import { ProtocolRemoteWorkspaceTransportError } from './protocol-remote-workspace-transport'

export class RemoteModelTools {
  constructor(private readonly workspace: RemoteWorkspaceAccess, _options: Pick<ModelToolProviderProgrammingOptions, 'outputAdopt'>) {}

  owns(name: string, _args: Record<string, unknown>): boolean {
    return (remoteModelToolNames as readonly string[]).includes(name)
  }

  async listTools(signal: AbortSignal): Promise<ModelToolDefinition[]> {
    const response = await this.workspace.modelTools({ kind: 'list' }, signal)
    if (response.kind !== 'tools') throw new Error('Invalid remote tool catalog')
    return response.tools
  }

  async callTool(name: string, args: Record<string, unknown>, signal: AbortSignal, _context: ModelToolCallContext): Promise<ModelToolResult> {
    signal.throwIfAborted()
    const callId = randomUUID()
    const action = remoteModelToolsActionSchema.parse({ kind: 'call', callId, name, arguments: args })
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
      released = true
      if (response.kind === 'error') {
        signal.throwIfAborted()
        if (response.nextAction) throw new RecoverableModelToolError(response.message, response.nextAction)
        throw new Error(response.message)
      }
      if (response.kind !== 'result') throw new Error('Invalid remote tool result')
      const result = response.result
      result.contextBytes = result.parts.reduce((total, part) => total + Buffer.byteLength(part.text), 0)
      return result
    } catch (error) {
      failed = true
      throw error
    } finally {
      signal.removeEventListener('abort', cancel)
      await cancellation
      if (!released) await this.workspace.modelTools({ kind: 'release', callId }).catch((error: unknown) => {
        const disconnected = (error instanceof AgentProtocolClientError && error.code === 'closed') ||
          (error instanceof ProtocolRemoteWorkspaceTransportError &&
            (error.reason === 'closed' || error.reason === 'stale-generation'))
        if (!failed && !disconnected) throw error
      })
    }
  }

  async releaseConversation(_id: string): Promise<void> {}
  async dispose(): Promise<void> {}

  describeImageSave(description: string): string {
    return `${description}\nThis is a remote project: path must be an absolute path inside ${this.workspace.remoteRootPath} on the remote host.`
  }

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
