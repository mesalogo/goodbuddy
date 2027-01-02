import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRef, Profiler } from 'react'
import type { AssistantProject } from '../../shared/assistant-contracts'
import type { Conversation } from './chat-conversation'
import type { ConversationActivity } from './conversation-activity'
import { createConversationStores } from './conversation-store'
import { ProjectSwitcher } from './ProjectSwitcher'
import i18n from './i18n'
import { WorkspaceMenu } from './WorkspaceMenu'
import { formatConversationListTime } from './time-format'
import { formatMediumDateTime } from './locale-formatters'

const local: AssistantProject = {
  id: 'local', name: 'Local workspace', description: '', rootPath: 'C:/workspace',
  executionSpace: { kind: 'local', rootPath: 'C:/workspace' },
  kind: 'user', status: 'active', createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z'
}
const other = { ...local, id: 'other', name: 'Other workspace', rootPath: 'C:/other' }
const conversation = (id: string, projectId = local.id, updatedAt = 1): Conversation => ({ id, projectId, title: id, updatedAt, messages: [] })

function setup({ projects = [local, other], conversations = [conversation('Local chat'), conversation('Other chat', other.id)],
  activities = [] as ConversationActivity[], remoteProjectsEnabled = false } = {}) {
  const store = createConversationStores(conversations, { flushIntervalMs: 250 }).conversations
  const actions = { onArchive: vi.fn(), onCreate: vi.fn(), onDelete: vi.fn(), onRemoteCommitted: vi.fn(),
    onRestore: vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined), notify: vi.fn(),
    onSelect: vi.fn(), onSelectRoot: vi.fn(), onUpdate: vi.fn(), onOpenConversation: vi.fn(), onNewConversation: vi.fn() }
  const props = { ...actions, projects, conversationStore: store, activeProjectId: local.id, activities, remoteProjectsEnabled }
  const renders = vi.fn()
  const view = render(<Profiler id="workspace" onRender={renders}><ProjectSwitcher {...props} /></Profiler>)
  return { ...view, actions, store, props, renders }
}

afterEach(async () => { cleanup(); vi.restoreAllMocks(); await i18n.changeLanguage('zh-CN') })

