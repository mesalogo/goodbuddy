import { describe, expect, it } from 'vitest'
import type { ConversationMessageBlock } from './assistant-contracts'
import { placeConversationCompressionBlock } from './conversation-compression-blocks'

const text = (id: string): ConversationMessageBlock => ({ id, type: 'text', content: id })

describe('placeConversationCompressionBlock', () => {
  it('adds the block after the output so far when a compression starts', () => {
    const blocks = placeConversationCompressionBlock([text('before')], 'agent-run', 'start')
    expect(blocks).toEqual([text('before'), { id: expect.any(String), type: 'compression', scope: 'agent-run' }])
  })

  it('moves the block of the same scope to the latest compression', () => {
    const first = placeConversationCompressionBlock([text('a')], 'agent-run', 'start')!
    const moved = placeConversationCompressionBlock([...first, text('b')], 'agent-run', 'start')!
    expect(moved.map(block => block.type)).toEqual(['text', 'text', 'compression'])
    expect(moved.at(-1)!.id).toBe(first.at(-1)!.id)
  })

  it('keeps the block where the compression started when it settles', () => {
    const started = [...placeConversationCompressionBlock([text('a')], 'conversation', 'start')!, text('b')]
    expect(placeConversationCompressionBlock(started, 'conversation', 'settle')).toBe(started)
    expect(placeConversationCompressionBlock([text('a')], 'conversation', 'settle')!.map(block => block.type))
      .toEqual(['text', 'compression'])
  })

  it('keeps one block per scope and leaves messages without blocks alone', () => {
    const both = placeConversationCompressionBlock(
      placeConversationCompressionBlock([], 'agent-run', 'start'), 'conversation', 'start')!
    expect(both.map(block => block.type === 'compression' && block.scope)).toEqual(['agent-run', 'conversation'])
    expect(placeConversationCompressionBlock(undefined, 'conversation', 'start')).toBeUndefined()
  })
})
