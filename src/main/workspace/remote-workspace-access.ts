import { randomUUID } from 'node:crypto'
import { open } from 'node:fs/promises'
import {
  REMOTE_WORKSPACE_READ_CAPABILITIES,
  REMOTE_WORKSPACE_LIMITS,
  remoteWorkspaceManageRequestSchema,
  remoteGitDiffRequestSchema,
  remoteGitDiffResultSchema,
  remoteGitStatusRequestSchema,
  remoteGitStatusResultSchema,
  remoteWorkspaceCloseRequestSchema,
  remoteWorkspaceCloseResultSchema,
  remoteWorkspaceHandleSchema,
  remoteWorkspaceListRequestSchema,
  remoteWorkspaceListResultSchema,
  remoteWorkspaceReadTextRequestSchema,
  remoteWorkspaceReadTextResultSchema,
  remoteWorkspaceSearchRequestSchema,
  remoteWorkspaceSearchResultSchema,
  remoteWorkspaceStatRequestSchema,
  remoteWorkspaceStatResultSchema,
  remoteWorkspaceValidateRequestSchema,
  remoteWorkspaceValidateResultSchema,
  type RemoteGitDiffRequest,
  type RemoteGitDiffResult,
  type RemoteGitStatusRequest,
  type RemoteGitStatusResult,
  type RemoteWorkspaceCloseRequest,
  type RemoteWorkspaceCloseResult,
  type RemoteWorkspaceHandle,
  type RemoteWorkspaceListRequest,
  type RemoteWorkspaceListResult,
  type RemoteWorkspaceReadTextRequest,
  type RemoteWorkspaceReadTextResult,
  type RemoteWorkspaceSearchRequest,
  type RemoteWorkspaceSearchResult,
  type RemoteWorkspaceStatRequest,
  type RemoteWorkspaceStatResult,
  type RemoteWorkspaceValidateRequest,
  type RemoteWorkspaceValidateResult
} from '../../shared/remote-agent-contracts'
import type { RemoteModelToolsAction, RemoteModelToolsResult } from '../../shared/remote-model-tools-contracts'
import type { WorkspaceManagementAction, WorkspaceManagementResult } from '../../shared/workspace-management-contracts'
import type {
  DirectoryPage,
  FilePreview,
  SearchPage,
  WorkspaceAccess,
  WorkspaceChangedFile,
  WorkspaceChanges,
  WorkspaceChangesInput,
  WorkspaceDirectoryInput,
  WorkspaceEntry,
  WorkspaceIdentity,
  WorkspacePathInput,
  WorkspacePlacedFile,
  WorkspaceReadInput,
  WorkspaceSearchInput,
  WorkspaceWriteInput,
  WriteResult
} from './workspace-access'

const DEFAULT_DIRECTORY_ENTRIES = 500
const DEFAULT_READ_BYTES = 256 * 1024
const DEFAULT_SEARCH_RESULTS = 100
// The largest raw chunk whose base64 form fits the importFile action bound.
const IMPORT_CHUNK_BYTES = 256 * 1024
export type RemoteWorkspaceProjectBinding = {
  hostId: string
  remoteRootPath: string
}

export type RemoteWorkspaceTransportBinding = {
  hostId: string
  hostRevision: number
  hostKeyGeneration: number
  remoteUsername: string
  agentInstallationId: string
  agentBinaryDigest: string
  agentVersion: string
  agentArchitecture: 'x64' | 'arm64'
  agentProtocolMajor: number
  capabilityGeneration: number
}

/**
 * A process-neutral, already-authenticated Agent API lease. It deliberately
 * exposes neither an SSH connection nor a generic JSON-RPC method.
 */
