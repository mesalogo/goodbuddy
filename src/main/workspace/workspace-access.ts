import type {
  WorkspaceChanges,
  WorkspaceChangedFile
} from '../../shared/assistant-contracts'

export type WorkspaceIdentity = {
  kind: 'local' | 'remote'
  id: string
  canonicalDisplayPath: string
  access: 'read-only' | 'read-write'
}

export type WorkspacePathInput = {
  path: string
  signal?: AbortSignal
}

export type WorkspaceDirectoryInput = WorkspacePathInput & {
  maximumEntries?: number
  includeGit?: boolean
  includeOther?: boolean
}

export type WorkspaceDirectoryEntry = {
  name: string
  path: string
  type: 'file' | 'directory' | 'other'
  modifiedAt?: string
  createdAt?: string
}

export type DirectoryPage = {
  path: string
  entries: WorkspaceDirectoryEntry[]
  truncated: boolean
}

export type WorkspaceEntry = WorkspaceDirectoryEntry & {
  size: number
  modifiedAt: string
}

export type WorkspaceReadInput = WorkspacePathInput & {
  encoding?: 'base64'
  offsetBytes?: number
  maximumBytes?: number
  allowTruncated?: boolean
  tooLargeMessage?: string
  invalidUtf8Message?: string
}

export type FilePreview = {
  path: string
  name: string
  content: string
  size: number
  offsetBytes: number
  bytesRead: number
  truncated: boolean
}

export type WorkspaceWriteInput = WorkspacePathInput & {
  content: string
  maximumBytes?: number
}

export type WriteResult = {
  path: string
  bytesWritten: number
}

export type WorkspaceSearchInput = {
  query: string
  path?: string
  maximumResults?: number
  maximumFileBytes?: number
  maximumScannedBytes?: number
  signal?: AbortSignal
}

export type WorkspaceSearchMatch = {
  path: string
  line: number
  column: number
  preview: string
}

export type SearchPage = {
  matches: WorkspaceSearchMatch[]
  truncated: boolean
}

export type WorkspaceChangesInput = {
  path?: string
  signal?: AbortSignal
}

export type { WorkspaceChanges, WorkspaceChangedFile }

/** A Desktop file to place at a workspace-relative path. */
export type WorkspacePlacedFile = {
  source: string
  path: string
  size: number
}

export interface WorkspaceAccess {
  /**
   * Copies Desktop files into the workspace without loading them whole, creating parent folders.
   * Only network uploads call `onProgress`, with the bytes in place out of the total of `files`.
   */
  placeFiles(files: readonly WorkspacePlacedFile[], signal?: AbortSignal, onProgress?: (placedBytes: number) => void): Promise<void>
  manage(action: import('../../shared/workspace-management-contracts').WorkspaceManagementAction, signal?: AbortSignal): Promise<import('../../shared/workspace-management-contracts').WorkspaceManagementResult>
  getIdentity(): Promise<WorkspaceIdentity>
  listDirectory(input: WorkspaceDirectoryInput): Promise<DirectoryPage>
  stat(input: WorkspacePathInput): Promise<WorkspaceEntry>
  readText(input: WorkspaceReadInput): Promise<FilePreview>
  writeTextAtomic(input: WorkspaceWriteInput): Promise<WriteResult>
  search(input: WorkspaceSearchInput): Promise<SearchPage>
  getChanges(input: WorkspaceChangesInput): Promise<WorkspaceChanges>
  dispose(): Promise<void>
}
