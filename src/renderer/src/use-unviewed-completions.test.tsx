import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { unviewedOutcomesStorageKey, useUnviewedCompletions } from './use-unviewed-completions'

afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear() })

describe('useUnviewedCompletions', () => {
  const task = { id: 'task', conversationId: 'chat', status: 'running' }

  it('baselines history, ignores child work, and does not restore acknowledged completions on refresh', () => {
    const history = { ...task, status: 'completed' }
    const initialProps: {
      tasks: (typeof task & { parentTaskId?: string })[]; viewed?: string
    } = { tasks: [history] }
    const { result, rerender } = renderHook(({ tasks, viewed }) =>
      useUnviewedCompletions(tasks, viewed), { initialProps })
    expect(result.current.completedConversationIds.size).toBe(0)
    rerender({ tasks: [task, { ...task, id: 'child', parentTaskId: 'task' }] })
    rerender({ tasks: [task, { ...history, id: 'child', parentTaskId: 'task' }] })
    expect(result.current.completedConversationIds.size).toBe(0)
    rerender({ tasks: [history] })
    expect(result.current.completedConversationIds.has('chat')).toBe(true)
    rerender({ tasks: [history], viewed: 'chat' })
    expect(result.current.completedConversationIds.size).toBe(0)
    rerender({ tasks: [{ ...history }] })
    expect(result.current.completedConversationIds.size).toBe(0)
    rerender({ tasks: [task] })
    rerender({ tasks: [history] })
    expect(result.current.completedConversationIds.has('chat')).toBe(true)
  })

  it('retains completion in a hidden window until the selected chat becomes visible', () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    const tasks: typeof task[] = []
    const { result } = renderHook(() => useUnviewedCompletions(tasks, 'chat'))
    act(() => result.current.markConversationCompleted('chat'))
    expect(result.current.completedConversationIds.has('chat')).toBe(true)
    visibility.mockReturnValue('visible')
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    expect(result.current.completedConversationIds.size).toBe(0)
  })

  it('clears an old completion before a new local run and ignores failed task transitions', () => {
    const { result, rerender } = renderHook(({ tasks }) => useUnviewedCompletions(tasks), {
      initialProps: { tasks: [task] }
    })
    act(() => result.current.markConversationCompleted('chat'))
    act(() => result.current.clearConversationCompleted('chat'))
    rerender({ tasks: [{ ...task, status: 'failed' }] })
    expect(result.current.completedConversationIds.size).toBe(0)
  })

  it('tells failed and interrupted runs from completed ones, but not a run stopped on purpose', () => {
    const { result, rerender } = renderHook(({ tasks }) => useUnviewedCompletions(tasks), {
      initialProps: { tasks: [task] }
    })
    for (const status of ['failed', 'interrupted']) {
      rerender({ tasks: [{ ...task, status }] })
      expect([...result.current.failedConversationIds]).toEqual(['chat'])
      expect(result.current.completedConversationIds.size).toBe(0)
      rerender({ tasks: [task] })
      expect(result.current.failedConversationIds.size).toBe(0)
    }
    rerender({ tasks: [{ ...task, status: 'cancelled' }] })
    expect(result.current.failedConversationIds.size).toBe(0)
  })

  it('keeps the marks across a restart until the conversation is viewed or runs again', () => {
    const none: typeof task[] = []
    const other = { ...task, id: 'other', conversationId: 'other' }
    const first = renderHook(({ tasks }) => useUnviewedCompletions(tasks), { initialProps: { tasks: [task, other] } })
    first.rerender({ tasks: [{ ...task, status: 'completed' }, { ...other, status: 'failed' }] })
    first.unmount()

    const initialProps: { tasks: typeof task[]; viewed?: string } = { tasks: none }
    const second = renderHook(({ tasks, viewed }) => useUnviewedCompletions(tasks, viewed), { initialProps })
    // The task history arrives after the start.
    second.rerender({ tasks: [{ ...task, status: 'completed' }, { ...other, status: 'failed' }] })
    expect([...second.result.current.completedConversationIds]).toEqual(['chat'])
    expect([...second.result.current.failedConversationIds]).toEqual(['other'])
    second.rerender({ tasks: [{ ...other, id: 'again' }], viewed: 'chat' })
    second.unmount()

    const third = renderHook(() => useUnviewedCompletions(none))
    expect(third.result.current.completedConversationIds.size).toBe(0)
    expect(third.result.current.failedConversationIds.size).toBe(0)
  })

  it.each(['{', 'null', '{"chat":"unknown"}'])('starts without marks when %s is stored', stored => {
    localStorage.setItem(unviewedOutcomesStorageKey, stored)
    const none: typeof task[] = []
    const { result } = renderHook(() => useUnviewedCompletions(none))
    expect(result.current.completedConversationIds.size).toBe(0)
    expect(result.current.failedConversationIds.size).toBe(0)
  })
})