describe('production workspace menu', () => {
  it('opens with all projects and clears the previous preview when reopened', async () => {
    await i18n.changeLanguage('en-US')
    const { actions } = setup()
    const trigger = screen.getByRole('button', { name: 'Current project' })
    fireEvent.click(trigger)
    const assertAllProjects = (): void => {
      const region = screen.getByRole('region', { name: 'All projects' })
      expect(within(region).getByRole('button', { name: /^Local chat/ })).toBeVisible()
      expect(within(region).getByRole('button', { name: /^Other chat/ })).toBeVisible()
      expect(document.querySelector('[data-preview="true"]')).toBeNull()
    }
    assertAllProjects()
    fireEvent.pointerOver(screen.getByRole('menuitemradio', { name: /Other workspace/ }), { pointerType: 'mouse' })
    expect(screen.getByRole('region', { name: other.name })).toBeVisible()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    fireEvent.click(trigger)
    assertAllProjects()
    expect(actions.onSelect).not.toHaveBeenCalled()
  })

  it('keeps the previewed conversations while the pointer aims diagonally at them', async () => {
    await i18n.changeLanguage('en-US')
    const third = { ...local, id: 'third', name: 'Third workspace', rootPath: 'C:/third' }
    setup({ projects: [local, other, third], conversations: [conversation('Local chat'), conversation('Other chat', other.id), conversation('Third chat', third.id)] })
    fireEvent.click(screen.getByRole('button', { name: 'Current project' }))
    vi.spyOn(document.querySelector<HTMLElement>('.workspace-menu__activity')!, 'getBoundingClientRect').mockReturnValue(
      { left: 300, right: 680, top: 0, bottom: 500, width: 380, height: 500, x: 300, y: 0, toJSON: () => ({}) } as DOMRect)
    const otherItem = screen.getByRole('menuitemradio', { name: /Other workspace/ })
    const thirdItem = screen.getByRole('menuitemradio', { name: /Third workspace/ })
    fireEvent.pointerMove(otherItem, { pointerType: 'mouse', clientX: 40, clientY: 100 })
    expect(screen.getByRole('region', { name: other.name })).toBeVisible()

    // Crossing Third workspace on the way to the conversation pane keeps Other's conversations.
    fireEvent.pointerMove(thirdItem, { pointerType: 'mouse', clientX: 120, clientY: 140 })
    expect(screen.getByRole('region', { name: other.name })).toBeVisible()
    fireEvent.pointerEnter(document.querySelector('.workspace-menu__activity')!)
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(screen.getByRole('region', { name: other.name })).toBeVisible()

    // Resting over a project inside the triangle previews it after the delay.
    fireEvent.pointerMove(thirdItem, { pointerType: 'mouse', clientX: 130, clientY: 150 })
    expect(screen.getByRole('region', { name: other.name })).toBeVisible()
    await waitFor(() => expect(screen.getByRole('region', { name: third.name })).toBeVisible())
  })

  it('enters the previewed project explicitly and uses the current project in all-project scope', async () => {
    await i18n.changeLanguage('en-US')
    const { actions } = setup()
    const trigger = screen.getByRole('button', { name: 'Current project' })
    fireEvent.click(trigger)
    fireEvent.pointerOver(screen.getByRole('menuitemradio', { name: /Other workspace/ }), { pointerType: 'mouse' })
    expect(actions.onSelect).not.toHaveBeenCalled()
    const enter = screen.getByRole('button', { name: 'Enter project Other workspace' })
    expect(enter).toHaveTextContent('Enter project')
    expect(enter).toHaveAttribute('title', 'Enter project Other workspace')
    fireEvent.click(enter)
    expect(actions.onSelect).toHaveBeenCalledExactlyOnceWith(other.id)
    fireEvent.click(trigger)
    fireEvent.click(within(screen.getByRole('group', { name: 'Project categories' })).getByRole('button', { name: 'All' }))
    fireEvent.click(screen.getByRole('button', { name: 'Enter project Local workspace' }))
    expect(actions.onSelect).toHaveBeenLastCalledWith(local.id)
    expect(actions.onNewConversation).not.toHaveBeenCalled()
  })

  it('switches the sidebar to all projects from the menu header', async () => {
    const onShowAllProjects = vi.fn()
    const running: ConversationActivity = { conversationId: 'Other chat', projectId: other.id, title: 'Other chat', projectName: other.name, status: 'running' }
    const { props, rerender, renders } = setup({ activities: [running] })
    const show = (allProjectsView = false): void => rerender(<Profiler id="workspace" onRender={renders}>
      <ProjectSwitcher {...props} onShowAllProjects={onShowAllProjects} allProjectsView={allProjectsView} />
    </Profiler>)
    const trigger = screen.getByRole('button', { name: '当前项目' })
    show()
    expect(trigger).toHaveTextContent(local.name)
    fireEvent.click(trigger)
    const header = document.querySelector<HTMLElement>('.workspace-menu__header')!
    const showAll = within(header).getByRole('button', { name: /^全部项目/ })
    expect(showAll).toHaveAttribute('aria-pressed', 'false')
    expect(showAll).toHaveAccessibleName('全部项目 1 个运行中')
    // The category tab only filters the project list, so it no longer repeats the label.
    expect(within(screen.getByRole('group', { name: '项目类型' })).getByRole('button', { name: '全部' })).toBeInTheDocument()
    fireEvent.pointerOver(screen.getByRole('menuitemradio', { name: /Other workspace/ }), { pointerType: 'mouse' })
    fireEvent.pointerEnter(showAll, { pointerType: 'mouse' })
    expect(screen.getByRole('region', { name: '全部项目' })).toBeVisible()
    fireEvent.click(showAll)
    expect(onShowAllProjects).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).toBeNull()

    show(true)
    expect(trigger).toHaveTextContent('全部项目')
    expect(trigger).not.toHaveTextContent(local.name)
    fireEvent.click(trigger)
    expect(within(document.querySelector<HTMLElement>('.workspace-menu__header')!)
      .getByRole('button', { name: /^全部项目/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('menuitemradio', { name: /Local workspace/ })).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Other workspace/ }))
    expect(props.onSelect).toHaveBeenCalledExactlyOnceWith(other.id)
  })

  it('loads archives only on demand, searches them, respects remote gating and restores without navigation', async () => {
    await i18n.changeLanguage('en-US')
    const archived = { ...other, status: 'archived' as const }
    const remote: AssistantProject = { ...archived, id: 'remote', name: 'Archived remote', executionSpace: { kind: 'ssh', hostId: 'host', remoteRootPath: '/srv' } }
    const list = vi.fn(async () => [local, archived, remote, { ...archived, id: 'channel', kind: 'channel' as const }])
    const original = window.goodbuddy
    Object.defineProperty(window, 'goodbuddy', { configurable: true, value: { projects: { list } } })
    try {
      const { actions, props, rerender, renders } = setup()
      fireEvent.click(screen.getByRole('button', { name: 'Current project' }))
      fireEvent.pointerOver(screen.getByRole('menuitemradio', { name: /Other workspace/ }), { pointerType: 'mouse' })
      expect(list).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: 'Archived' }))
      expect(screen.getByRole('status')).toHaveTextContent('Loading archived projects')
      await screen.findByRole('menuitem', { name: 'Restore project Other workspace' })
      expect(list).toHaveBeenCalledExactlyOnceWith(true)
      expect(screen.queryByRole('menuitem', { name: 'Restore project Archived remote' })).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Project categories' })).not.toBeInTheDocument()
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'missing' } })
      expect(screen.getByText('No matching projects. Try another search.')).toBeVisible()
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'C:/other' } })
      let finishRestore!: () => void
      actions.onRestore.mockImplementationOnce(() => new Promise<void>(resolve => { finishRestore = resolve }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Restore project Other workspace' }))
      expect(screen.getByRole('menuitem', { name: 'Restore project Other workspace' })).toBeDisabled()
      fireEvent.click(screen.getByRole('menuitem', { name: 'Restore project Other workspace' }))
      await act(async () => finishRestore())
      await waitFor(() => expect(actions.notify).toHaveBeenCalledWith({ tone: 'success', message: 'Other workspace restored to its project category.' }))
      expect(actions.onRestore).toHaveBeenCalledExactlyOnceWith(other.id)
      expect(actions.onSelect).not.toHaveBeenCalled()
      expect(actions.onOpenConversation).not.toHaveBeenCalled()
      rerender(<Profiler id="workspace" onRender={renders}><ProjectSwitcher {...props} remoteProjectsEnabled /></Profiler>)
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } })
      expect(screen.getByRole('menuitem', { name: 'Restore project Archived remote' })).toBeVisible()
      expect(screen.queryByRole('menuitem', { name: 'Restore project Other workspace' })).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Back' }))
      fireEvent.click(screen.getByRole('button', { name: 'Archived' }))
      expect(list).toHaveBeenCalledTimes(1)
    } finally { Object.defineProperty(window, 'goodbuddy', { configurable: true, value: original }) }
  })

  it('keeps failed archive operations retryable and reports errors through notifications', async () => {
    await i18n.changeLanguage('en-US')
    const list = vi.fn().mockRejectedValueOnce(new Error('Archive read failed')).mockResolvedValue([{ ...other, status: 'archived' }])
    const original = window.goodbuddy
    Object.defineProperty(window, 'goodbuddy', { configurable: true, value: { projects: { list } } })
    try {
      const { actions } = setup()
      actions.onRestore.mockRejectedValueOnce(new Error('Restore write failed'))
      fireEvent.click(screen.getByRole('button', { name: 'Current project' }))
      fireEvent.click(screen.getByRole('button', { name: 'Archived' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Retry loading archives' }))
      expect(actions.notify).toHaveBeenCalledWith({ tone: 'error', message: 'Archive read failed' })
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Restore project Other workspace' }))
      await waitFor(() => {
        expect(actions.notify).toHaveBeenCalledWith({ tone: 'error', message: 'Restore write failed' })
        expect(screen.getByRole('menuitem', { name: 'Restore project Other workspace' })).toBeEnabled()
      })
      fireEvent.click(screen.getByRole('menuitem', { name: 'Restore project Other workspace' }))
      await screen.findByText('No archived projects. Archived projects can be restored here.')
      expect(actions.onSelect).not.toHaveBeenCalled()
    } finally { Object.defineProperty(window, 'goodbuddy', { configurable: true, value: original }) }
  })
  it('puts All Projects first in a fixed tab row and filters categories only when activated', async () => {
    await i18n.changeLanguage('en-US')
    const remote: AssistantProject = { ...other, id: 'remote', name: 'Remote workspace', rootPath: '/srv/workspace',
      executionSpace: { kind: 'ssh', hostId: 'host', remoteRootPath: '/srv/workspace' } }
    const channel: AssistantProject = { ...other, id: 'channel', name: 'Team channel', kind: 'channel', channel: 'wecom' }
    const { actions } = setup({ projects: [local, remote, channel], remoteProjectsEnabled: true,
      conversations: [conversation('Local chat'), conversation('Remote chat', remote.id)] })
    fireEvent.click(screen.getByRole('button', { name: 'Current project' }))
    const tabs = screen.getByRole('group', { name: 'Project categories' })
    expect(within(tabs).getAllByRole('button').map((tab) => tab.textContent)).toEqual(['All', 'Local', 'Remote', 'Channels'])
    const list = screen.getByRole('menu', { name: 'Current project' })
    expect(list).not.toContainElement(tabs)
    expect(Array.from(list.querySelectorAll('.workspace-menu__project-category'), (heading) => heading.textContent))
      .toEqual(['Local', 'Remote', 'Channels'])
    const all = within(tabs).getByRole('button', { name: 'All' })
    fireEvent.click(all)
    expect(screen.getByRole('region', { name: 'All projects' })).toHaveClass('workspace-menu__activity')
    expect(within(list).getAllByRole('menuitemradio')).toHaveLength(3)
    fireEvent.pointerOver(within(tabs).getByRole('button', { name: 'Channels' }), { pointerType: 'mouse' })
    expect(all).toHaveAttribute('aria-pressed', 'true')
    expect(within(list).getAllByRole('menuitemradio')).toHaveLength(3)

    for (const [label, project] of [['Local', local], ['Remote', remote], ['Channels', channel]] as const) {
      const tab = within(tabs).getByRole('button', { name: label })
      fireEvent.click(tab)
      expect(tab).toHaveAttribute('aria-pressed', 'true')
      const panel = screen.getByRole('region', { name: label })
      expect(panel).toContainElement(list)
      expect(within(list).getAllByRole('menuitemradio')).toHaveLength(1)
      expect(within(list).getByRole('menuitemradio', { name: new RegExp(project.name) })).toBeVisible()
    }
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'workspace' } })
    expect(within(list).getAllByRole('menuitemradio')).toHaveLength(2)
    expect(within(list).getByRole('menuitemradio', { name: /Local workspace/ })).toBeVisible()
    const remoteRow = within(list).getByRole('menuitemradio', { name: /Remote workspace/ })
    fireEvent.pointerOver(remoteRow, { pointerType: 'mouse' })
    const preview = screen.getByRole('region', { name: remote.name })
    expect(within(preview).getByRole('button', { name: /^Remote chat/ })).toBeVisible()
    expect(within(preview).queryByText(remote.name)).not.toBeInTheDocument()
    expect(within(tabs).getByRole('button', { name: 'Channels' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } })
    expect(within(list).getAllByRole('menuitemradio')).toHaveLength(1)
    expect(within(list).getByRole('menuitemradio', { name: /Team channel/ })).toBeVisible()
    fireEvent.pointerOver(all, { pointerType: 'mouse' })
    expect(screen.getByRole('region', { name: remote.name })).toBeVisible()
    fireEvent.click(all)
    expect(within(list).getAllByRole('menuitemradio')).toHaveLength(3)
    expect(within(screen.getByRole('region', { name: 'All projects' })).getByText(remote.name)).toBeVisible()
    expect(actions.onSelect).not.toHaveBeenCalled()
    expect(actions.onOpenConversation).not.toHaveBeenCalled()
    expect(actions.onNewConversation).not.toHaveBeenCalled()
  })

  it('supports keyboard filtering and omits Remote when it is disabled', async () => {
    await i18n.changeLanguage('en-US')
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Current project' }))
    const tabs = screen.getByRole('group', { name: 'Project categories' })
    expect(within(tabs).getAllByRole('button').map((tab) => tab.textContent)).toEqual(['All', 'Local', 'Channels'])
    const all = within(tabs).getByRole('button', { name: 'All' })
    expect(all).toHaveFocus()
    fireEvent.keyDown(all, { key: 'ArrowRight' })
    const localTab = within(tabs).getByRole('button', { name: 'Local' })
    expect(localTab).toHaveFocus()
    expect(localTab).toHaveAttribute('aria-pressed', 'true')
    expect(all).toHaveAttribute('tabindex', '-1')
    fireEvent.keyDown(localTab, { key: 'End' })
    expect(within(tabs).getByRole('button', { name: 'Channels' })).toHaveFocus()
    expect(within(screen.getByRole('region', { name: 'Channels' })).queryByRole('menuitemradio')).toBeNull()
    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    expect(all).toHaveFocus()
    expect(screen.getByRole('region', { name: 'All projects' })).toBeVisible()
  })

  it('previews without navigation or IPC, keeps current separate, and manages settings independently', async () => {
    await i18n.changeLanguage('en-US')
    const get = vi.fn()
    const listSummaries = vi.fn()
    const original = window.goodbuddy
    Object.defineProperty(window, 'goodbuddy', { configurable: true, value: { conversations: { get, listSummaries } } })
    try {
      const { actions } = setup()
      const trigger = screen.getByRole('button', { name: 'Current project' })
      fireEvent.click(trigger)
      const current = screen.getByRole('menuitemradio', { name: /Local workspace/ })
      const target = screen.getByRole('menuitemradio', { name: /Other workspace/ })
      fireEvent.pointerOver(target, { pointerType: 'mouse' })
      const list = screen.getByRole('list', { name: 'Conversations' })
      expect(within(list).getByRole('button', { name: /^Other chat/ })).toBeVisible()
      expect(within(list).queryByText('Other workspace')).not.toBeInTheDocument()
      const scopedPane = screen.getByRole('region', { name: 'Other workspace' })
      expect(scopedPane).toHaveClass('workspace-menu__activity')
      expect(within(scopedPane).queryByText('Other workspace')).not.toBeInTheDocument()
      expect(current).toHaveAttribute('aria-checked', 'true')
      expect(target).toHaveAttribute('aria-checked', 'false')
      expect(actions.onSelect).not.toHaveBeenCalled()
      expect(actions.onOpenConversation).not.toHaveBeenCalled()
      expect(get).not.toHaveBeenCalled()
      expect(listSummaries).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('menuitem', { name: 'Manage project Other workspace' }))
      expect(screen.getByRole('dialog', { name: 'Project settings' })).toBeVisible()
      expect(actions.onSelect).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: 'Close project settings' }))
      expect(trigger).toHaveFocus()
      fireEvent.click(trigger)
      fireEvent.click(screen.getByRole('menuitemradio', { name: /Other workspace/ }))
      expect(actions.onSelect).toHaveBeenCalledExactlyOnceWith(other.id)
      expect(screen.queryByRole('dialog', { name: 'Projects and activity' })).not.toBeInTheDocument()
    } finally {
      Object.defineProperty(window, 'goodbuddy', { configurable: true, value: original })
    }
  })

  it('opens all-project activity from the unified button', async () => {
    await i18n.changeLanguage('en-US')
    const conversations = Array.from({ length: 12 }, (_, i) => conversation(`Finished ${i}`, local.id, 100 - i))
    const activities: ConversationActivity[] = conversations.map((row) => ({ conversationId: row.id, projectId: local.id,
      projectName: local.name, title: row.title, status: 'completed' }))
    activities.push({ conversationId: 'Running', projectId: other.id, projectName: other.name, title: 'Running chat', status: 'running' })
    const { actions, rerender, props } = setup({ conversations, activities })
    const trigger = screen.getByRole('button', { name: 'Current project' })
    expect(screen.getAllByRole('button')).toEqual([trigger])
    expect(trigger).toHaveAccessibleDescription('1 running 12 completed')
    fireEvent.click(within(trigger).getByText('12'))
    const menu = screen.getByRole('dialog', { name: 'Projects and activity' })
    expect(trigger).toHaveAttribute('aria-controls', menu.id)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('region', { name: 'All projects' })).toBeVisible()
    const all = within(screen.getByRole('group', { name: 'Project categories' })).getByRole('button', { name: 'All' })
    expect(all).toHaveAttribute('aria-pressed', 'true')
    const list = screen.getByRole('list', { name: 'Conversations' })
    expect(within(list).getByText('Running chat')).toBeVisible()
    expect(within(list).getAllByRole('button')).toHaveLength(11)
    expect(within(list).getAllByText(local.name)).toHaveLength(10)
    fireEvent.click(within(screen.getByRole('group', { name: 'Filter conversation status' })).getByRole('button', { name: 'Completed' }))
    expect(within(list).getAllByRole('button')).toHaveLength(12)
    fireEvent.click(within(list).getByRole('button', { name: /Finished 0/ }))
    expect(actions.onOpenConversation).toHaveBeenCalledExactlyOnceWith('Finished 0')
    rerender(<ProjectSwitcher {...props} activities={activities.filter((row) => row.conversationId !== 'Finished 0')} />)
    fireEvent.click(screen.getByRole('button', { name: 'Current project' }))
    expect(within(screen.getByRole('list', { name: 'Conversations' })).getByRole('button', { name: /^Finished 0 / })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'All projects' })).toBeVisible()
  })

  it('searches across categories, creates in preview scope, and explains channel restrictions', async () => {
    await i18n.changeLanguage('en-US')
    const channel: AssistantProject = { ...other, id: 'channel', name: 'Team channel', kind: 'channel', channel: 'wecom' }
    const { actions } = setup({ projects: [local, other, channel] })
    fireEvent.click(screen.getByRole('button', { name: 'Current project' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Project categories' })).getByRole('button', { name: 'Local' }))
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'team' } })
    expect(screen.queryByRole('menuitemradio', { name: /Local workspace/ })).not.toBeInTheDocument()
    const channelRow = screen.getByRole('menuitemradio', { name: /Team channel/ })
    fireEvent.pointerOver(channelRow, { pointerType: 'mouse' })
    expect(screen.getByRole('button', { name: 'New conversation' })).toBeDisabled()
    expect(screen.getByText(/automatically/i, { selector: '.workspace-menu__channel-note' })).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'C:/other' } })
    fireEvent.pointerOver(screen.getByRole('menuitemradio', { name: /Other workspace/ }), { pointerType: 'mouse' })
    fireEvent.click(screen.getByRole('button', { name: 'New conversation' }))
    expect(actions.onNewConversation).toHaveBeenCalledExactlyOnceWith(other.id)
  })

  it('windows large project lists while keyboard End reaches the last row and Escape restores focus', async () => {
    await i18n.changeLanguage('en-US')
    setup({ projects: [local, ...Array.from({ length: 400 }, (_, i) => ({ ...other, id: `p${i}`, name: `Project ${i}` }))] })
    const trigger = screen.getByRole('button', { name: 'Current project' })
    fireEvent.click(trigger)
    expect(screen.getAllByRole('menuitemradio').length).toBeLessThan(120)
    fireEvent.keyDown(screen.getByRole('menu', { name: 'Current project' }), { key: 'End' })
    expect(screen.getByRole('menuitemradio', { name: /Project 399/ })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(trigger).toHaveFocus()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('does not rerender the menu for message content deltas with unchanged summaries', async () => {
    await i18n.changeLanguage('en-US')
    const now = new Date(2026, 9, 4, 14, 30, 10).getTime()
    vi.spyOn(Date, 'now').mockReturnValue(now + 1000)
    const initial = { ...conversation('Streaming chat', local.id, now), messages: [{ id: 'm', role: 'assistant' as const, content: 'first', createdAt: 1, state: 'streaming' as const }] }
    const { store, renders } = setup({ conversations: [initial] })
    act(() => store.rememberOpened(initial.id))
    fireEvent.click(screen.getByRole('button', { name: 'Current project' }))
    const activityTimes = store.getActivityTimes()
    renders.mockClear()
    act(() => store.set((rows) => rows.map((row) => ({ ...row, updatedAt: Date.now(), messages: [{ ...initial.messages[0]!, content: 'streaming text' }] }))))
    expect(renders).not.toHaveBeenCalled()
    expect(store.getActivityTimes()).toBe(activityTimes)
  })

  it('updates only the subscribed time when updatedAt crosses displayed precision', async () => {
    await i18n.changeLanguage('en-US')
    const now = new Date(2026, 9, 4, 14, 30, 10).getTime()
    vi.spyOn(Date, 'now').mockReturnValue(now)
    const initial = { ...conversation('Streaming chat', local.id, now), messages: [
      { id: 'm', role: 'assistant' as const, content: 'first', createdAt: 1, state: 'streaming' as const }
    ] }
    const store = createConversationStores([initial], { flushIntervalMs: 250 }).conversations
    const renderProject = vi.fn((project: AssistantProject) => <button>{project.name}</button>)
    const renders = vi.fn()
    render(<Profiler id="menu" onRender={renders}><WorkspaceMenu projects={[local]} activeProjectId={local.id}
      activities={[]} conversationStore={store} remoteProjectsEnabled={false} hosts={[]} connectionStates={{}}
      anchorRef={createRef()} controlsRef={createRef()} id="menu" renderProject={renderProject}
      onEnterProject={vi.fn()} onRestore={vi.fn()} notify={vi.fn()}
      onClose={vi.fn()} onCreateProject={vi.fn()} onNewConversation={vi.fn()} onOpenConversation={vi.fn()} /></Profiler>)
    renderProject.mockClear()
    renders.mockClear()
    const updatedAt = now + 60_000
    act(() => store.set([{ ...initial, updatedAt }]))
    const time = screen.getByRole('button', { name: /^Streaming chat/ }).querySelector('time')!
    expect(time).toHaveTextContent(formatConversationListTime(updatedAt, 'en-US'))
    expect(time).toHaveAttribute('title', formatMediumDateTime(updatedAt, 'en-US'))
    expect(time).toHaveAttribute('datetime', new Date(updatedAt).toISOString())
    expect(renders).toHaveBeenCalledTimes(1)
    expect(renderProject).not.toHaveBeenCalled()
    renders.mockClear()
    act(() => store.set([{ ...initial, updatedAt: updatedAt + 1000 }]))
    expect(renders).not.toHaveBeenCalled()
  })

  it.each(['en-US', 'zh-CN'] as const)('shows actual update times in %s without using visits or hydrating task-only rows', async (locale) => {
    await i18n.changeLanguage('en-US')
    const now = new Date(2026, 9, 4, 14, 30).getTime()
    vi.spyOn(Date, 'now').mockReturnValue(now)
    const times = [now - 60_000, new Date(2026, 8, 2, 10).getTime(), new Date(2025, 8, 2, 10).getTime()]
    const conversations = times.map((time, i) => conversation(`Chat ${i}`, local.id, time))
    const activity: ConversationActivity = { conversationId: 'task-only', projectId: local.id,
      projectName: local.name, title: 'Task without summary', status: 'running' }
    const original = window.goodbuddy
    const get = vi.fn(), listSummaries = vi.fn()
    Object.defineProperty(window, 'goodbuddy', { configurable: true, value: { conversations: { get, listSummaries } } })
    try {
      const { store } = setup({ conversations, activities: [activity] })
      act(() => { store.rememberOpened('Chat 2'); store.recordActivityStatuses([{ ...activity, status: 'completed' }]) })
      fireEvent.click(screen.getByRole('button', { name: 'Current project' }))
      await act(() => i18n.changeLanguage(locale))
      for (const [i, updatedAt] of times.entries()) {
        const time = screen.getByRole('button', { name: new RegExp(`^Chat ${i} `) }).querySelector('time')!
        expect(time).toHaveTextContent(formatConversationListTime(updatedAt, locale))
        expect(time).toHaveAttribute('title', formatMediumDateTime(updatedAt, locale))
        expect(time).toHaveAttribute('datetime', new Date(updatedAt).toISOString())
      }
      expect(screen.getByRole('button', { name: /^Task without summary/ }).querySelector('time')).toBeNull()
      expect(store.getActivityTimes().get('Chat 2')).toBeGreaterThan(times[2]!)
      expect(get).not.toHaveBeenCalled()
      expect(listSummaries).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(window, 'goodbuddy', { configurable: true, value: original })
    }
  })

  it('records activity transitions while closed and promotes task-only completions when opened', async () => {
    await i18n.changeLanguage('en-US')
    const conversations = Array.from({ length: 12 }, (_, i) => conversation(`Recent ${i}`, local.id, 1000 - i))
    const activity: ConversationActivity = { conversationId: 'task-only', projectId: local.id,
      projectName: local.name, title: 'Older background task', status: 'running' }
    const { rerender, props, store } = setup({ conversations, activities: [activity] })
    rerender(<ProjectSwitcher {...props} activities={[{ ...activity, status: 'completed' }]} />)
    expect(store.getActivityTimes().get(activity.conversationId)).toBeGreaterThan(1000)
    fireEvent.click(screen.getByRole('button', { name: 'Current project' }))
    const rows = within(screen.getByRole('list', { name: 'Conversations' })).getAllByRole('button')
    expect(rows).toHaveLength(10)
    expect(rows[0]).toHaveTextContent(activity.title)
  })

  it('keeps a long completed list bounded and lets the keyboard open its last exact ID', async () => {
    await i18n.changeLanguage('en-US')
    const conversations = Array.from({ length: 300 }, (_, i) => conversation(`Result ${i}`, local.id, 1000 - i))
    const activities: ConversationActivity[] = conversations.map((row) => ({ conversationId: row.id, projectId: local.id,
      projectName: local.name, title: row.title, status: 'completed' }))
    const { actions } = setup({ conversations, activities })
    fireEvent.click(screen.getByRole('button', { name: 'Current project' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Filter conversation status' })).getByRole('button', { name: 'Completed' }))
    const list = screen.getByRole('list', { name: 'Conversations' })
    expect(within(list).getAllByRole('button').length).toBeLessThan(120)
    fireEvent.keyDown(list, { key: 'End' })
    const last = within(list).getByRole('button', { name: /^Result 299 .* Completed$/ })
    expect(last).toHaveFocus()
    expect(last.closest('[role="listitem"]')).toHaveAttribute('aria-setsize', '300')
    fireEvent.click(last)
    expect(actions.onOpenConversation).toHaveBeenCalledExactlyOnceWith('Result 299')
  })
})
