import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssistantProject } from '../../shared/assistant-contracts'
import type { Conversation } from './chat-conversation'
import { ConversationSidebar, type ConversationListRowHandlers } from './ConversationSidebar'
import { createConversationStores, type ConversationStore } from './conversation-store'
import { collapsedProjectsStorageKey } from './use-collapsed-projects'
import { conversationListWindowThreshold, maxRenderedConversationRows } from './use-conversation-list-window'

// --- A tiny fake layout: jsdom has none. ------------------------------------
// The list is 400 px tall at viewport top 0. Its children stack vertically:
// rows take their height from `rowHeights` (default 40), spacers their inline
// height.
const viewport = 400
let rowHeights = new Map<string, number>()
const scrollTops = new WeakMap<Element, number>()

function childHeight(child: HTMLElement): number {
  const id = child.dataset.conversationWindowRow
  if (id) return rowHeights.get(id) ?? 40
  if (child.classList.contains('conversation-list__spacer')) return Number.parseFloat(child.style.height) || 0
  return 0
}

function contentHeight(list: HTMLElement): number {
  return [...list.children].reduce((sum, child) => sum + childHeight(child as HTMLElement), 0)
}

function rect(top: number, height: number): DOMRect {
  return { top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect
}

function listChildOf(element: HTMLElement, list: HTMLElement): HTMLElement | null {
  let item: HTMLElement | null = element
  while (item && item.parentElement !== list) item = item.parentElement
  return item
}

function fakeRect(this: HTMLElement): DOMRect {
  if (this.classList.contains('conversation-list')) return rect(0, viewport)
  const list = this.closest<HTMLElement>('.conversation-list')
  if (!list) return rect(0, 0)
  const item = listChildOf(this, list)
  if (!item) return rect(0, 0)
  let offset = 0
  for (const child of list.children) {
    if (child === item) break
    offset += childHeight(child as HTMLElement)
  }
  return rect(offset - list.scrollTop, childHeight(item))
}

const isList = (element: Element): boolean => element.classList.contains('conversation-list')

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = []
  readonly observed = new Set<Element>()
  constructor(private readonly callback: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this)
  }
  observe(element: Element): void { this.observed.add(element) }
  unobserve(element: Element): void { this.observed.delete(element) }
  disconnect(): void { this.observed.clear() }
  fire(): void {
    const entries = [...this.observed].map((target) => ({ target }) as ResizeObserverEntry)
    this.callback(entries, this as unknown as ResizeObserver)
  }
}

/** Delivers row measurements to the list's observer. */
function measure(): void {
  act(() => {
    for (const observer of FakeResizeObserver.instances) {
      if ([...observer.observed].some(isList)) observer.fire()
    }
  })
}

const descriptors = ['clientHeight', 'scrollHeight', 'scrollTop'] as const
const originalDescriptors = new Map<string, PropertyDescriptor | undefined>()

function installGeometry(): void {
  for (const name of descriptors) {
    originalDescriptors.set(name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name))
  }
  Object.defineProperties(HTMLElement.prototype, {
    clientHeight: { configurable: true, get(this: HTMLElement) { return isList(this) ? viewport : 0 } },
    scrollHeight: { configurable: true, get(this: HTMLElement) { return isList(this) ? contentHeight(this) : 0 } },
    scrollTop: {
      configurable: true,
      get(this: HTMLElement) { return scrollTops.get(this) ?? 0 },
      set(this: HTMLElement, value: number) {
        const max = isList(this) ? Math.max(0, contentHeight(this) - viewport) : 0
        scrollTops.set(this, Math.min(Math.max(0, value), max))
      },
    },
  })
}

function restoreGeometry(): void {
  for (const name of descriptors) {
    const original = originalDescriptors.get(name)
    if (original) Object.defineProperty(HTMLElement.prototype, name, original)
    else Reflect.deleteProperty(HTMLElement.prototype, name)
  }
}

// --- Fixtures ----------------------------------------------------------------

const title = (index: number): string => `Conversation ${String(index).padStart(4, '0')}`
const idOf = (index: number): string => `c${index}`