export interface RemoteWorkspaceTransportLease {
  modelTools?(request: { workspaceId: string; generation: number; action: RemoteModelToolsAction }, signal?: AbortSignal): Promise<RemoteModelToolsResult>
  manageWorkspace(request: import('zod').infer<typeof remoteWorkspaceManageRequestSchema>, signal?: AbortSignal): Promise<import('../../shared/workspace-management-contracts').WorkspaceManagementResult>
  readonly binding: RemoteWorkspaceTransportBinding
  validateWorkspace(
    request: RemoteWorkspaceValidateRequest,
    signal?: AbortSignal
  ): Promise<RemoteWorkspaceValidateResult>
  closeWorkspace(
    request: RemoteWorkspaceCloseRequest
  ): Promise<RemoteWorkspaceCloseResult>
  listWorkspace(
    request: RemoteWorkspaceListRequest,
    signal?: AbortSignal
  ): Promise<RemoteWorkspaceListResult>
  statWorkspace(
    request: RemoteWorkspaceStatRequest,
    signal?: AbortSignal
  ): Promise<RemoteWorkspaceStatResult>
  readWorkspaceText(
    request: RemoteWorkspaceReadTextRequest,
    signal?: AbortSignal
  ): Promise<RemoteWorkspaceReadTextResult>
  searchWorkspace(
    request: RemoteWorkspaceSearchRequest,
    signal?: AbortSignal
  ): Promise<RemoteWorkspaceSearchResult>
  getGitStatus(
    request: RemoteGitStatusRequest,
    signal?: AbortSignal
  ): Promise<RemoteGitStatusResult>
  getGitDiff(
    request: RemoteGitDiffRequest,
    signal?: AbortSignal
  ): Promise<RemoteGitDiffResult>
  release(): void | Promise<void>
}

export interface RemoteWorkspaceTransport {
  acquireLease(
    binding: RemoteWorkspaceProjectBinding,
    signal?: AbortSignal
  ): Promise<RemoteWorkspaceTransportLease>
}

export interface RemoteWorkspaceAccessFactory {
  create(binding: RemoteWorkspaceProjectBinding): WorkspaceAccess
}

type OpenRemoteWorkspace = {
  lease: RemoteWorkspaceTransportLease
  handle: RemoteWorkspaceHandle
  capabilityGeneration: number
}

function boundedInteger(
  value: number | undefined,
  defaultValue: number,
  maximum: number,
  message: string
): number {
  const resolved = value ?? defaultValue
  if (
    !Number.isSafeInteger(resolved) ||
    resolved < 1 ||
    resolved > maximum
  ) {
    throw new Error(message)
  }
  return resolved
}

function isInvalidUtf8RpcError(error: unknown): boolean {
  if (
    !error ||
    typeof error !== 'object' ||
    !('data' in error) ||
    !error.data ||
    typeof error.data !== 'object' ||
    !('code' in error.data)
  ) {
    return false
  }
  return error.data.code === 'invalid-utf8'
}

function assertTransportBinding(
  expected: RemoteWorkspaceProjectBinding,
  actual: RemoteWorkspaceTransportBinding
): void {
  if (
    !Number.isSafeInteger(actual.capabilityGeneration) ||
    actual.capabilityGeneration < 1 ||
    actual.hostId !== expected.hostId
  ) {
    throw new Error('远程工作区连接绑定已失效')
  }
}

function assertHandleBinding(
  expected: RemoteWorkspaceProjectBinding,
  handleInput: unknown
): RemoteWorkspaceHandle {
  const handle = remoteWorkspaceHandleSchema.parse(handleInput)
  if (
    handle.canonicalDisplayPath !== expected.remoteRootPath ||
    handle.access !== 'read-only'
  ) {
    throw new Error('远程工作区身份绑定不匹配')
  }
  for (const capability of REMOTE_WORKSPACE_READ_CAPABILITIES) {
    if (!handle.capabilities.includes(capability)) {
      throw new Error(`远程工作区缺少必要能力：${capability}`)
    }
  }
  return handle
}

function entryType(
  kind: 'file' | 'directory' | 'symlink' | 'other'
): 'file' | 'directory' | 'other' {
  return kind === 'file' || kind === 'directory' ? kind : 'other'
}

