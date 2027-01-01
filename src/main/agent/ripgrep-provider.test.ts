import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rgPath } from '@vscode/ripgrep'
import { expect, it } from 'vitest'
import { ModelToolProvider } from './model-tool-provider'

it('returns complete native rg output through the production provider', async () => {
  const root = await mkdtemp(join(tmpdir(), 'goodbuddy-rg-provider-'))
  const provider = new ModelToolProvider(root, [], undefined, undefined, false, {
    ripgrepExecutablePath: rgPath
  })
  const context = { conversationId: 'rg-full', runtimeTarget: 'model' as const }
  const signal = new AbortController().signal
  try {
    const text = 'target 你好\\"'.repeat(30_000) + 'tail\n'
    await writeFile(join(root, 'large.txt'), text)
    const tools = await provider.listTools(context, signal)
    expect(tools).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'workspace_rg', inputSchema: expect.objectContaining({ required: ['args'] }) })
    ]))
    expect(tools.some(tool => tool.name === 'output_read')).toBe(false)
    const result = await provider.callTool('workspace_rg', { args: ['--no-line-number', 'target', 'large.txt'] }, signal, context)
    const part = result.parts[0]!
    if (part.type !== 'text') throw new Error('Expected text')
    expect(JSON.parse(part.text)).toMatchObject({ exitCode: 0, stdout: text })
  } finally {
    await provider.dispose()
    await rm(root, { recursive: true, force: true })
  }
})
