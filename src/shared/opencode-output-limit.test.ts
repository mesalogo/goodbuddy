import { describe, expect, it } from 'vitest'
import { createOpenCodeOutputLimitTracker } from './opencode-output-limit'

const message = (id: string, extra: Record<string, unknown> = {}, sessionID = 'session') => ({
  type: 'message.updated', properties: { info: { id, sessionID, role: 'assistant', ...extra } }
})
const tool = (messageID: string, callID: string, status: string, metadata?: Record<string, unknown>) => ({
  type: 'message.part.updated',
  properties: { part: { sessionID: 'session', messageID, type: 'tool', callID, state: { status, metadata } } }
})
const interrupted = { interrupted: true }

function take(...events: Array<{ type: string; properties: unknown }>): string[] {
  const tracker = createOpenCodeOutputLimitTracker('session')
  for (const event of events) tracker.update(event)
  return tracker.take()
}

describe('OpenCode output limit tracker', () => {
  it('reports a tool call whose arguments were cut off, once', () => {
    const tracker = createOpenCodeOutputLimitTracker('session')
    for (const event of [message('m1'), tool('m1', 'call', 'pending'), message('m1', { finish: 'length' }),
      tool('m1', 'call', 'error', interrupted), message('m1', { finish: 'length' })]) tracker.update(event)
    expect(tracker.take()).toEqual(['call'])
    tracker.update(message('m1', { finish: 'length' }))
    expect(tracker.take()).toEqual([])
  })

  it('ignores a tool that had already started', () => {
    expect(take(message('m1'), tool('m1', 'call', 'pending'), tool('m1', 'call', 'running'),
      tool('m1', 'call', 'error', interrupted), message('m1', { finish: 'length' }))).toEqual([])
  })

  it('ignores a reply in which another tool already ran', () => {
    expect(take(message('m1'), tool('m1', 'done', 'completed'), tool('m1', 'cut', 'pending'),
      tool('m1', 'cut', 'error', interrupted), message('m1', { finish: 'length' }))).toEqual([])
  })

  it('ignores aborted Sessions, other finish reasons and ordinary tool errors', () => {
    const cut = [message('m1'), tool('m1', 'call', 'pending'), tool('m1', 'call', 'error', interrupted)]
    expect(take(...cut, message('m1', { error: { name: 'MessageAbortedError' } }))).toEqual([])
    expect(take(...cut, message('m1', { finish: 'length', error: { name: 'MessageAbortedError' } }))).toEqual([])
    expect(take(...cut, message('m1', { finish: 'stop' }))).toEqual([])
    expect(take(message('m1'), tool('m1', 'call', 'error'), message('m1', { finish: 'length' }))).toEqual([])
  })

  it('only considers the latest reply of its own Session', () => {
    const cut = [message('m1'), tool('m1', 'call', 'pending'), tool('m1', 'call', 'error', interrupted),
      message('m1', { finish: 'length' })]
    expect(take(...cut, message('m2', { finish: 'stop' }))).toEqual([])
    expect(take(...cut, message('child', { finish: 'stop' }, 'other'))).toEqual(['call'])
  })
})
