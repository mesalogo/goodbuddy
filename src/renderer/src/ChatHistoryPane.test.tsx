import { act, cleanup, fireEvent, render } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatHistoryPane } from './ChatHistoryPane'
import type { Message } from './ChatTimeline'
import type { Conversation } from './chat-conversation'
import { clearRowHeightCache, maxRenderedMessageCount, rowHeightsFor } from './chat-message-window'

vi.mock('./MarkdownRenderer', () => ({
  MarkdownRenderer: ({ children }: { children: string }) => <span>{children}</span>
}))

// --- A tiny fake layout: jsdom has none. ------------------------------------
// The scroll container is 400 px tall at viewport top 0. Children of the
// message list stack vertically: rows take their height from `rowHeights`
// (default 100), spacers their inline height, the "load earlier" button 30.
const viewport = 400
let rowHeights = new Map<string, number>()
let layoutEnabled = true

function chatOf(element: Element): HTMLElement | null {
  return element.closest<HTMLElement>('.chat')
}

function childHeight(child: HTMLElement): number {
  if (child.classList.contains('message-window-row')) {
    return rowHeights.get(child.dataset.messageId ?? '') ?? 100
  }
  if (child.classList.contains('message-window-spacer')) {
    return Number.parseFloat(child.style.height) || 0
  }
  if (child.classList.contains('load-earlier-messages')) return 30
  return 0
}

function contentHeight(chat: HTMLElement): number {
  const list = chat.querySelector<HTMLElement>('.message-list')
  return list ? [...list.children].reduce((sum, child) => sum + childHeight(child as HTMLElement), 0) : 0
}

function rect(top: number, height: number): DOMRect {
  return { top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect
}

function fakeRect(this: HTMLElement): DOMRect {
  if (!layoutEnabled) return rect(0, 0)
  if (this.classList.contains('chat')) return rect(0, viewport)
  const chat = chatOf(this)
  const list = chat?.querySelector<HTMLElement>('.message-list')
  if (!chat || !list) return rect(0, 0)
  const item = this.parentElement === list ? this : this.closest<HTMLElement>('.message-window-row')
  if (!item || item.parentElement !== list) return rect(0, 0)
  let offset = 0
  for (const child of list.children) {
    if (child === item) break
    offset += childHeight(child as HTMLElement)
  }
  return rect(offset - chat.scrollTop, childHeight(item))
}

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = []
  readonly observed = new Set<Element>()
  constructor(private readonly callback: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this)
  }
  observe(element: Element): void { this.observed.add(element) }
  unobserve(element: Element): void { this.observed.delete(element) }
  disconnect(): void { this.observed.clear() }
  /** Delivers entries for the observed elements matching `filter`. */
  fire(filter: (element: Element) => boolean = () => true): void {
    const entries = [...this.observed].filter(filter).map((target) => ({ target }) as ResizeObserverEntry)
    this.callback(entries, this as unknown as ResizeObserver)
  }
}

function latestObserver(): FakeResizeObserver {
  const observer = FakeResizeObserver.instances.at(-1)
  if (!observer) throw new Error('Missing ResizeObserver')
  return observer
}

function installScrollContainer(chat: HTMLElement): void {
  let scrollTop = 0
  const max = (): number => Math.max(0, contentHeight(chat) - viewport)
  Object.defineProperties(chat, {
    clientHeight: { configurable: true, get: () => viewport },
    scrollHeight: { configurable: true, get: () => contentHeight(chat) },
    scrollTop: {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => { scrollTop = Math.min(Math.max(0, value), max()) }
    }
  })
  chat.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
    if (typeof options === 'object' && options.top !== undefined) chat.scrollTop = options.top
  }) as typeof chat.scrollTo
}

// Rows are measured, then the pane re-lays out with the real heights.
function measure(): void {
  act(() => latestObserver().fire())
}

