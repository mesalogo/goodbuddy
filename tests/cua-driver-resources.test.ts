import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as tar from 'tar'
import { strToU8, zipSync } from 'fflate'

const require = createRequire(import.meta.url)
const { prepareCuaDriverResources, thinMachO } = require('../build/cua-driver-resources.cjs') as {
  prepareCuaDriverResources(projectDir: string, platform: string, architecture: string): Promise<void>
  thinMachO(binary: Buffer, architecture: string): Buffer
}

const cpuTypes = { x64: 0x01000007, arm64: 0x0100000c } as const

function machOSlice(architecture: keyof typeof cpuTypes, body: string): Buffer {
  const header = Buffer.alloc(8)
  header.writeUInt32LE(0xfeedfacf, 0)
  header.writeUInt32LE(cpuTypes[architecture], 4)
  return Buffer.concat([header, Buffer.from(body)])
}

function universal(slices: Partial<Record<keyof typeof cpuTypes, Buffer>>, wide = false): Buffer {
  const entries = Object.entries(slices) as Array<[keyof typeof cpuTypes, Buffer]>
  const entrySize = wide ? 32 : 20
  const header = Buffer.alloc(8 + entries.length * entrySize)
  header.writeUInt32BE(wide ? 0xcafebabf : 0xcafebabe, 0)
  header.writeUInt32BE(entries.length, 4)
  let offset = header.length
  entries.forEach(([architecture, slice], index) => {
    const entry = 8 + index * entrySize
    header.writeUInt32BE(cpuTypes[architecture], entry)
    if (wide) {
      header.writeBigUInt64BE(BigInt(offset), entry + 8)
      header.writeBigUInt64BE(BigInt(slice.length), entry + 16)
    } else {
      header.writeUInt32BE(offset, entry + 8)
      header.writeUInt32BE(slice.length, entry + 12)
    }
    offset += slice.length
  })
  return Buffer.concat([header, ...entries.map(([, slice]) => slice)])
}