function makeConversations(count: number): Conversation[] {
  // Newest first: row i is conversation i.
  return Array.from({ length: count }, (_, index) => ({
    id: idOf(index), title: title(index), updatedAt: 1_000_000 - index, messages: [],
  }) as unknown as Conversation)
}

const handlers: ConversationListRowHandlers = {
  toggleTasks: vi.fn(), select: vi.fn(), toggleActions: vi.fn(), registerActionTrigger: vi.fn(),
  closeActions: vi.fn(), pin: vi.fn(), showInPanel: vi.fn(), openInWindow: vi.fn(), branch: vi.fn(), startRename: vi.fn(), copy: vi.fn(),
  exportConversation: vi.fn(), saveToNote: vi.fn(), cancelDelete: vi.fn(), confirmDelete: vi.fn(), requestDelete: vi.fn(),
  saveTitle: vi.fn(), cancelRename: vi.fn(), openTask: vi.fn(), viewAllTasks: vi.fn(),
}

type SidebarProps = ComponentProps<typeof ConversationSidebar>

function props(store: ConversationStore, overrides: Partial<SidebarProps> = {}): SidebarProps {
  return {
    store,
    activeId: '',
    activeProjectId: '',
    activeProjectKind: undefined,
    searchQuery: '',
    conversationStoreReady: false,
    loadError: undefined,
    locale: 'zh-CN',
    sidebarOpen: true,
    tasksByConversation: new Map(),
    expandedTaskConversationIds: new Set(),
    activityByConversationId: new Map(),
    activeConversationIds: new Set(),
    queuedConversationIds: new Set(),
    unreadConversationIds: new Set(),
    conversationActionsId: '',
    confirmingConversationId: '',
    deletingConversationId: '',
    renamingConversationId: '',
    branchingConversationId: '',
    pinningConversationId: '',
    noteCaptureEnabled: false,
    noteCaptureDisabled: false,
    assistantSchedules: [],
    selectedAssistantTaskId: undefined,
    actionsRef: { current: null },
    handlers,
    actions: { newConversation: vi.fn(), newProjectConversation: vi.fn(), clearSearch: vi.fn(), retryLoad: vi.fn(), notify: vi.fn() },
    ...overrides,
  }
}

function setup(count: number, overrides: Partial<SidebarProps> = {}) {
  const store = createConversationStores(makeConversations(count), { flushIntervalMs: 1_000 }).conversations
  const view = render(<ConversationSidebar {...props(store, overrides)} />)
  const list = view.container.querySelector<HTMLElement>('.conversation-list')!
  measure()
  const update = (next: Partial<SidebarProps>): void => {
    view.rerender(<ConversationSidebar {...props(store, { ...overrides, ...next })} />)
  }
  return { ...view, list, store, update }
}

function renderedIds(list: HTMLElement): string[] {
  return [...list.querySelectorAll<HTMLElement>('[data-conversation-window-row]')]
    .map((row) => row.dataset.conversationWindowRow ?? '')
}

function scrollList(list: HTMLElement, top: number): void {
  act(() => {
    list.scrollTop = top
    fireEvent.scroll(list)
  })
  measure()
}

/** Rows whose box intersects the viewport. */
function visibleIds(list: HTMLElement): string[] {
  return [...list.querySelectorAll<HTMLElement>('[data-conversation-window-row]')].filter((row) => {
    const box = row.getBoundingClientRect()
    return box.bottom > 0 && box.top < viewport
  }).map((row) => row.dataset.conversationWindowRow ?? '')
}

beforeEach(() => {
  rowHeights = new Map()
  FakeResizeObserver.instances = []
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(fakeRect)
  installGeometry()
})

