import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { parseRuntimeArchiveManifest } from '../src/main/marketplace/runtime-archive'
import { extractRuntimeArchive } from '../src/main/marketplace/runtime-archive-extract'

const require = createRequire(import.meta.url)
const { getFileMatchers, copyFiles } = require('app-builder-lib/out/fileMatcher')
const { packNativeDshArchive, prepareNativeDshResources } = require('../build/native-dsh-resources.cjs')

async function shipAndExtract(root: string): Promise<{ extracted: string; manifest: ReturnType<typeof parseRuntimeArchiveManifest> }> {
  const config = JSON.parse(readFileSync(resolve('package.json'), 'utf8'))
  const resource = config.build.extraResources.find((entry: { to: string }) => entry.to === 'runtimes/dsh')
  const destination = join(root, 'output/resources')
  await copyFiles(getFileMatchers({ extraResources: [resource] }, 'extraResources', destination, {
    defaultSrc: root, globalOutDir: join(root, 'output'), customBuildOptions: {},
    macroExpander: (value: string) => value.replaceAll('${arch}', 'x64')
  }))
  const shipped = join(destination, 'runtimes/dsh')
  const manifest = parseRuntimeArchiveManifest(readFileSync(join(shipped, 'runtime-archive.json'), 'utf8'), 'dsh')
  const extracted = join(root, 'extracted')
  await extractRuntimeArchive({
    archivePath: join(shipped, manifest.archive), destination: extracted,
    sha512: manifest.sha512, bytes: manifest.bytes, expandedBytes: manifest.expandedBytes
  })
  return { extracted, manifest }
}

it('ships DS dependencies and nested assets as one archive without build-only files', async () => {
  const root = mkdtempSync(join(tmpdir(), 'goodbuddy-dsh-packaging-'))
  const files = [
    '@deepseek-ai/dsh/lib/bin.js',
    '@deepseek-ai/dsh/node_modules/example/index.js',
    '@deepseek-ai/dsh-web/dist/index.html',
    '@deepseek-ai/dsh-web/config.yml',
    '@deepseek-ai/dsh-web/LICENSE',
    'native/addon.node',
    'native/helper.exe',
    'native/helper.dll',
    'assets/data.map',
    'openai/index.mjs',
    'openai/LICENSE',
    'openai/src/_vendor/parser/LICENSE',
    '@anthropic-ai/sdk/src/internal/qs/LICENSE.md',
    '@anthropic-ai/sdk/resources/messages.js',
    '@mixmark-io/domino/lib/index.js',
    '@mixmark-io/domino/LICENSE',
    '@deepseek-ai/dsh/node_modules/openai/index.js',
    '@deepseek-ai/dsh-skill-office/skills/office/SKILL.md',
    '@deepseek-ai/libreoffice-kit-win32-x64/program/soffice.exe',
    'unrelated/src/runtime.ts',
    'unrelated/test/runtime.js'
  ]
  const excluded = [
    '@deepseek-ai/dsh/lib/bin.js.map',
    '@deepseek-ai/dsh/node_modules/example/index.d.ts',
    'example/index.d.mts',
    'example/index.d.cts',
    'example/index.d.ts.map',
    'example/index.mjs.map',
    'example/index.cjs.map',
    'native/helper.pdb',
    'openai/src/index.ts',
    '@anthropic-ai/sdk/src/index.ts',
    '@mixmark-io/domino/test/fixture.html',
    '@mixmark-io/domino/.yarn/releases/yarn.cjs',
    '@deepseek-ai/dsh/node_modules/openai/src/index.ts'
  ]
  try {
    const target = join(root, '.runtime-resources/dsh-x64')
    for (const file of [...files, ...excluded]) {
      const source = join(target, 'node_modules', file)
      mkdirSync(dirname(source), { recursive: true })
      writeFileSync(source, file)
    }
    const packed = await packNativeDshArchive(target, '1.2.3')
    // Identical inputs give an identical archive, so an upgrade reuses the extraction.
    expect((await packNativeDshArchive(target, '1.2.3')).sha512).toBe(packed.sha512)
    const { extracted, manifest } = await shipAndExtract(root)
    expect(manifest).toMatchObject({ runtimeId: 'dsh', files: files.length, version: '1.2.3' })
    for (const file of files) {
      expect(readFileSync(join(extracted, 'node_modules', file), 'utf8')).toBe(file)
    }
    for (const file of excluded) {
      expect(existsSync(join(extracted, 'node_modules', file)), file).toBe(false)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

it.skipIf(process.platform === 'win32')('keeps npm CLI symlinks inside the relocated DS bundle', async () => {
  const root = mkdtempSync(join(tmpdir(), 'goodbuddy-dsh-symlinks-'))
  const write = (file: string, value: unknown): void => {
    const target = join(root, file)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, JSON.stringify(value))
  }
  try {
    write('node_modules/@deepseek-ai/dsh/package.json', { name: '@deepseek-ai/dsh', version: '1.0.0', dependencies: {
      child: '1.0.0', sharp: '1.0.0', '@koromix/koffi-linux-x64': '1.0.0'
    } })
    write('node_modules/@deepseek-ai/dsh/node_modules/child/package.json', { name: 'child', version: '1.0.0' })
    write('node_modules/@deepseek-ai/dsh/node_modules/child/bin.js', 'fixture')
    const sourceBin = join(root, 'node_modules/@deepseek-ai/dsh/node_modules/.bin')
    mkdirSync(sourceBin, { recursive: true })
    symlinkSync('../child/bin.js', join(sourceBin, 'child'))
    write('node_modules/sharp/package.json', { optionalDependencies: {
      '@img/sharp-linux-x64': '1.0.0', '@img/sharp-libvips-linux-x64': '1.0.0'
    } })
    write('node_modules/sharp/node_modules/@img/sharp-linux-x64/package.json', { version: '1.0.0' })
    write('node_modules/sharp/node_modules/@img/sharp-libvips-linux-x64/package.json', { version: '1.0.0' })
    write('node_modules/@koromix/koffi-linux-x64/package.json', { version: '1.0.0' })
    write('node_modules/koffi/package.json', { version: '1.0.0' })
    write('package-lock.json', { packages: {} })
    const unexpectedDownload = (): never => { throw new Error('Fixture must not download native packages') }
    await prepareNativeDshResources(root, 'linux', 'x64', unexpectedDownload, unexpectedDownload)
    const link = 'node_modules/@deepseek-ai/dsh/node_modules/.bin/child'
    expect(readlinkSync(join(root, '.runtime-resources/dsh-x64', link))).toBe('../child/bin.js')
    const { extracted } = await shipAndExtract(root)
    // No original installation or staging directory may be needed after extraction.
    rmSync(join(root, 'node_modules'), { recursive: true, force: true })
    rmSync(join(root, '.runtime-resources'), { recursive: true, force: true })
    expect(readlinkSync(join(extracted, link))).toBe('../child/bin.js')
    expect(readFileSync(join(extracted, link), 'utf8')).toBe(JSON.stringify('fixture'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