function makeMessages(count: number, prefix = 'm'): Message[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}${index}`,
    role: index % 2 === 0 ? 'user' : 'assistant',
    content: `message ${index}`,
    createdAt: 1_775_000_000_000 + index,
    state: 'complete'
  }))
}

function conversationOf(messages: Message[], id = 'conversation-1'): Conversation {
  return { id, title: 'Long', updatedAt: 1, messages } as unknown as Conversation
}

type PaneProps = ComponentProps<typeof ChatHistoryPane>

function baseProps(messages: Message[], overrides: Partial<PaneProps> = {}): PaneProps {
  return {
    active: true,
    artifactById: new Map(),
    conversation: conversationOf(messages),
    conversationHtmlRenderingEnabled: false,
    locale: 'zh-CN',
    onCopyMessage: vi.fn(async () => true),
    onDownloadImage: vi.fn(),
    onEditImage: vi.fn(),
    onOpenCitationContext: vi.fn(async () => undefined),
    onOpenCitationSource: vi.fn(async () => undefined),
    onOpenImage: vi.fn(),
    onOpenImageModelSettings: vi.fn(),
    onReselectImageSources: vi.fn(),
    onRespondQuestion: vi.fn(async () => undefined),
    onRetry: vi.fn(),
    onSetInput: vi.fn(),
    onVisibleMessageCountChange: vi.fn(),
    quickActions: [],
    visibleMessageCount: messages.length,
    ...overrides
  }
}

function setup(messages: Message[], overrides: Partial<PaneProps> = {}) {
  // The scroll container exists only after the first render, so install the
  // fake geometry right after mounting and lay out once more.
  const props = baseProps(messages, overrides)
  const view = render(<ChatHistoryPane {...props} />)
  const chat = view.container.querySelector<HTMLElement>('.chat')!
  installScrollContainer(chat)
  return { ...view, chat, props }
}

function frame(): Promise<void> {
  return act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
}

function renderedIds(container: HTMLElement): string[] {
  return [...container.querySelectorAll<HTMLElement>('.message-window-row')].map((row) => row.dataset.messageId ?? '')
}

function rowTop(container: HTMLElement, id: string): number {
  return container.querySelector<HTMLElement>(`[data-message-id="${id}"]`)!.getBoundingClientRect().top
}

beforeEach(() => {
  rowHeights = new Map()
  layoutEnabled = true
  clearRowHeightCache()
  FakeResizeObserver.instances = []
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(fakeRect)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('ChatHistoryPane scrollbar minimap setting', () => {
  it('replaces the native scrollbar only while the minimap is enabled', () => {
    const messages = makeMessages(5)
    const { container, rerender, props } = setup(messages)
    const pane = container.querySelector<HTMLElement>('.chat-history-pane')!
    expect(pane).toHaveAttribute('data-minimap', 'true')
    expect(container.querySelector('.chat-minimap')).not.toBeNull()
    rerender(<ChatHistoryPane {...props} chatMinimapEnabled={false} />)
    expect(pane).not.toHaveAttribute('data-minimap')
    expect(container.querySelector('.chat-minimap')).toBeNull()
  })
})

describe('ChatHistoryPane windowing', () => {
  it('restores disclosures after eviction by more than eight row interactions with bounded DOM', async () => {
    const messages = makeMessages(2_000).map(message => ({ ...message, role: 'assistant' as const, reasoning: 'Reasoning' }))
    const tool = { callId: 'read', name: 'read', summary: 'Read file', state: 'completed' as const, input: '{"path":"file"}', output: 'File contents' }
    Object.assign(messages[0]!, { tools: [tool], subagents: [{ childTaskId: 'child', expertId: 'expert', expertName: 'Expert',
      routingMode: 'native', state: 'completed', progress: [{ id: 'child-tool', type: 'tool', tool }] }] })
    const { container, chat } = setup(messages)
    measure()
    const visit = async (index: number) => {
      act(() => { chat.scrollTop = index * 100; fireEvent.scroll(chat) })
      await frame()
      measure()
    }
    const disclosure = (index: number) => container.querySelector<HTMLDetailsElement>(`[data-message-id="m${index}"] details`)!
    await visit(0)
    const original = disclosure(0)
    act(() => { original.open = true; fireEvent(original, new Event('toggle')) })
    const toggle = (selector: string, open: boolean) => {
      const element = container.querySelector<HTMLDetailsElement>(`[data-message-id="m0"] ${selector}`)!
      act(() => { element.open = open; fireEvent(element, new Event('toggle')) })
    }
    toggle('.subagent-status-card', true)
    toggle('.subagent-status-card .tool-execution', true)
    toggle('.subagent-status-card .tool-execution__input', true)
    // Collapsing a subagent unmounts its children even before row eviction.
    toggle('.subagent-status-card', false)
    toggle('.subagent-status-card', true)
    expect(container.querySelector<HTMLDetailsElement>('.subagent-status-card .tool-execution__input')!.open).toBe(true)
    for (let index = 1; index <= 12; index++) {
      await visit(index * 100)
      const details = disclosure(index * 100)
      act(() => { details.open = true; fireEvent(details, new Event('toggle')) })
      expect(renderedIds(container).length).toBeLessThanOrEqual(maxRenderedMessageCount + 8)
    }
    expect(original.isConnected).toBe(false)
    await visit(0)
    expect(disclosure(0)).not.toBe(original)
    expect(disclosure(0).open).toBe(true)
    expect(container.querySelector<HTMLDetailsElement>('[data-message-id="m0"] .subagent-status-card')!.open).toBe(true)
    expect(container.querySelector<HTMLDetailsElement>('[data-message-id="m0"] .subagent-status-card .tool-execution__input')!.open).toBe(true)
    // The parent and child deliberately share a tool call ID, but not state.
    expect([...container.querySelectorAll<HTMLDetailsElement>('[data-message-id="m0"] .tool-execution')]
      .find(element => !element.closest('.subagent-status-card'))!.open).toBe(false)
    act(() => { disclosure(0).open = false; fireEvent(disclosure(0), new Event('toggle')) })
    await visit(1500)
    await visit(0)
    expect(disclosure(0).open).toBe(false)
  })

  it.each(['legacy', 'blocks'] as const)('preserves %s streaming reasoning defaults and manual choices through eviction and completion', async representation => {
    const messages = makeMessages(2_000).map(message => ({ ...message, role: 'assistant' as const, reasoning: 'Reasoning' }))
    messages[0] = { ...messages[0]!, state: 'streaming' }
    if (representation === 'blocks') Object.assign(messages[0]!, { blocks: [{ id: 'reason', type: 'reasoning', content: 'Reasoning' }] })
    const { container, chat, props, rerender } = setup(messages)
    measure()
    const visit = async (index: number) => {
      act(() => { chat.scrollTop = index * 100; fireEvent.scroll(chat) })
      await frame(); measure()
    }
    const details = () => container.querySelector<HTMLDetailsElement>('[data-message-id="m0"] .message-reasoning')!
    await visit(0)
    expect(details().open).toBe(true)
    act(() => { details().open = false; fireEvent(details(), new Event('toggle')) })
    for (let index = 1; index <= 10; index++) {
      await visit(index * 100)
      const other = container.querySelector<HTMLDetailsElement>(`[data-message-id="m${index * 100}"] details`)!
      act(() => { other.open = true; fireEvent(other, new Event('toggle')) })
    }
    expect(details()).toBeNull()
    await visit(0)
    expect(details().open).toBe(false)
    act(() => { details().open = true; fireEvent(details(), new Event('toggle')) })
    for (let index = 1; index <= 10; index++) {
      await visit(index * 100)
      const other = container.querySelector<HTMLDetailsElement>(`[data-message-id="m${index * 100}"] details`)!
      act(() => { other.open = true; fireEvent(other, new Event('toggle')) })
    }
    expect(details()).toBeNull()
    // Completion keeps the existing auto-close semantics rather than restoring
    // the streaming expansion on the next mount.
    const completed = messages.map((message, index) => index === 0 ? { ...message, state: 'complete' as const } : message)
    rerender(<ChatHistoryPane {...props} conversation={conversationOf(completed)} />)
    await visit(0)
    expect(details().open).toBe(false)
  })

  it('keeps the DOM bounded for a 2,000-message conversation at any scroll position', async () => {
    const messages = makeMessages(2_000)
    const { container, chat } = setup(messages)
    measure()
    const atBottom = container.querySelectorAll('.message').length
    expect(atBottom).toBeGreaterThan(0)
    expect(atBottom).toBeLessThanOrEqual(maxRenderedMessageCount)
    expect(renderedIds(container).at(-1)).toBe('m1999')
    // The spacer stands in for the rest, so the full history is scrollable.
    expect(chat.scrollHeight).toBeGreaterThanOrEqual(2_000 * 100)

    for (const scrollTop of [100_000, 0, 150_000]) {
      act(() => {
        chat.scrollTop = scrollTop
        fireEvent.scroll(chat)
      })
      await frame()
      measure()
      const count = container.querySelectorAll('.message').length
      expect(count).toBeLessThanOrEqual(maxRenderedMessageCount + 1)
      const visible = renderedIds(container).filter((id) => {
        const top = rowTop(container, id)
        return top < viewport && top + 100 > 0
      })
      expect(visible.length).toBeGreaterThan(0)
    }
    expect(renderedIds(container)).toContain('m1500')
  })

  it('does not observe or measure rows while the pane is hidden', () => {
    const messages = makeMessages(200)
    const props = baseProps(messages, { active: false })
    const { container } = render(<ChatHistoryPane {...props} />)
    expect(FakeResizeObserver.instances).toHaveLength(0)
    expect(container.querySelectorAll('.message').length).toBeLessThanOrEqual(maxRenderedMessageCount)
  })

  it('follows a growing streaming reply once per frame while pinned', async () => {
    const messages = makeMessages(300)
    const { chat, container, rerender, props } = setup(messages)
    measure()
    await frame()
    act(() => { chat.scrollTop = chat.scrollHeight; fireEvent.scroll(chat) })
    const scrollTo = vi.mocked(chat.scrollTo)
    scrollTo.mockClear()
    let streaming = [...messages, { id: 'reply', role: 'assistant', content: 'a', createdAt: 2, state: 'streaming' } as Message]
    for (const chunk of [' b', ' c', ' d']) {
      const last = streaming.at(-1)!
      streaming = [...streaming.slice(0, -1), { ...last, content: last.content + chunk }]
      rowHeights.set('reply', (rowHeights.get('reply') ?? 100) + 120)
      rerender(<ChatHistoryPane {...props} conversation={conversationOf(streaming)} visibleMessageCount={streaming.length} />)
    }
    await frame()
    expect(scrollTo.mock.calls.length).toBeLessThanOrEqual(2)
    expect(scrollTo).toHaveBeenLastCalledWith({ top: chat.scrollHeight, behavior: 'auto' })
    expect(chat.scrollTop + viewport).toBe(chat.scrollHeight)
    expect(renderedIds(container).at(-1)).toBe('reply')

    // The last row keeps growing (layout settles): still pinned.
    rowHeights.set('reply', 900)
    act(() => latestObserver().fire((element) => (element as HTMLElement).dataset?.messageId === 'reply'))
    expect(chat.scrollTop + viewport).toBe(chat.scrollHeight)
  })

  it('keeps the reader in place while rows above change height or mount', async () => {
    const messages = makeMessages(2_000)
    const { chat, container } = setup(messages)
    measure()
    act(() => { chat.scrollTop = 120_050; fireEvent.scroll(chat) })
    await frame()
    measure()
    const anchorId = renderedIds(container).find((id) => rowTop(container, id) + 100 > 0)!
    const before = rowTop(container, anchorId)

    // A row above the anchor (rendered overscan) grows, e.g. an image loads.
    const above = renderedIds(container)[0]!
    expect(above).not.toBe(anchorId)
    rowHeights.set(above, 400)
    act(() => latestObserver().fire((element) => (element as HTMLElement).dataset?.messageId === above))
    expect(rowTop(container, anchorId)).toBe(before)

    // Scrolling up mounts new rows above with measured heights that differ
    // from the estimate; what the reader sees does not jump.
    for (let index = 0; index < 2_000; index += 1) {
      if (index % 3 === 0) rowHeights.set(`m${index}`, 250)
    }
    act(() => { chat.scrollTop -= 3_000; fireEvent.scroll(chat) })
    await frame()
    const anchorAfterScroll = renderedIds(container).find((id) => rowTop(container, id) + (rowHeights.get(id) ?? 100) > 0)!
    const topAfterScroll = rowTop(container, anchorAfterScroll)
    measure()
    expect(rowTop(container, anchorAfterScroll)).toBe(topAfterScroll)
  })

  it('keeps the reader in place when leaving the bottom before rows were first measured', async () => {
    const messages = makeMessages(2)
    // Taller than the 160 px estimate, as a message with attachments is.
    rowHeights.set('m0', 778)
    rowHeights.set('m1', 651)
    const { chat, container } = setup(messages)
    // The reader scrolls up before the resize observer's first report.
    act(() => { chat.scrollTop = 490; fireEvent.scroll(chat) })
    const before = rowTop(container, 'm1')
    await frame()
    measure()
    expect(chat.scrollTop).toBe(490)
    expect(rowTop(container, 'm1')).toBe(before)
  })

  it('keeps the reader in place when earlier messages are revealed', () => {
    const messages = makeMessages(161)
    const onVisibleMessageCountChange = vi.fn()
    const { chat, container, rerender, props } = setup(messages, { visibleMessageCount: 80, onVisibleMessageCountChange })
    measure()
    act(() => { chat.scrollTop = 5_000; fireEvent.scroll(chat) })
    measure()
    const anchorId = renderedIds(container).find((id) => rowTop(container, id) + 100 > 0)!
    const before = rowTop(container, anchorId)
    fireEvent.click(container.querySelector('.load-earlier-messages')!)
    expect(onVisibleMessageCountChange).toHaveBeenCalledWith('conversation-1', 160)
    rerender(<ChatHistoryPane {...props} visibleMessageCount={160} />)
    measure()
    expect(rowTop(container, anchorId)).toBe(before)
    expect(container.querySelector('.load-earlier-messages')).toHaveTextContent('1')

    fireEvent.click(container.querySelector('.load-earlier-messages')!)
    rerender(<ChatHistoryPane {...props} visibleMessageCount={240} />)
    expect(container.querySelector('.load-earlier-messages')).toBeNull()
    // Focus moves to the first message, which is mounted for that.
    expect(container.querySelector('[data-message-id="m0"] article')).toHaveFocus()
    expect(container.querySelectorAll('.message').length).toBeLessThanOrEqual(maxRenderedMessageCount + 1)
  })

  it('renders an off-screen note target on demand, then scrolls to it', async () => {
    const messages = makeMessages(2_000)
    const scrollIntoView = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView })
    const { container, rerender, props } = setup(messages, { visibleMessageCount: 80 })
    measure()
    expect(renderedIds(container)).not.toContain('m42')
    rerender(
      <ChatHistoryPane
        {...props}
        noteMessageNavigation={{ conversationId: 'conversation-1', messageId: 'm42', requestId: 1 }}
      />
    )
    expect(renderedIds(container)).toContain('m42')
    await frame()
    const target = container.querySelector<HTMLElement>('[data-message-id="m42"] article')!
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
    expect(scrollIntoView.mock.contexts.at(-1)).toBe(target)
    expect(target).toHaveFocus()
    expect(container.querySelectorAll('.message').length).toBeLessThanOrEqual(maxRenderedMessageCount + 1)
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
  })

  it('focuses each committed navigation target before queued scroll frames run', () => {
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const scrollIntoView = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView })
    try {
      const { chat, container, rerender, props } = setup(makeMessages(2_000), { visibleMessageCount: 80 })
      for (const [requestId, messageId] of [[1, 'm42'], [2, 'm84']] as const) {
        fireEvent.scroll(chat)
        rerender(<ChatHistoryPane {...props} noteMessageNavigation={{ conversationId: 'conversation-1', messageId, requestId }} />)
        measure()
        const target = container.querySelector<HTMLElement>(`[data-message-id="${messageId}"] article`)!
        expect(target).toHaveFocus()
        expect(scrollIntoView.mock.contexts.at(-1)).toBe(target)
      }
      expect(scrollIntoView).toHaveBeenCalledTimes(2)
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
    }
  })

  it('restores the reader position across hide/show and in another pane', async () => {
    const messages = makeMessages(2_000)
    const { chat, container, rerender, props, unmount } = setup(messages)
    measure()
    act(() => { chat.scrollTop = 80_000; fireEvent.scroll(chat) })
    await frame()
    measure()
    act(() => { chat.scrollTop += 10; fireEvent.scroll(chat) })
    await frame()
    const scrollTop = chat.scrollTop
    const anchorId = renderedIds(container).find((id) => rowTop(container, id) + 100 > 0)!
    const anchorTop = rowTop(container, anchorId)

    rerender(<ChatHistoryPane {...props} active={false} />)
    // Browsers may drop scrollTop of a hidden pane.
    layoutEnabled = false
    chat.scrollTop = 0
    layoutEnabled = true
    rerender(<ChatHistoryPane {...props} active />)
    expect(chat.scrollTop).toBe(scrollTop)
    expect(rowTop(container, anchorId)).toBe(anchorTop)

    // The view panel mounts its pane before this one is gone, so the position is known at any time.
    expect(rowHeightsFor('conversation-1').scroll).toMatchObject({ pinnedToBottom: false, scrollTop, anchorMessageId: anchorId })
    unmount()

    const remounted = render(<ChatHistoryPane {...baseProps(messages)} />)
    expect(renderedIds(remounted.container)).toContain(anchorId)
    expect(remounted.container.querySelectorAll('.message').length).toBeLessThanOrEqual(maxRenderedMessageCount)
  })

  it('returns to the bottom when the user sends a message', async () => {
    const messages = makeMessages(500)
    const { chat, container, rerender, props } = setup(messages)
    measure()
    act(() => { chat.scrollTop = 1_000; fireEvent.scroll(chat) })
    measure()
    expect(container.querySelector('.chat-scroll-to-bottom')).not.toBeNull()
    const next = [...messages, { id: 'sent', role: 'user', content: 'new', createdAt: 3, state: 'complete' } as Message]
    rerender(<ChatHistoryPane {...props} conversation={conversationOf(next)} visibleMessageCount={next.length} />)
    await frame()
    expect(renderedIds(container).at(-1)).toBe('sent')
    expect(chat.scrollTop + viewport).toBe(chat.scrollHeight)
  })

  // UX parity with the fully mounted list: rows holding user state survive
  // scrolling away and back.
  it('keeps rows with an open details element, a pending question or a selection mounted', async () => {
    const messages = makeMessages(2_000)
    messages[1_991] = {
      ...messages[1_991]!,
      approval: { id: 'approval-1', title: 'Run', description: 'Run a tool' }
    }
    messages[1_993] = {
      ...messages[1_993]!,
      reasoning: 'thinking',
      blocks: [{ id: 'r1', type: 'reasoning', content: 'thinking' }, { id: 't1', type: 'text', content: 'answer' }]
    } as Message
    const { chat, container } = setup(messages)
    measure()
    const details = container.querySelector<HTMLDetailsElement>('[data-message-id="m1993"] details')!
    act(() => {
      details.open = true
      details.dispatchEvent(new Event('toggle'))
    })
    const selected = container.querySelector<HTMLElement>('[data-message-id="m1995"] .message')!
    act(() => {
      const range = document.createRange()
      range.selectNodeContents(selected)
      const selection = document.getSelection()!
      selection.removeAllRanges()
      selection.addRange(range)
      document.dispatchEvent(new Event('selectionchange'))
    })

    act(() => { chat.scrollTop = 0; fireEvent.scroll(chat) })
    await frame()
    measure()
    const ids = renderedIds(container)
    expect(ids).toContain('m0')
    expect(ids).toEqual(expect.arrayContaining(['m1991', 'm1993', 'm1995']))
    // The very same element, so its open state is intact.
    expect(container.querySelector('[data-message-id="m1993"] details')).toBe(details)
    expect(details.open).toBe(true)
    expect(ids).not.toContain('m1500')
    document.getSelection()?.removeAllRanges()
  })

  it('follows a moving bottom when output grows before the queued scroll event', async () => {
    const { chat, container } = setup(makeMessages(6))
    measure()
    act(() => { chat.scrollTop = 0; fireEvent.scroll(chat) })
    await frame()
    expect(container.querySelector('.chat-scroll-to-bottom')).not.toBeNull()
    chat.scrollTop = chat.scrollHeight
    for (const height of [350, 600]) {
      rowHeights.set('m5', height)
      fireEvent.scroll(chat)
      measure()
      await frame()
      expect(chat.scrollTop + viewport).toBe(chat.scrollHeight)
      expect(container.querySelector('.chat-scroll-to-bottom')).toBeNull()
    }
    chat.scrollTop -= 200
    const reading = chat.scrollTop
    rowHeights.set('m5', 900)
    fireEvent.scroll(chat)
    measure()
    await frame()
    expect(chat.scrollTop).toBe(reading)
  })

  it('pins when a glide reaches its original destination after output grows', () => {
    const { chat, container } = setup(makeMessages(6))
    measure()
    chat.scrollTop = 0
    fireEvent.scroll(chat)
    fireEvent.click(container.querySelector('.chat-scroll-to-bottom')!)
    rowHeights.set('m5', 500)
    measure()
    fireEvent.scroll(chat)
    fireEvent(chat, new Event('scrollend'))
    expect(chat.scrollTop + viewport).toBe(chat.scrollHeight)
  })

  it('glides to the bottom without instant scroll writes, then pins', async () => {
    const messages = makeMessages(500)
    const { chat, container } = setup(messages)
    measure()
    act(() => { chat.scrollTop = 1_000; fireEvent.scroll(chat) })
    await frame()
    measure()
    const scrollTo = vi.mocked(chat.scrollTo)
    // A smooth scroll the browser animates: record the call, move nothing yet.
    scrollTo.mockImplementation(() => undefined)
    scrollTo.mockClear()
    fireEvent.click(container.querySelector('.chat-scroll-to-bottom')!)
    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(scrollTo.mock.calls[0]![0]).toMatchObject({ behavior: 'smooth' })
    // Mid-glide frames, resizes and re-windowing must not write scrollTop.
    const before = chat.scrollTop
    for (const step of [10_000, 30_000]) {
      act(() => {
        Object.getOwnPropertyDescriptor(chat, 'scrollTop')!.set!.call(chat, step)
        fireEvent.scroll(chat)
      })
      await frame()
      measure()
      expect(scrollTo.mock.calls.every(([options]) => (options as ScrollToOptions).behavior === 'smooth')).toBe(true)
    }
    expect(chat.scrollTop).not.toBe(before)
    expect(container.querySelector('.chat-scroll-to-bottom')).toBeNull()
    // Arriving at the bottom ends the glide and pins.
    act(() => {
      chat.scrollTop = chat.scrollHeight
      fireEvent.scroll(chat)
    })
    await frame()
    measure()
    expect(renderedIds(container).at(-1)).toBe('m499')
    expect(chat.scrollTop + viewport).toBe(chat.scrollHeight)
    expect(container.querySelector('.chat-scroll-to-bottom')).toBeNull()
  })

  it('keeps messageIndex-based props for windowed rows', () => {
    const messages = makeMessages(300)
    messages[299] = { ...messages[299]!, state: 'error', content: 'failed' }
    messages[298] = { ...messages[298]!, role: 'user', content: 'prompt' }
    const { container } = setup(messages)
    measure()
    expect(container.querySelector('[data-message-id="m299"]')).toHaveAttribute('data-message-index', '299')
    expect(container.querySelector('[data-message-id="m299"]')?.textContent).toContain('重新编辑')
  })
})