function gitStatusCharacter(
  status:
    | 'unmodified'
    | 'added'
    | 'modified'
    | 'deleted'
    | 'renamed'
    | 'copied'
    | 'unmerged'
    | 'untracked'
    | 'ignored'
): string {
  switch (status) {
    case 'unmodified':
      return ' '
    case 'added':
      return 'A'
    case 'modified':
      return 'M'
    case 'deleted':
      return 'D'
    case 'renamed':
      return 'R'
    case 'copied':
      return 'C'
    case 'unmerged':
      return 'U'
    case 'untracked':
      return '?'
    case 'ignored':
      return '!'
  }
}

function mapChangedFiles(
  result: RemoteGitStatusResult
): WorkspaceChangedFile[] {
  return result.entries.map((entry) => {
    const status =
      entry.index === 'untracked' || entry.worktree === 'untracked'
        ? '??'
        : entry.index === 'ignored' || entry.worktree === 'ignored'
          ? '!!'
          : `${gitStatusCharacter(entry.index)}${gitStatusCharacter(entry.worktree)}`
    return {
      path: entry.relativePath,
      status: entry.statusCode?.replaceAll('.', ' ') ?? status,
      ...(entry.originalRelativePath
        ? { previousPath: entry.originalRelativePath }
        : {})
    }
  })
}

function formatChangedFiles(files: WorkspaceChangedFile[]): string {
  return files
    .map((file) =>
      file.previousPath
        ? `${file.status} ${file.previousPath} -> ${file.path}`
        : `${file.status} ${file.path}`
    )
    .join('\n')
}

type ManageWorkspace = (input: WorkspaceManagementAction) => Promise<WorkspaceManagementResult>

/** Creates each missing folder. `known` skips folders this grant already confirmed. */
async function ensureFolders(manage: ManageWorkspace, segments: readonly string[], known = new Set<string>()): Promise<void> {
  let folder = ''
  for (const segment of segments) {
    folder = folder ? `${folder}/${segment}` : segment
    if (known.has(folder)) continue
    try {
      await manage({ kind: 'createDirectory', path: folder })
    } catch (error) {
      const entry = await manage({ kind: 'properties', path: folder }).catch(() => undefined)
      if (entry?.kind !== 'properties' || entry.type !== 'directory') throw error
    }
    known.add(folder)
  }
}

export class RemoteWorkspaceAccess implements WorkspaceAccess {
  async manage(action: WorkspaceManagementAction, signal?: AbortSignal): Promise<WorkspaceManagementResult> {
    return await this.withWritableHandle(signal, async (manage) => await manage(action))
  }

  /**
   * Streams Desktop files under one write grant. An interrupted upload leaves a
   * file of another size, so only files that already match in size are kept.
   */
  async placeFiles(files: readonly WorkspacePlacedFile[], signal?: AbortSignal, onProgress?: (placedBytes: number) => void): Promise<void> {
    if (files.length === 0) return
    await this.withWritableHandle(signal, async (manage) => {
      const folders = new Set<string>()
      let placedBytes = 0
      for (const file of files) {
        signal?.throwIfAborted()
        await ensureFolders(manage, file.path.split('/').slice(0, -1), folders)
        const existing = await manage({ kind: 'properties', path: file.path }).catch(() => undefined)
        if (existing?.kind === 'properties') {
          if (existing.type !== 'file') throw new Error('Destination is not a regular file')
          if (existing.size === file.size) {
            placedBytes += file.size
            continue
          }
          await manage({ kind: 'delete', path: file.path })
        }
        onProgress?.(placedBytes)
        const source = await open(file.source, 'r')
        try {
          await manage({ kind: 'createFile', path: file.path })
          const buffer = Buffer.alloc(Math.min(IMPORT_CHUNK_BYTES, Math.max(file.size, 1)))
          let offset = 0
          for (;;) {
            signal?.throwIfAborted()
            const { bytesRead } = await source.read(buffer, 0, buffer.length, offset)
            if (!bytesRead) break
            await manage({ kind: 'importFile', path: file.path, offset, data: buffer.subarray(0, bytesRead).toString('base64') })
            offset += bytesRead
            placedBytes += bytesRead
            onProgress?.(placedBytes)
          }
          if (offset !== file.size) {
            await manage({ kind: 'delete', path: file.path })
            throw new Error('附件原件在上传期间发生变化，请重新添加')
          }
        } finally { await source.close() }
      }
    })
  }

