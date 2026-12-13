import { gunzipSync } from 'node:zlib'

export type TarFile = { path: string; data: Buffer }

const BLOCK = 512

function field(header: Buffer, start: number, length: number): string {
  const raw = header.subarray(start, start + length)
  const end = raw.indexOf(0)
  return raw.subarray(0, end === -1 ? length : end).toString('utf8')
}

function octal(header: Buffer, start: number, length: number): number {
  const text = field(header, start, length).trim()
  if (!/^[0-7]*$/u.test(text)) throw new Error('Invalid tar header')
  return text ? Number.parseInt(text, 8) : 0
}

function paxPath(data: Buffer): string | undefined {
  let offset = 0
  while (offset < data.length) {
    const space = data.indexOf(0x20, offset)
    if (space === -1) break
    const length = Number.parseInt(data.subarray(offset, space).toString('utf8'), 10)
    if (!Number.isFinite(length) || length <= 0) break
    const record = data.subarray(space + 1, offset + length - 1).toString('utf8')
    const equals = record.indexOf('=')
    if (record.slice(0, equals) === 'path') return record.slice(equals + 1)
    offset += length
  }
  return undefined
}

/** Reads regular files from a gzip-compressed tar (npm tarball format). */
export function readTarGz(archive: Uint8Array, maximumBytes: number): TarFile[] {
  const tar = gunzipSync(archive, { maxOutputLength: maximumBytes })
  const files: TarFile[] = []
  let offset = 0
  let longName: string | undefined
  while (offset + BLOCK <= tar.length) {
    const header = tar.subarray(offset, offset + BLOCK)
    if (header.every((byte) => byte === 0)) break
    const size = octal(header, 124, 12)
    const type = String.fromCharCode(header[156] ?? 0)
    const dataStart = offset + BLOCK
    const data = tar.subarray(dataStart, dataStart + size)
    if (data.length !== size) throw new Error('Truncated tar archive')
    offset = dataStart + Math.ceil(size / BLOCK) * BLOCK
    if (type === 'x') {
      longName = paxPath(data) ?? longName
      continue
    }
    if (type === 'L') {
      longName = data.toString('utf8').replace(/\0+$/u, '')
      continue
    }
    const prefix = field(header, 345, 155)
    const name = longName ?? (prefix ? `${prefix}/${field(header, 0, 100)}` : field(header, 0, 100))
    longName = undefined
    if (type === '0' || type === '\0' || type === '7') {
      files.push({ path: name, data: Buffer.from(data) })
    }
  }
  return files
}
