import { describe, expect, it } from 'vitest'
import { SpeakableTextSplitter } from './speakable-text'

function read(answer: string, chunkLength = answer.length): string[] {
  const splitter = new SpeakableTextSplitter()
  const pieces = []
  for (let index = 0; index < answer.length; index += chunkLength) {
    pieces.push(...splitter.push(answer.slice(index, index + chunkLength)))
  }
  return [...pieces, ...splitter.flush()].map((piece) => piece.text)
}

describe('SpeakableTextSplitter', () => {
  it('releases a sentence as soon as it is complete', () => {
    const splitter = new SpeakableTextSplitter()
    expect(splitter.push('已经找到原')).toEqual([])
    expect(splitter.push('因了。接下来')).toEqual([{ text: '已经找到原因了。', end: 8 }])
    expect(splitter.flush()).toEqual([{ text: '接下来', end: 11 }])
  })

  it.each([1, 3, 1000])('reads prose but not code, tables or markup in chunks of %d', (chunkLength) => {
    const answer = [
      '## 结论',
      '- **已修复** `ipc.ts` 的问题，版本 3.5 可用！',
      '```ts',
      'const secret = "不要读。"',
      '```',
      '| 列 | 值 |',
      '| --- | --- |',
      '详见[文档](https://example.com/a.b?c=1)。😀',
      'It works. Really?'
    ].join('\n')
    expect(read(answer, chunkLength)).toEqual([
      '结论',
      '已修复 ipc.ts 的问题，版本 3.5 可用！',
      '详见文档。',
      'It works.',
      'Really?'
    ])
  })

  it('cuts a very long sentence at a comma', () => {
    const pieces = read(`${'很'.repeat(110)}，${'长'.repeat(20)}。`)
    expect(pieces).toEqual([`${'很'.repeat(110)}，`, `${'长'.repeat(20)}。`])
  })
})