  /** Canonical project root on the remote host. */
  get remoteRootPath(): string {
    return this.binding.remoteRootPath
  }

  /**
   * Writes bytes to a workspace-relative file under one write grant, creating
   * missing parent folders. The bytes land in a staging file first, so an
   * existing file is replaced only after the upload completes.
   */
  async writeFile(
    path: string,
    data: Buffer,
    options: { overwrite: boolean },
    signal?: AbortSignal
  ): Promise<void> {
    const segments = path.split('/')
    const name = segments.pop()
    if (!name || segments.some((segment) => !segment || segment === '.')) {
      throw new Error('Invalid workspace file path')
    }
    const staging = [...segments, `.${name}.goodbuddy-save-${randomUUID()}`].join('/')
    await this.withWritableHandle(signal, async (manage) => {
      await ensureFolders(manage, segments)
      signal?.throwIfAborted()
      const existing = await manage({ kind: 'properties', path }).catch(() => undefined)
      if (existing?.kind === 'properties') {
        if (existing.type !== 'file') throw new Error('Destination is not a regular file')
        if (!options.overwrite) {
          throw new Error('File already exists; choose another path or set overwrite=true')
        }
      }
      await manage({ kind: 'createFile', path: staging })
      try {
        for (let offset = 0; offset < data.length; offset += IMPORT_CHUNK_BYTES) {
          signal?.throwIfAborted()
          await manage({ kind: 'importFile', path: staging, offset, data: data.subarray(offset, offset + IMPORT_CHUNK_BYTES).toString('base64') })
        }
        signal?.throwIfAborted()
        if (existing) await manage({ kind: 'delete', path })
        await manage({ kind: 'move', path: staging, destination: path })
      } catch (error) {
        await manage({ kind: 'delete', path: staging }).catch(() => undefined)
        throw error
      }
    })
  }

  private async withWritableHandle<T>(signal: AbortSignal | undefined, action: (manage: ManageWorkspace) => Promise<T>): Promise<T> {
    const opened = await this.open(signal)
    const validation = remoteWorkspaceValidateResultSchema.parse(await opened.lease.validateWorkspace({ remoteRootPath: this.binding.remoteRootPath, requestedAccess: 'read-write', requiredCapabilities: [] }, signal))
    const handle = validation.handle
    try {
      return await action(async (input) => await opened.lease.manageWorkspace(remoteWorkspaceManageRequestSchema.parse({ workspaceId: handle.workspaceId, generation: handle.generation, action: input }), signal))
    } finally {
      await opened.lease.closeWorkspace({ workspaceId: handle.workspaceId, generation: handle.generation })
    }
  }
  private opening?: Promise<OpenRemoteWorkspace>
  private opened?: OpenRemoteWorkspace
  private disposed = false
  private disposal?: Promise<void>

  constructor(
    private readonly binding: RemoteWorkspaceProjectBinding,
    private readonly transport: RemoteWorkspaceTransport
  ) {}

  fork(): RemoteWorkspaceAccess { return new RemoteWorkspaceAccess({ ...this.binding }, this.transport) }

  private async open(signal?: AbortSignal): Promise<OpenRemoteWorkspace> {
    signal?.throwIfAborted()
    if (this.disposed) {
      throw new Error('远程工作区访问已关闭')
    }
    if (this.opened) {
      assertTransportBinding(this.binding, this.opened.lease.binding)
      return this.opened
    }
    this.opening ??= this.openNew(signal)
    try {
      const opened = await this.opening
      if (this.disposed) {
        throw new Error('远程工作区访问已关闭')
      }
      this.opened = opened
      signal?.throwIfAborted()
      return opened
    } catch (error) {
      this.opening = undefined
      throw error
    }
  }

