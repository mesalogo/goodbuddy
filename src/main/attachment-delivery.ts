import { join, posix } from 'node:path'
import type { ExecutionSpaceDescriptor } from './execution-space/execution-space-resolver'
import type { WorkspaceAccess, WorkspacePlacedFile } from './workspace'

const sessionsFolder = '.goodbuddy/sessions'
const ignoreFile = `${sessionsFolder}/.gitignore`

export type AttachmentWorkspace =
  | Pick<Extract<ExecutionSpaceDescriptor, { kind: 'local' }>, 'kind' | 'rootPath'>
  | Pick<Extract<ExecutionSpaceDescriptor, { kind: 'ssh' }>, 'kind' | 'remoteRootPath'>

/** Workspace-relative path of an attachment original, always with `/` separators. */
export function attachmentWorkspacePath(conversationId: string, attachmentId: string, name: string): string {
  const extension = name.match(/\.[a-z0-9]{1,16}$/iu)?.[0]?.toLowerCase() ?? '.bin'
  return `${sessionsFolder}/${conversationId}/attachments/${attachmentId}/original${extension}`
}

export function attachmentAbsolutePath(workspace: AttachmentWorkspace, path: string): string {
  return workspace.kind === 'ssh'
    ? posix.join(workspace.remoteRootPath, path)
    : join(workspace.rootPath, path)
}

/**
 * Places attachment originals in the session folder and keeps that folder out of Git.
 * `onPercent` reports each new whole percentage of an upload, and 100 only once it
 * succeeded. It is never called when nothing had to be uploaded.
 */
export async function placeAttachments(
  access: Pick<WorkspaceAccess, 'placeFiles' | 'manage'>,
  files: readonly WorkspacePlacedFile[],
  signal: AbortSignal,
  onPercent?: (percent: number) => void
): Promise<void> {
  const totalBytes = files.reduce((total, file) => total + file.size, 0)
  let reported: number | undefined
  await access.placeFiles(files, signal, (placedBytes) => {
    const percent = Math.min(99, Math.floor(placedBytes / Math.max(totalBytes, 1) * 100))
    if (percent === reported) return
    reported = percent
    onPercent?.(percent)
  })
  if (reported !== undefined) onPercent?.(100)
  try {
    await access.manage({ kind: 'properties', path: ignoreFile }, signal)
  } catch {
    signal.throwIfAborted()
    try {
      await access.manage({ kind: 'createFile', path: ignoreFile }, signal)
      await access.manage({ kind: 'importFile', path: ignoreFile, offset: 0, data: Buffer.from('*\n').toString('base64') }, signal)
    } catch {
      // Another request may have created it. The originals are already in place.
      signal.throwIfAborted()
    }
  }
}