afterEach(() => {
  cleanup()
  restoreGeometry()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('ConversationSidebar note capture', () => {
  it('uses the selected row and respects feature, running, and capture states', () => {
    const { update, store } = setup(2, { conversationActionsId: 'c1', noteCaptureEnabled: true })
    const name = '保存完整会话到笔记'
    fireEvent.click(screen.getByRole('menuitem', { name }))
    expect(handlers.saveToNote).toHaveBeenCalledWith(store.getState().find(conversation => conversation.id === 'c1'))
    update({ activeConversationIds: new Set(['c0']) })
    expect(screen.getByRole('menuitem', { name })).toBeEnabled()
    update({ activeConversationIds: new Set(['c1']) })
    expect(screen.getByRole('menuitem', { name })).toBeDisabled()
    expect(screen.getByRole('menuitem', { name })).toHaveAttribute('title', '请等待回答完成或停止生成后再保存。')
    update({ queuedConversationIds: new Set(['c1']) })
    expect(screen.getByRole('menuitem', { name })).toBeDisabled()
    for (const status of ['running', 'approval', 'question', 'attention', 'completed'] as const) {
      update({ activityByConversationId: new Map([['c1', { conversationId: 'c1', title: 'Other discussion', projectName: '', status }]]) })
      if (status === 'completed') expect(screen.getByRole('menuitem', { name })).toBeEnabled()
      else expect(screen.getByRole('menuitem', { name })).toBeDisabled()
    }
    update({ noteCaptureDisabled: true })
    expect(screen.getByRole('menuitem', { name })).toBeDisabled()
    update({ noteCaptureEnabled: false })
    expect(screen.queryByRole('menuitem', { name })).not.toBeInTheDocument()
  })
})

describe('ConversationSidebar inline rename', () => {
  beforeEach(() => vi.clearAllMocks())

  it('replaces the title in its row and selects the existing name', () => {
    const { list } = setup(2, { renamingConversationId: idOf(0) })
    const input = screen.getByRole('textbox') as HTMLInputElement
    expect(input.closest('.conversation-item__primary')).not.toBeNull()
    expect(input.closest('button')).toBeNull()
    expect(list.querySelectorAll('.conversation-row')).toHaveLength(2)
    expect(screen.queryByText(title(0))).toBeNull()
    expect(input).toHaveFocus()
    expect(input.selectionStart).toBe(0)
    expect(input.selectionEnd).toBe(title(0).length)
    fireEvent.click(input)
    expect(handlers.select).not.toHaveBeenCalled()
  })

  it('saves with Enter only once even when blur follows', () => {
    setup(1, { renamingConversationId: idOf(0) })
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: '新名称' } })
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(handlers.saveTitle).not.toHaveBeenCalled()
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.blur(input)
    expect(handlers.saveTitle).toHaveBeenCalledExactlyOnceWith(idOf(0), '新名称', true)
  })

  it('cancels with Escape without saving on blur', () => {
    setup(1, { renamingConversationId: idOf(0) })
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: '取消的名称' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    fireEvent.blur(input)
    expect(handlers.cancelRename).toHaveBeenCalledExactlyOnceWith(idOf(0), true)
    expect(handlers.saveTitle).not.toHaveBeenCalled()
  })

  it('saves on blur without requesting focus back', () => {
    setup(1, { renamingConversationId: idOf(0) })
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: '失焦保存' } })
    fireEvent.blur(input)
    expect(handlers.saveTitle).toHaveBeenCalledExactlyOnceWith(idOf(0), '失焦保存', false)
  })

  it.each(['Enter', 'blur'])('restores the original name for blank input on %s', (action) => {
    setup(1, { renamingConversationId: idOf(0) })
    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: '   ' } })
    if (action === 'blur') fireEvent.blur(input)
    else fireEvent.keyDown(input, { key: action })
    expect(handlers.cancelRename).toHaveBeenCalledExactlyOnceWith(idOf(0), action !== 'blur')
    expect(handlers.saveTitle).not.toHaveBeenCalled()
  })
})

