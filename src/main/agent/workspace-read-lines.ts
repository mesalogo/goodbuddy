import type { WorkspaceAccess } from '../workspace'

const READ_CHUNK_BYTES = 128 * 1024

export async function readWorkspaceLines(
  workspace: WorkspaceAccess,
  input: { path: string; offset: number; limit?: number; offsetBytes?: number; encoding?: 'base64' },
  signal: AbortSignal
): Promise<string> {
  const maximumLines = input.limit ?? Number.MAX_SAFE_INTEGER
  if (input.encoding === 'base64') {
    const chunks: Buffer[] = []
    let offsetBytes = input.offsetBytes ?? 0
    let size: number | undefined
    while (true) {
      const page = await workspace.readText({
        path: input.path,
        encoding: 'base64',
        offsetBytes,
        maximumBytes: READ_CHUNK_BYTES,
        allowTruncated: true,
        signal
      })
      chunks.push(Buffer.from(page.content, 'base64'))
      offsetBytes = page.offsetBytes + page.bytesRead
      size = page.size
      if (!page.truncated) break
      if (page.bytesRead === 0) throw new Error('工作区读取分页无法继续')
    }
    return `${Buffer.concat(chunks).toString('base64')}\n[bytes ${input.offsetBytes ?? 0}-${offsetBytes}; end of file; ${size ?? 0} bytes]`
  }
  let offsetBytes = input.offsetBytes ?? 0
  let currentLine = 1
  let pending = ''
  let totalBytes: number | undefined
  let moreAvailable = false
  const output: string[] = []

  while (true) {
    signal.throwIfAborted()
    const page = await workspace.readText({
      path: input.path,
      offsetBytes,
      maximumBytes: READ_CHUNK_BYTES,
      allowTruncated: true,
      invalidUtf8Message: '工作区读取目标不是有效 UTF-8 文本',
      signal
    })
    totalBytes = page.size
    offsetBytes += page.bytesRead
    const combined = pending + page.content
    const lines = combined.split('\n')
    pending = page.truncated ? lines.pop() ?? '' : ''
    if (!page.truncated && lines.at(-1) === '') lines.pop()

    for (const rawLine of lines) {
      if (currentLine >= input.offset) {
        if (output.length >= maximumLines) {
          moreAvailable = true
          break
        }
        output.push(`${currentLine}: ${rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine}`)
      }
      currentLine += 1
    }
    if (moreAvailable) break
    if (!page.truncated) {
      if (pending && currentLine >= input.offset && output.length < maximumLines) {
        output.push(`${currentLine}: ${pending}`)
      }
      break
    }
    if (page.bytesRead === 0) throw new Error('工作区读取分页无法继续')
  }

  if (output.length === 0) return `[no lines at offset ${input.offset}; ${totalBytes ?? 0} bytes]`
  const lastLine = Number.parseInt(output.at(-1)!, 10)
  const footer = moreAvailable
    ? `[lines ${input.offset}-${lastLine}; more available]`
    : `[lines ${input.offset}-${lastLine}; end of file; ${totalBytes ?? 0} bytes]`
  return `${output.join('\n')}\n${footer}`
}