  private async openNew(
    signal?: AbortSignal
  ): Promise<OpenRemoteWorkspace> {
    const lease = await this.transport.acquireLease(this.binding, signal)
    let retained = false
    try {
      assertTransportBinding(this.binding, lease.binding)
      signal?.throwIfAborted()
      const validation = remoteWorkspaceValidateResultSchema.parse(
        await lease.validateWorkspace(
          remoteWorkspaceValidateRequestSchema.parse({
            remoteRootPath: this.binding.remoteRootPath,
            requestedAccess: 'read-only',
            requiredCapabilities: [
              ...REMOTE_WORKSPACE_READ_CAPABILITIES
            ]
          }),
          signal
        )
      )
      const handle = assertHandleBinding(
        this.binding,
        validation.handle
      )
      assertTransportBinding(this.binding, lease.binding)
      retained = true
      return {
        lease,
        handle,
        capabilityGeneration: lease.binding.capabilityGeneration
      }
    } finally {
      if (!retained) {
        await lease.release()
      }
    }
  }

  private reference(opened: OpenRemoteWorkspace): {
    workspaceId: string
    generation: number
  } {
    assertTransportBinding(this.binding, opened.lease.binding)
    if (
      opened.lease.binding.capabilityGeneration !==
      opened.capabilityGeneration
    ) {
      throw new Error('远程工作区能力代际已失效')
    }
    return {
      workspaceId: opened.handle.workspaceId,
      generation: opened.handle.generation
    }
  }

  async getIdentity(): Promise<WorkspaceIdentity> {
    const { handle } = await this.open()
    return {
      kind: 'remote',
      id: `${this.binding.hostId}:${handle.workspaceIdentity}`,
      canonicalDisplayPath: handle.canonicalDisplayPath,
      access: 'read-only'
    }
  }

  async modelTools(action: RemoteModelToolsAction, signal?: AbortSignal): Promise<RemoteModelToolsResult> {
    const opened = await this.open(signal)
    if (!opened.lease.modelTools) throw new Error('远端 Agent 不支持直连模型工具，请更新 Agent')
    return opened.lease.modelTools({ ...this.reference(opened), action }, signal)
  }

  async listDirectory(
    input: WorkspaceDirectoryInput
  ): Promise<DirectoryPage> {
    const maximumEntries = boundedInteger(
      input.maximumEntries,
      DEFAULT_DIRECTORY_ENTRIES,
      REMOTE_WORKSPACE_LIMITS.maximumDirectoryEntriesPerPage,
      '工作区目录条目上限无效'
    )
    const opened = await this.open(input.signal)
    const request = remoteWorkspaceListRequestSchema.parse({
      ...this.reference(opened),
      relativePath: input.path,
      limit: maximumEntries
    })
    const result = remoteWorkspaceListResultSchema.parse(
      await opened.lease.listWorkspace(request, input.signal)
    )
    const entries = result.entries
      .filter(
        (entry) =>
          (input.includeGit === true || entry.name !== '.git') &&
          (input.includeOther === true ||
            entryType(entry.kind) !== 'other')
      )
      .map((entry) => ({
        name: entry.name,
        path: entry.relativePath,
        type: entryType(entry.kind),
        modifiedAt: entry.modifiedAt,
        createdAt: entry.createdAt
      }))
    return {
      path: input.path,
      entries,
      truncated: result.nextCursor !== undefined
    }
  }

  async stat(input: WorkspacePathInput): Promise<WorkspaceEntry> {
    const opened = await this.open(input.signal)
    const request = remoteWorkspaceStatRequestSchema.parse({
      ...this.reference(opened),
      relativePath: input.path
    })
    const result = remoteWorkspaceStatResultSchema.parse(
      await opened.lease.statWorkspace(request, input.signal)
    )
    if (
      result.relativePath !== input.path
    ) {
      throw new Error('远程工作区返回了不匹配的文件元数据')
    }
    return {
      name: result.name,
      path: result.relativePath,
      type: entryType(result.kind),
      size: result.byteLength ?? 0,
      modifiedAt: result.modifiedAt ?? ''
    }
  }