describe('ConversationSidebar windowing', () => {
  it('renders every row without spacers below the threshold', () => {
    const { list } = setup(conversationListWindowThreshold - 1)
    expect(renderedIds(list)).toHaveLength(conversationListWindowThreshold - 1)
    expect(list.querySelector('.conversation-list__spacer')).toBeNull()
    expect(list).not.toHaveClass('conversation-list--windowed')
  })

  it('keeps the DOM bounded for 1,000 conversations while the full list stays scrollable', () => {
    const { list } = setup(1_000)
    expect(list).toHaveClass('conversation-list--windowed')
    expect(list).toHaveAttribute('role', 'list')
    const rows = renderedIds(list)
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThanOrEqual(40)
    expect(rows[0]).toBe('c0')
    expect(list.scrollHeight).toBe(1_000 * 40)
    const first = list.querySelector<HTMLElement>('[data-conversation-window-row="c0"]')!
    expect(first).toHaveAttribute('role', 'listitem')
    expect(first).toHaveAttribute('aria-posinset', '1')
    expect(first).toHaveAttribute('aria-setsize', '1000')
  })

  it('mounts the rows at the scroll position and keeps them in place', () => {
    const { list } = setup(1_000)
    for (const top of [20_000, 39_600, 8_000, 0]) {
      scrollList(list, top)
      const rows = renderedIds(list)
      expect(rows.length).toBeLessThanOrEqual(maxRenderedConversationRows)
      const firstVisible = Math.floor(list.scrollTop / 40)
      expect(visibleIds(list)).toEqual(
        Array.from({ length: Math.min(10, 1_000 - firstVisible) }, (_, offset) => idOf(firstVisible + offset)),
      )
    }
    scrollList(list, 20_000)
    expect(screen.getByText(title(500))).toBeInTheDocument()
    expect(list.querySelector('[data-conversation-window-row="c500"]')).toHaveAttribute('aria-posinset', '501')
    expect(screen.queryByText(title(0))).toBeNull()
  })

  it('measures variable row heights and keeps the visible row steady', () => {
    rowHeights = new Map(Array.from({ length: 1_000 }, (_, index) => [idOf(index), index % 3 === 0 ? 80 : 40]))
    const { list } = setup(1_000)
    scrollList(list, 12_000)
    const firstVisible = visibleIds(list)[0]!
    const before = list.querySelector<HTMLElement>(`[data-conversation-window-row="${firstVisible}"]`)!.getBoundingClientRect().top
    measure()
    const after = list.querySelector<HTMLElement>(`[data-conversation-window-row="${firstVisible}"]`)!.getBoundingClientRect().top
    expect(after).toBeCloseTo(before, 0)
  })

  it('keeps the active, menu-open, renaming and focused rows mounted when scrolled away', () => {
    const { list, update } = setup(1_000, { activeId: idOf(900) })
    expect(renderedIds(list)).toContain('c900')
    update({ conversationActionsId: idOf(3) })
    expect(screen.getByRole('menu')).toBeInTheDocument()
    scrollList(list, 20_000)
    expect(renderedIds(list)).toEqual(expect.arrayContaining(['c3', 'c900', 'c500']))
    expect(screen.getByRole('menu')).toBeInTheDocument()
    // Kept rows sit at their real position, so DOM (and Tab) order follows the list.
    const rows = renderedIds(list).map((id) => Number(id.slice(1)))
    expect(rows).toEqual([...rows].sort((left, right) => left - right))

    update({ conversationActionsId: '', renamingConversationId: idOf(510) })
    scrollList(list, 32_000)
    expect(screen.getByLabelText(`重命名会话 ${title(510)}`)).toBeInTheDocument()
    expect(renderedIds(list)).not.toContain('c3')

    scrollList(list, 0)
    act(() => screen.getByLabelText(`更多会话操作 ${title(4)}`).focus())
    update({ renamingConversationId: '' })
    scrollList(list, 30_000)
    expect(renderedIds(list)).toContain('c4')
    expect(screen.getByLabelText(`更多会话操作 ${title(4)}`)).toHaveFocus()
    expect(renderedIds(list)).not.toContain('c510')
  })

  it('resets the window to the top when search results change', async () => {
    const { list, update } = setup(1_000)
    scrollList(list, 20_000)
    expect(renderedIds(list)).toContain('c500')
    // "conversation 07" matches Conversation 0700-0799.
    update({ searchQuery: 'conversation 07' })
    await act(async () => { await Promise.resolve() })
    measure()
    expect(list.scrollTop).toBe(0)
    const rows = renderedIds(list)
    expect(rows[0]).toBe('c700')
    expect(rows.every((id) => Number(id.slice(1)) >= 700 && Number(id.slice(1)) < 800)).toBe(true)
    expect(list.querySelector('[data-conversation-window-row="c700"]')).toHaveAttribute('aria-setsize', '100')

    scrollList(list, 2_000)
    expect(renderedIds(list)).toContain('c750')
    update({ searchQuery: 'conversation 001' })
    await act(async () => { await Promise.resolve() })
    // Ten matches: below the threshold, all rendered.
    expect(renderedIds(list)).toEqual(Array.from({ length: 10 }, (_, index) => idOf(10 + index)))
    expect(list.querySelector('.conversation-list__spacer')).toBeNull()
  })

  it('still reorders on the 5 s tick and pauses while hovered', () => {
    vi.useFakeTimers()
    const { list, store } = setup(1_000)
    const bump = (index: number, time: number): void => act(() => store.set((current) => current.map((item) =>
      item.id === idOf(index) ? { ...item, messageSummary: { count: 1, latestMessageAt: time } } : item)))
    bump(700, 2_000_000)
    expect(renderedIds(list)[0]).toBe('c0')
    fireEvent.mouseEnter(list)
    act(() => { vi.advanceTimersByTime(10_000) })
    expect(renderedIds(list)[0]).toBe('c0')
    fireEvent.mouseLeave(list)
    act(() => { vi.advanceTimersByTime(5_000) })
    measure()
    expect(renderedIds(list).slice(0, 2)).toEqual(['c700', 'c0'])
    expect(screen.getByText(title(700)).closest('[role="listitem"]')).toHaveAttribute('aria-posinset', '1')

    // Scrolling pauses the tick for 200 ms like before windowing.
    bump(800, 3_000_000)
    act(() => { vi.advanceTimersByTime(4_900) })
    scrollList(list, 40)
    act(() => { vi.advanceTimersByTime(100) })
    expect(renderedIds(list)).not.toContain('c800')
    scrollList(list, 0)
    act(() => { vi.advanceTimersByTime(5_000) })
    expect(renderedIds(list)[0]).toBe('c800')
  })

  /** The first visible row and its offset from the viewport top. */
  function readerRow(list: HTMLElement): { id: string; top: number } {
    const id = visibleIds(list)[0]!
    const row = list.querySelector<HTMLElement>(`[data-conversation-window-row="${id}"]`)!
    return { id, top: row.getBoundingClientRect().top }
  }

  it('keeps the visible rows in place when rows are inserted, removed or reordered above them', () => {
    vi.useFakeTimers()
    const { list, store } = setup(1_000)
    scrollList(list, 12_010)
    const before = readerRow(list)
    expect(before.id).toBe('c300')

    // A new conversation at the top.
    act(() => store.set((current) => [
      { id: 'new', title: 'New', updatedAt: 2_000_000, messages: [] } as unknown as Conversation, ...current,
    ]))
    expect(readerRow(list)).toEqual(before)

    // A delete above the reader.
    act(() => store.set((current) => current.filter((item) => item.id !== idOf(5))))
    expect(readerRow(list)).toEqual(before)

    // Pinning a row from below moves it above the reader.
    act(() => store.set((current) => current.map((item) => item.id === idOf(900) ? { ...item, pinned: true } : item)))
    expect(readerRow(list)).toEqual(before)

    // The 5 s reorder moves a row from below to the top.
    act(() => store.set((current) => current.map((item) =>
      item.id === idOf(700) ? { ...item, messageSummary: { count: 1, latestMessageAt: 3_000_000 } } : item)))
    act(() => { vi.advanceTimersByTime(5_000) })
    expect(readerRow(list)).toEqual(before)
  })

  it('keeps the top of the list at the top when a row is inserted there', () => {
    const { list, store } = setup(1_000)
    act(() => store.set((current) => [
      { id: 'new', title: 'New', updatedAt: 2_000_000, messages: [] } as unknown as Conversation, ...current,
    ]))
    expect(list.scrollTop).toBe(0)
    expect(visibleIds(list)[0]).toBe('new')
  })
})

