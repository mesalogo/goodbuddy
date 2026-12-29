import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { chmod, mkdir, realpath, stat } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { c as createTar, x as extractTar, type ReadEntry } from 'tar'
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
    throw new Error('Runtime 安装包完整性校验失败')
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
  const root = await realpath(job.destination)
  for (const path of job.executables ?? []) {
    // Resolve links first: an archived symlink must not redirect chmod outside the installation.
    const target = await realpath(join(root, ...path.split('/'))).catch(() => undefined)
    if (!target?.startsWith(root + sep) || !(await stat(target)).isFile()) {
      throw new Error(`Runtime 安装包缺少可执行文件：${path}`)
    }
    await chmod(target, 0o755)
  }
}

/**
 * Offline package of an archive Runtime: an uncompressed tar holding the
 * manifest and the `tar.zst` archive it names, both at the top level.
 */
export async function writeRuntimeArchivePackage(
  sourceDirectory: string,
  files: readonly string[],
  destination: string
): Promise<void> {
  await createTar({ file: destination, cwd: sourceDirectory, portable: true }, [...files])
}

/** Unpacks only top-level `runtime-archive.json` and `*.tar.zst` files from an offline package. */
export async function readRuntimeArchivePackage(packagePath: string, destination: string): Promise<void> {
  await mkdir(destination, { recursive: true })
  let problem: string | undefined
  try {
    await extractTar({
      file: packagePath,
      cwd: destination,
      strict: true,
      preserveOwner: false,
      filter: (path, entry) => {
        const { type } = entry as ReadEntry
        if (type !== 'File' || !/^(?:runtime-archive\.json|[\w.-]+\.tar\.zst)$/u.test(path)) {
          problem ??= '离线安装包包含意外的文件'
          return false
        }
        return true
      }
    })
  } catch {
    throw new Error('离线安装包不是有效的 GoodBuddy Runtime 包')
  }
  if (problem) throw new Error(problem)
}