const roots: string[] = []
afterEach(() => {
  vi.unstubAllGlobals()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function project(targets: Record<string, { archive: Buffer; format: 'zip' | 'tar.gz'; declared?: Buffer }>) {
  const root = mkdtempSync(join(tmpdir(), 'goodbuddy-cua-driver-resources-'))
  roots.push(root)
  mkdirSync(join(root, 'resources'), { recursive: true })
  writeFileSync(join(root, 'resources', 'cua-driver-artifacts.lock.json'), JSON.stringify({
    version: '1.2.3',
    targets: Object.fromEntries(Object.entries(targets).map(([key, { archive, format, declared = archive }]) => [key, {
      url: `https://downloads.example/${key}.${format}`,
      size: declared.length,
      sha256: createHash('sha256').update(declared).digest('hex'),
      format
    }]))
  }))
  const fetch = vi.fn(async (url: string) => {
    const key = /\/([a-z0-9]+-[a-z0-9]+)\./u.exec(url)?.[1] ?? ''
    return new Response(targets[key]!.archive)
  })
  vi.stubGlobal('fetch', fetch)
  return { root, fetch }
}

function windowsZip(): Buffer {
  return Buffer.from(zipSync({
    'cua-driver-rs-1.2.3-windows-x86_64/cua-driver.exe': strToU8('driver'),
    'cua-driver-rs-1.2.3-windows-x86_64/cua-driver-uia.exe': strToU8('not shipped'),
    'cua-driver-rs-1.2.3-windows-x86_64/LICENSE': strToU8('MIT'),
    'cua-driver-rs-1.2.3-windows-x86_64/THIRD_PARTY_NOTICES.md': strToU8('notices')
  }))
}

async function macTarball(root: string): Promise<Buffer> {
  const source = join(root, 'tar-source')
  const top = join(source, 'cua-driver-rs-1.2.3-darwin-universal')
  mkdirSync(join(top, 'CuaDriver.app', 'Contents', 'MacOS'), { recursive: true })
  writeFileSync(join(top, 'cua-driver'), universal({
    x64: machOSlice('x64', 'top-level intel'),
    arm64: machOSlice('arm64', 'top-level apple silicon')
  }))
  writeFileSync(join(top, 'CuaDriver.app', 'Contents', 'MacOS', 'cua-driver'), 'app driver')
  writeFileSync(join(top, 'LICENSE'), 'MIT')
  writeFileSync(join(top, 'THIRD_PARTY_NOTICES.md'), 'notices')
  const archive = join(root, 'mac.tar.gz')
  await tar.c({ gzip: true, file: archive, cwd: source }, ['cua-driver-rs-1.2.3-darwin-universal'])
  rmSync(source, { recursive: true, force: true })
  return readFileSync(archive)
}

describe('prepareCuaDriverResources', () => {
  it('bundles only the verified driver, its notices and the GoodBuddy policy', async () => {
    const { root, fetch } = project({ 'win32-x64': { archive: windowsZip(), format: 'zip' } })
    await prepareCuaDriverResources(root, 'win32', 'x64')
    const target = join(root, '.runtime-resources', 'cua-driver-x64')
    expect(readdirSync(target).sort()).toEqual([
      'LICENSE', 'THIRD_PARTY_NOTICES.md', 'cua-driver.exe', 'goodbuddy-policy.rego', 'ready.json'
    ])
    expect(readFileSync(join(target, 'cua-driver.exe'), 'utf8')).toBe('driver')
    expect(readFileSync(join(target, 'goodbuddy-policy.rego'), 'utf8')).toContain('"install_extension"')
    expect(JSON.parse(readFileSync(join(target, 'ready.json'), 'utf8'))).toMatchObject({ version: '1.2.3' })
    fetch.mockClear()
    rmSync(join(root, '.runtime-resources', 'cache'), { recursive: true, force: true })
    await prepareCuaDriverResources(root, 'win32', 'x64')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('takes the top-level driver from a macOS archive and keeps only the target slice', async () => {
    const root = mkdtempSync(join(tmpdir(), 'goodbuddy-cua-driver-mac-'))
    roots.push(root)
    const archive = await macTarball(root)
    const { root: projectRoot } = project({ 'darwin-arm64': { archive, format: 'tar.gz' } })
    await prepareCuaDriverResources(projectRoot, 'darwin', 'arm64')
    const executable = join(projectRoot, '.runtime-resources', 'cua-driver-arm64', 'cua-driver')
    expect(readFileSync(executable)).toEqual(machOSlice('arm64', 'top-level apple silicon'))
    if (process.platform !== 'win32') expect(statSync(executable).mode & 0o111).not.toBe(0)
  })

  it('thins 32- and 64-bit universal headers and rejects a missing slice', () => {
    const intel = machOSlice('x64', 'intel')
    const silicon = machOSlice('arm64', 'silicon')
    for (const wide of [false, true]) {
      const binary = universal({ x64: intel, arm64: silicon }, wide)
      expect(thinMachO(binary, 'x64')).toEqual(intel)
      expect(thinMachO(binary, 'arm64')).toEqual(silicon)
    }
    expect(thinMachO(silicon, 'arm64')).toEqual(silicon)
    expect(() => thinMachO(universal({ x64: intel }), 'arm64')).toThrow('no arm64 slice')
    expect(() => thinMachO(intel, 'arm64')).toThrow('no 64-bit Mach-O slice')
  })

  it('rejects an archive whose hash does not match the lock', async () => {
    const { root } = project({ 'win32-x64': { archive: windowsZip(), format: 'zip', declared: Buffer.from('expected') } })
    await expect(prepareCuaDriverResources(root, 'win32', 'x64')).rejects.toThrow('Integrity verification failed')
    expect(existsSync(join(root, '.runtime-resources', 'cua-driver-x64'))).toBe(false)
  })

  it('fails when the archive lacks the license notices', async () => {
    const archive = Buffer.from(zipSync({ 'dir/cua-driver.exe': strToU8('driver') }))
    const { root } = project({ 'win32-x64': { archive, format: 'zip' } })
    await expect(prepareCuaDriverResources(root, 'win32', 'x64')).rejects.toThrow('missing LICENSE, THIRD_PARTY_NOTICES.md')
  })

  it('ships an empty folder for targets without a pinned driver', async () => {
    const { root, fetch } = project({ 'win32-x64': { archive: windowsZip(), format: 'zip' } })
    await prepareCuaDriverResources(root, 'linux', 'arm64')
    expect(fetch).not.toHaveBeenCalled()
    expect(readdirSync(join(root, '.runtime-resources', 'cua-driver-arm64'))).toEqual([])
  })
})