describe('ConversationSidebar all-projects view', () => {
  const project = (id: string, name: string, extra: Partial<AssistantProject> = {}): AssistantProject => ({
    id, name, description: '', rootPath: `/${id}`, kind: 'user', executionSpace: { kind: 'local' },
    status: 'active', createdAt: '', updatedAt: '', ...extra,
  }) as AssistantProject
  const projects = [
    project('remote', 'api-service', { executionSpace: { kind: 'ssh', hostId: 'host-1', remoteRootPath: '/srv/api' } } as Partial<AssistantProject>),
    project('wecom', '企业微信', { kind: 'channel', channel: 'wecom' }),
    project('local', 'goodbuddy'),
    project('empty', 'empty-project'),
    project('archived', 'old-project', { status: 'archived' }),
  ]
  const conversation = (id: string, projectId: string, updatedAt: number, extra: Partial<Conversation> = {}): Conversation =>
    ({ id, title: `Title ${id}`, projectId, updatedAt, messages: [], ...extra }) as unknown as Conversation
  const conversations = [
    conversation('l1', 'local', 900), conversation('l2', 'local', 800), conversation('l3', 'local', 700),
    conversation('l4', 'local', 600), conversation('l5', 'local', 500), conversation('l6', 'local', 400),
    conversation('r1', 'remote', 950),
    conversation('w1', 'wecom', 850, { remote: { channel: 'wecom' } } as Partial<Conversation>),
    conversation('w-local', 'wecom', 840),
    conversation('a1', 'archived', 990),
  ]

  function setupAll(overrides: Partial<SidebarProps> = {}, items: Conversation[] = conversations) {
    const store = createConversationStores(items, { flushIntervalMs: 1_000 }).conversations
    const allProps = (next: Partial<SidebarProps>): SidebarProps => props(store, {
      allProjectsView: true, projects, remoteProjectsEnabled: true, activeProjectId: 'local', ...overrides, ...next,
    })
    const view = render(<ConversationSidebar {...allProps({})} />)
    return { ...view, update: (next: Partial<SidebarProps>) => view.rerender(<ConversationSidebar {...allProps(next)} />) }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.removeItem(collapsedProjectsStorageKey)
    vi.stubGlobal('goodbuddy', {
      sshHosts: {
        getSnapshot: vi.fn().mockResolvedValue({ hosts: [{ id: 'host-1', name: 'dev-server' }], secureStorageAvailable: true }),
        onAgentConnectionStatus: vi.fn(() => () => undefined),
      },
    })
  })

  const projectHeadings = (): string[] => [...document.querySelectorAll('.project-tree__toggle .project-tree__name')]
    .map((name) => name.textContent ?? '')

  it('groups conversations under local, remote and channel projects with the host as a badge', async () => {
    const { container } = setupAll()
    expect(projectHeadings()).toEqual(['goodbuddy', 'empty-project', 'api-service', '企业微信'])
    expect([...container.querySelectorAll('.project-tree__section')].map((item) => item.textContent)).toEqual(['项目', '消息通道'])
    expect(screen.queryByText('Title a1')).toBeNull()
    expect(screen.queryByText('Title w-local')).toBeNull()
    expect(screen.getByText('暂无会话')).toBeInTheDocument()
    const remote = screen.getByRole('button', { name: /^api-service/, expanded: true })
    expect(await within(remote).findByText('dev-server')).toBeInTheDocument()
    expect(remote).toHaveAttribute('title', 'api-service\nSSH 主机 dev-server：未连接')
    expect(within(remote).getByText('未连接')).toHaveClass('project-tree__host-state')
    expect(remote.querySelector('.project-tree__host')).toHaveClass('project-tree__host--disconnected')
  })

  it('offers a channel conversation a window of its own, but not the view panel', () => {
    const { update } = setupAll({ conversationActionsId: 'l1' })
    expect(screen.getByRole('menuitem', { name: '添加到视图面板' })).toBeInTheDocument()
    update({ conversationActionsId: 'w1' })
    expect(screen.queryByRole('menuitem', { name: '添加到视图面板' })).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: '在独立窗口中打开' }))
    expect(handlers.openInWindow).toHaveBeenCalledExactlyOnceWith('w1')
  })

  it('shows only the dot for a ready host and keeps the state in the tooltip', async () => {
    vi.stubGlobal('goodbuddy', {
      sshHosts: {
        getSnapshot: vi.fn().mockResolvedValue({
          hosts: [{ id: 'host-1', name: 'dev-server' }],
          agentConnectionStatusByHostId: { 'host-1': 'ready' },
          secureStorageAvailable: true,
        }),
        onAgentConnectionStatus: vi.fn(() => () => undefined),
      },
    })
    setupAll()
    const remote = screen.getByRole('button', { name: /^api-service/, expanded: true })
    expect(await within(remote).findByText('dev-server')).toBeInTheDocument()
    expect(remote.querySelector('.project-tree__host')).toHaveClass('project-tree__host--ready')
    expect(remote.querySelector('.project-tree__host-state')).toHaveTextContent(/^$/)
    expect(remote.querySelector('.project-tree__host-dot')).not.toBeNull()
    expect(remote).toHaveAttribute('title', 'api-service\nSSH 主机 dev-server：就绪')
  })

  it("shows all of today's conversations plus five earlier ones and keeps the active and busy ones visible", () => {
    const noon = new Date()
    noon.setHours(12, 0, 0, 0)
    const today = ['t1', 't2', 't3'].map((id, index) => conversation(id, 'local', noon.getTime() - index * 60_000))
    const earlier = ['o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'o7', 'o8'].map((id, index) => conversation(id, 'local', 900 - index))
    const { update } = setupAll({
      activeId: 'o8',
      activityByConversationId: new Map([['o7', { conversationId: 'o7', title: 'Title o7', projectName: 'goodbuddy', status: 'running' }]]),
    }, [...today, ...earlier])
    const local = screen.getByRole('list', { name: 'goodbuddy' })
    const titles = (): string[] => within(local).getAllByRole('listitem')
      .map((row) => row.querySelector('.conversation-item__title')?.textContent ?? '')
    expect(titles()).toEqual(['Title t1', 'Title t2', 'Title t3',
      'Title o1', 'Title o2', 'Title o3', 'Title o4', 'Title o5', 'Title o7', 'Title o8'])
    fireEvent.click(screen.getByRole('button', { name: '显示更多（1）' }))
    expect(titles()).toHaveLength(11)
    fireEvent.click(screen.getByRole('button', { name: '收起' }))
    expect(titles()).toHaveLength(10)
    update({ searchQuery: 'title o' })
    expect(screen.queryByRole('button', { name: /显示更多/ })).toBeNull()
  })

  it('shows 20 more conversations first, then all of them', () => {
    setupAll({}, Array.from({ length: 40 }, (_, index) => conversation(`o${index}`, 'local', 900 - index)))
    const rowCount = (): number => within(screen.getByRole('list', { name: 'goodbuddy' })).getAllByRole('listitem').length
    expect(rowCount()).toBe(5)
    expect(screen.queryByRole('button', { name: '收起' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '显示更多（35）' }))
    expect(rowCount()).toBe(25)
    fireEvent.click(screen.getByRole('button', { name: '收起' }))
    expect(rowCount()).toBe(5)

    fireEvent.click(screen.getByRole('button', { name: '显示更多（35）' }))
    const showAll = screen.getByRole('button', { name: '显示全部（15）' })
    showAll.focus()
    fireEvent.click(showAll)
    expect(rowCount()).toBe(40)
    expect(screen.queryByRole('button', { name: /显示(更多|全部)/ })).toBeNull()
    expect(screen.getByRole('button', { name: '收起' })).toHaveFocus()

    // Collapsing starts over with 20.
    fireEvent.click(screen.getByRole('button', { name: '收起' }))
    fireEvent.click(screen.getByRole('button', { name: '显示更多（35）' }))
    expect(rowCount()).toBe(25)
  })

  it('collapses a project and starts conversations in non-channel projects', () => {
    const actions = { newConversation: vi.fn(), newProjectConversation: vi.fn(), clearSearch: vi.fn(), retryLoad: vi.fn(), notify: vi.fn() }
    const { update } = setupAll({ actions })
    const toggle = screen.getByRole('button', { name: /^goodbuddy/, expanded: true })
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('list', { name: 'goodbuddy' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '在 empty-project 中新建会话' }))
    expect(actions.newProjectConversation).toHaveBeenCalledExactlyOnceWith('empty')
    expect(screen.queryByRole('button', { name: '在 企业微信 中新建会话' })).toBeNull()
    // Search shows every match, even inside collapsed projects, and hides projects without matches.
    update({ searchQuery: 'title r1' })
    expect(projectHeadings()).toEqual(['api-service'])
  })

  it('shows a plain list without project headings when only one project is visible', () => {
    setupAll({ projects: [projects.find((item) => item.id === 'local')!, projects.find((item) => item.id === 'archived')!] })
    expect(screen.queryByRole('group', { name: '全部项目的会话' })).toBeNull()
    expect(document.querySelector('.project-tree__toggle')).toBeNull()
    expect(screen.getAllByRole('listitem').map((row) => row.querySelector('.conversation-item__title')?.textContent))
      .toEqual(['Title l1', 'Title l2', 'Title l3', 'Title l4', 'Title l5', 'Title l6'])
  })

  it('leaves the single-project list unchanged when the view is off', () => {
    setupAll({ allProjectsView: false })
    expect(screen.queryByRole('group', { name: '全部项目的会话' })).toBeNull()
    expect(screen.getAllByRole('listitem').map((row) => row.querySelector('.conversation-item__title')?.textContent))
      .toEqual(['Title l1', 'Title l2', 'Title l3', 'Title l4', 'Title l5', 'Title l6'])
  })

  it('remembers collapsed projects across restarts but not "show more"', () => {
    setupAll()
    fireEvent.click(screen.getByRole('button', { name: '显示更多（1）' }))
    fireEvent.click(screen.getByRole('button', { name: /^api-service/, expanded: true }))
    expect(JSON.parse(localStorage.getItem(collapsedProjectsStorageKey)!)).toEqual(['remote'])
    cleanup()

    setupAll()
    expect(screen.getByRole('button', { name: /^api-service/ })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('list', { name: 'api-service' })).toBeNull()
    expect(screen.getByRole('button', { name: '显示更多（1）' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^api-service/, expanded: false }))
    expect(localStorage.getItem(collapsedProjectsStorageKey)).toBeNull()
  })

  it('forgets collapsed projects that were deleted, but only once projects have loaded', () => {
    localStorage.setItem(collapsedProjectsStorageKey, JSON.stringify(['local', 'gone', 'archived', '']))
    const { update } = setupAll({ projects: [] })
    expect(JSON.parse(localStorage.getItem(collapsedProjectsStorageKey)!)).toEqual(['local', 'gone', 'archived', ''])
    update({ projects })
    expect(JSON.parse(localStorage.getItem(collapsedProjectsStorageKey)!)).toEqual(['local', 'archived', ''])
    expect(screen.getByRole('button', { name: /^goodbuddy/ })).toHaveAttribute('aria-expanded', 'false')
    update({ projects: projects.filter((item) => item.id !== 'local') })
    expect(JSON.parse(localStorage.getItem(collapsedProjectsStorageKey)!)).toEqual(['archived', ''])
  })

  it('ignores an unreadable collapsed-projects value', () => {
    localStorage.setItem(collapsedProjectsStorageKey, '{broken')
    setupAll()
    expect(screen.getByRole('button', { name: /^goodbuddy/ })).toHaveAttribute('aria-expanded', 'true')
  })
})