  async readText(input: WorkspaceReadInput): Promise<FilePreview> {
    const maximumBytes = boundedInteger(
      input.maximumBytes,
      DEFAULT_READ_BYTES,
      REMOTE_WORKSPACE_LIMITS.maximumReadBytes,
      '工作区读取上限无效'
    )
    const opened = await this.open(input.signal)
    const offsetBytes = input.offsetBytes ?? 0
    let rawResult: RemoteWorkspaceReadTextResult | undefined
    let boundaryError: unknown
    const maximumTrailingBytes = input.allowTruncated && !input.encoding
      ? Math.min(3, maximumBytes - 1)
      : 0
    for (
      let trailingBytes = 0;
      trailingBytes <= maximumTrailingBytes;
      trailingBytes += 1
    ) {
      const request = remoteWorkspaceReadTextRequestSchema.parse({
        ...this.reference(opened),
        relativePath: input.path,
        ...(input.encoding ? { encoding: input.encoding } : {}),
        offsetBytes,
        maximumBytes: maximumBytes - trailingBytes
      })
      try {
        rawResult = await opened.lease.readWorkspaceText(
          request,
          input.signal
        )
        break
      } catch (error) {
        if (
          !input.allowTruncated ||
          trailingBytes === maximumTrailingBytes ||
          !isInvalidUtf8RpcError(error)
        ) {
          throw error
        }
        boundaryError = error
      }
    }
    if (!rawResult) {
      throw boundaryError
    }
    let result: RemoteWorkspaceReadTextResult
    try {
      result = remoteWorkspaceReadTextResultSchema.parse(rawResult)
    } catch (error) {
      if (input.signal?.aborted) {
        throw error
      }
      throw new Error(
        input.invalidUtf8Message ??
          '工作区读取目标不是有效 UTF-8 文本',
        { cause: error }
      )
    }
    if (
      result.encoding !== input.encoding ||
      result.relativePath !== input.path ||
      result.offsetBytes !== offsetBytes ||
      result.offsetBytes + result.bytesRead > result.totalBytes ||
      (!result.truncated &&
        result.offsetBytes + result.bytesRead !== result.totalBytes) ||
      (result.truncated &&
        result.offsetBytes + result.bytesRead >= result.totalBytes)
    ) {
      throw new Error('远程工作区返回了不匹配的文件')
    }
    if (result.truncated && !input.allowTruncated) {
      throw new Error(
        input.tooLargeMessage ?? '工作区文本文件超过安全限制'
      )
    }
    if (result.truncated && result.bytesRead === 0) {
      throw new Error('远程工作区读取分页无法继续')
    }
    const name = input.path.split('/').at(-1) ?? input.path
    return {
      path: input.path,
      name,
      content: result.content,
      size: result.totalBytes,
      offsetBytes: result.offsetBytes,
      bytesRead: result.bytesRead,
      truncated: result.truncated
    }
  }

  async writeTextAtomic(
    input: WorkspaceWriteInput
  ): Promise<WriteResult> {
    input.signal?.throwIfAborted()
    throw new Error(
      '远程工作区写入需要可恢复的持久 operation transport'
    )
  }

  async search(input: WorkspaceSearchInput): Promise<SearchPage> {
    if (
      input.maximumFileBytes !== undefined ||
      input.maximumScannedBytes !== undefined
    ) {
      throw new Error('远程工作区搜索不支持本机扫描限额')
    }
    const maximumResults = boundedInteger(
      input.maximumResults,
      DEFAULT_SEARCH_RESULTS,
      REMOTE_WORKSPACE_LIMITS.maximumSearchMatchesPerPage,
      '工作区搜索结果上限无效'
    )
    const opened = await this.open(input.signal)
    const request = remoteWorkspaceSearchRequestSchema.parse({
      ...this.reference(opened),
      query: input.query,
      ...(input.path === undefined ? {} : { pathPrefix: input.path }),
      caseSensitive: true,
      limit: maximumResults
    })
    const result = remoteWorkspaceSearchResultSchema.parse(
      await opened.lease.searchWorkspace(request, input.signal)
    )
    return {
      matches: result.matches.map((match) => ({
        path: match.relativePath,
        line: match.line,
        column: match.column,
        preview: match.snippet
      })),
      truncated:
        result.truncated || result.nextCursor !== undefined
    }
  }

