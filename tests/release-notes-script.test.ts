import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const directories: string[] = []

const notes = (text: string) => ({
  highlights: [],
  features: [text],
  fixes: [],
  notices: []
})

async function runReleaseNotes(version: string): Promise<{ status: 'ok' | 'error'; output: string }> {
  await mkdir(resolve('temp'), { recursive: true })
  const root = await mkdtemp(resolve('temp/release-notes-script-'))
  directories.push(root)
  await mkdir(join(root, 'build'))
  await mkdir(join(root, 'resources'))
  await copyFile(resolve('build/release-notes.cjs'), join(root, 'build', 'release-notes.cjs'))
  await writeFile(join(root, 'package.json'), JSON.stringify({ version }))
  await writeFile(join(root, 'resources', 'release-notes.json'), JSON.stringify({
    formatVersion: 1,
    releases: [
      { version: '0.19.0', releasedAt: '2026-12-10', notes: { 'zh-CN': notes('新功能'), 'en-US': notes('New feature') } },
      { version: '0.18.3', releasedAt: '2026-11-20', notes: { 'zh-CN': notes('旧功能'), 'en-US': notes('Old feature') } }
    ]
  }))
  try {
    execFileSync(process.execPath, [join(root, 'build', 'release-notes.cjs'), '--output', 'notes.md'], {
      cwd: root, stdio: 'pipe'
    })
    return { status: 'ok', output: await readFile(join(root, 'notes.md'), 'utf8') }
  } catch (error) {
    return { status: 'error', output: String((error as { stderr?: Buffer }).stderr ?? error) }
  }
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe('release notes script', () => {
  it('renders a stable release from its own entry without a candidate notice', async () => {
    const result = await runReleaseNotes('0.19.0')
    expect(result.status).toBe('ok')
    expect(result.output).toContain('# GoodBuddy 0.19.0 更新内容')
    expect(result.output).toContain('- 新功能')
    expect(result.output).not.toContain('测试版')
  })

  it('renders a release candidate from the stable entry it precedes', async () => {
    expect((await runReleaseNotes('0.19.0-rc.0')).status).toBe('ok')
    const result = await runReleaseNotes('0.19.0-rc.2')
    expect(result.status).toBe('ok')
    expect(result.output).toContain('# GoodBuddy 0.19.0-rc.2 更新内容')
    expect(result.output).toContain("# What's New in GoodBuddy 0.19.0-rc.2")
    expect(result.output).toContain('> 这是 GoodBuddy 0.19.0 的测试版')
    expect(result.output).toContain('> This is a release candidate of GoodBuddy 0.19.0')
    expect(result.output).toContain('- New feature')
    expect(result.output).not.toContain('旧功能')
  })

  it('rejects other prerelease forms and candidates without stable notes', async () => {
    for (const version of ['0.19.0-rc1', '0.19.0-beta.1', '0.19.0-rc.01']) {
      const result = await runReleaseNotes(version)
      expect(result.status, version).toBe('error')
      expect(result.output).toContain('must be x.y.z or a release candidate x.y.z-rc.N')
    }
    const missing = await runReleaseNotes('0.20.0-rc.1')
    expect(missing.status).toBe('error')
    expect(missing.output).toContain('expected exactly one entry for release version 0.20.0')
  })
})
