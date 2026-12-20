import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { x as extractTar, type ReadEntry } from 'tar'
import type { RuntimeArchiveExtraction } from './runtime-archive'

// Kept apart from runtime-archive.ts so tar loads only on the extraction worker,
// not during Main startup.
const SUPPORTED_ENTRY_TYPES = new Set(['File', 'OldFile', 'ContiguousFile', 'Directory', 'SymbolicLink'])

/**
 * Verifies the archive against its manifest, then streams it (zstd + tar) into
 * `destination`. tar rejects absolute paths, `..` segments and writes through
 * symlinks; `strict` turns those into failures instead of skipped entries.
 */
export async function extractRuntimeArchive(job: RuntimeArchiveExtraction): Promise<void> {
  const hash = createHash('sha512')
  let size = 0
  for await (const chunk of createReadStream(job.archivePath, { highWaterMark: 1024 * 1024 })) {
    hash.update(chunk as Buffer)
    size += (chunk as Buffer).byteLength
    if (size > job.bytes) break
  }
  if (size !== job.bytes || `sha512-${hash.digest('base64')}` !== job.sha512) {
    throw new Error('Runtime 安装包完整性校验失败，请重新安装 GoodBuddy')
  }
  await mkdir(job.destination, { recursive: true })
  let expanded = 0
  let problem: string | undefined
  await extractTar({
    file: job.archivePath,
    cwd: job.destination,
    strict: true,
    preserveOwner: false,
    filter: (path, entry) => {
      const { type, size: entrySize } = entry as ReadEntry
      if (!SUPPORTED_ENTRY_TYPES.has(type)) {
        problem ??= `Runtime 安装包包含不支持的条目：${path}`
        return false
      }
      expanded += entrySize ?? 0
      if (expanded > job.expandedBytes) {
        problem ??= 'Runtime 安装包解压大小与清单不一致'
        return false
      }
      return true
    }
  })
  if (problem) throw new Error(problem)
}