  async getChanges(
    input: WorkspaceChangesInput
  ): Promise<WorkspaceChanges> {
    try {
      const opened = await this.open(input.signal)
      if (opened.handle.git !== 'available') {
        return {
          rootPath: opened.handle.canonicalDisplayPath,
          available: false,
          status: '',
          patch: '',
          files: [],
          truncated: false
        }
      }
      for (let attempt = 0; attempt < 2; attempt += 1) {
        input.signal?.throwIfAborted()
        const reference = this.reference(opened)
        const status = await opened.lease
            .getGitStatus(
              remoteGitStatusRequestSchema.parse({
                ...reference,
                includeIgnored: false,
                maximumEntries:
                  REMOTE_WORKSPACE_LIMITS.maximumGitStatusEntries
              }),
              input.signal
            )
            .then((result) =>
              remoteGitStatusResultSchema.parse(result)
            )
        const readDiff = (staged: boolean) => opened.lease
            .getGitDiff(
              remoteGitDiffRequestSchema.parse({
                ...reference,
                staged,
                ...(input.path === undefined ? {} : { relativePath: input.path }),
                maximumBytes:
                  REMOTE_WORKSPACE_LIMITS.maximumGitDiffBytes
              }),
              input.signal
            )
            .then((result) =>
              remoteGitDiffResultSchema.parse(result)
            )
        const [diff, stagedDiff] = await Promise.all([
          readDiff(false),
          input.path === undefined ? undefined : readDiff(true)
        ])
        if (status.repositoryIdentity !== diff.repositoryIdentity ||
          (stagedDiff && status.repositoryIdentity !== stagedDiff.repositoryIdentity)) {
          if (attempt === 0) {
            continue
          }
          throw new Error('Git 快照在读取期间持续变化')
        }
        const files = mapChangedFiles(status)
        return {
          rootPath: opened.handle.canonicalDisplayPath,
          available: true,
          status: formatChangedFiles(files),
          patch: diff.patch,
          ...(stagedDiff ? { stagedPatch: stagedDiff.patch } : {}),
          files,
          truncated:
            status.truncated ||
            diff.truncated ||
            stagedDiff?.truncated === true ||
            diff.nextCursor !== undefined
        }
      }
      throw new Error('Git 快照读取失败')
    } catch (error) {
      if (input.signal?.aborted) {
        throw error
      }
      return {
        rootPath: this.binding.remoteRootPath,
        available: false,
        status: '',
        patch: '',
        files: [],
        truncated: false,
        error:
          error instanceof Error
            ? error.message
            : '无法读取远程 Git 工作区'
      }
    }
  }

  async dispose(): Promise<void> {
    this.disposal ??= this.disposeOnce()
    return await this.disposal
  }

  private async disposeOnce(): Promise<void> {
    this.disposed = true
    let opened = this.opened
    if (!opened && this.opening) {
      try {
        opened = await this.opening
      } catch {
        return
      }
    }
    if (!opened) {
      return
    }
    let closeError: unknown
    try {
      const request = remoteWorkspaceCloseRequestSchema.parse(
        {
          workspaceId: opened.handle.workspaceId,
          generation: opened.handle.generation
        }
      )
      const result = remoteWorkspaceCloseResultSchema.parse(
        await opened.lease.closeWorkspace(request)
      )
      if (
        result.workspaceId !== request.workspaceId ||
        result.generation !== request.generation
      ) {
        throw new Error('远程工作区关闭确认不匹配')
      }
    } catch (error) {
      closeError = error
    }
    try {
      await opened.lease.release()
    } catch (releaseError) {
      if (closeError === undefined) {
        throw releaseError
      }
      throw new AggregateError(
        [closeError, releaseError],
        '关闭远程工作区失败',
        { cause: releaseError }
      )
    }
    if (closeError !== undefined) {
      throw closeError
    }
  }
}
