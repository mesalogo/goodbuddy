import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ProjectActivity, ProjectActivityCompactCounts, ProjectActivityCounts } from './ProjectActivity'
import type { ConversationActivity } from './conversation-activity'
import { isBrowserViewportOccluded } from './browser-viewport-occlusion'
import { workspace } from './i18n/locales/en-US/workspace'
import { workspace as chineseWorkspace } from './i18n/locales/zh-CN/workspace'
import type { AssistantProject } from '../../shared/assistant-contracts'

const i18n = createInstance()
void i18n.init({ lng: 'en', initImmediate: false, resources: { en: { workspace } } })

const activities: ConversationActivity[] = [
  { conversationId: 'running', projectId: 'local', projectName: 'Local', title: 'Build', status: 'running' },
  { conversationId: 'remote-run', projectId: 'remote', projectName: 'Remote', title: 'Deploy', status: 'running' },
  { conversationId: 'question', projectId: 'remote', projectName: 'Remote', title: 'Choose target', status: 'question' },
  { conversationId: 'approval', projectId: 'remote', projectName: 'Remote', title: 'Approve command', status: 'approval' },
  { conversationId: 'unloaded', projectName: 'No project', title: 'Background task', status: 'attention' }
]

function view(rows = activities, onOpenConversation = vi.fn(), projects?: AssistantProject[], visible = true): React.JSX.Element {
  return <I18nextProvider i18n={i18n}>
    <div className="app-shell">
      <button type="button">Destination</button>
      <ProjectActivity activities={rows} onOpenConversation={onOpenConversation} projects={projects} visible={visible} />
    </div>
  </I18nextProvider>
}

function open(): HTMLButtonElement {
  const trigger = screen.getByRole<HTMLButtonElement>('button', { name: /All project activity/ })
  fireEvent.click(trigger)
  return trigger
}

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('ProjectActivity', () => {
  it('hides the idle summary and zero counts', () => {
    render(view([]))
    expect(screen.queryByRole('button', { name: /All project activity/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    const { container } = render(<I18nextProvider i18n={i18n}><ProjectActivityCounts attention={0} running={0} /></I18nextProvider>)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows compact counts as dots with numbers and keeps the wording in the tooltip and accessible text', () => {
    const { container } = render(<I18nextProvider i18n={i18n}>
      <button type="button"><ProjectActivityCompactCounts attention={2} running={3} completed={1} /></button>
      <ProjectActivityCompactCounts attention={0} running={0} />
    </I18nextProvider>)
    const label = '2 need attention 3 running 1 completed'
    expect(screen.getByRole('button')).toHaveAccessibleName(label)
    expect(screen.getByTitle(label)).toBeInTheDocument()
    const visible = [...container.querySelectorAll('.project-activity__counts > [aria-hidden="true"]')]
    expect(visible.map((count) => [count.className, count.textContent])).toEqual([
      ['project-activity__attention', '2'], ['project-activity__running', '3'], ['project-activity__completed', '1']
    ])
    expect(visible.every((count) => count.querySelector('.project-activity__dot'))).toBe(true)
  })

  it('shows authoritative counts, stable projects and attention-first conversations', () => {
    render(view())
    expect(open()).toHaveAccessibleName('All project activity: 3 need attention, 2 running')
    const menu = screen.getByRole('menu', { name: 'All project activity' })
    expect(within(menu).getAllByRole('menuitem').map((row) => row.textContent)).toEqual([
      'Local  1 running', 'Remote 2 need attention 1 running', 'No project 1 need attention '
    ])
    fireEvent.click(screen.getByRole('menuitem', { name: /Remote/ }))
    expect(within(screen.getByRole('menu', { name: 'Remote' })).getAllByRole('menuitem').map((row) => row.textContent))
      .toEqual(['Choose target Waiting for your answer', 'Approve command Waiting for approval', 'Deploy Running'])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.querySelector<HTMLElement>('.app-shell')?.inert).not.toBe(true)
  })

  it('uses project metadata order and keeps SSH hosts grouped regardless of activity priority', () => {
    const projects = [
      { id: 'remote', name: 'Remote', kind: 'user', executionSpace: { kind: 'ssh', hostId: 'host-a' } },
      { id: 'channel', name: 'Channel', kind: 'channel', executionSpace: { kind: 'local' } },
      { id: 'local', name: 'Local', kind: 'user', executionSpace: { kind: 'local' } },
      { id: 'other-host', name: 'Other host', kind: 'user', executionSpace: { kind: 'ssh', hostId: 'host-b' } },
      { id: 'same-host', name: 'Same host', kind: 'user', executionSpace: { kind: 'ssh', hostId: 'host-a' } }
    ] as AssistantProject[]
    render(view([...activities, ...projects.slice(1).filter((p) => p.id !== 'local').map((p) => ({
      conversationId: p.id, projectId: p.id, projectName: p.name, title: p.id, status: 'running' as const
    }))], vi.fn(), projects))
    open()
    expect(screen.getAllByRole('menuitem').map((row) => row.querySelector('.project-activity__identity > span')?.textContent))
      .toEqual(['Local', 'Remote', 'Same host', 'Other host', 'Channel', 'No project'])
  })

  it('counts completed separately and orders attention, running, then completed within a project', () => {
    const completed: ConversationActivity = {
      conversationId: 'completed', projectId: 'remote', projectName: 'Remote', title: 'Release notes', status: 'completed'
    }
    render(view([completed, ...activities]))
    const trigger = open()
    expect(trigger).toHaveAccessibleName('All project activity: 3 need attention, 2 running, 1 completed')
    expect(Array.from(trigger.querySelectorAll('.project-activity__counts > span'), (count) => count.textContent))
      .toEqual(['3 need attention', '2 running', '1 completed'])
    const remote = screen.getByRole('menuitem', { name: 'Remote 2 need attention 1 running 1 completed' })
    fireEvent.click(remote)
    const rows = within(screen.getByRole('menu', { name: 'Remote' })).getAllByRole('menuitem')
    expect(rows.map((row) => row.textContent)).toEqual([
      'Choose target Waiting for your answer', 'Approve command Waiting for approval', 'Deploy Running', 'Release notes Completed'
    ])
    expect(rows[3]!.querySelector('.project-activity__completed .lucide-check')).toBeInTheDocument()
    expect(rows[3]!.querySelector('.project-activity__attention')).not.toBeInTheDocument()
    fireEvent.keyDown(rows[0]!, { key: 'End' })
    expect(rows[3]).toHaveFocus()
  })

  it.each([
    { language: 'en', resource: workspace, title: 'All project activity', count: '1 completed', status: 'Completed' },
    { language: 'zh', resource: chineseWorkspace, title: '全项目活动', count: '1 个已完成', status: '已完成' }
  ])('keeps completed-only activity navigable in $language and closes before opening the conversation', ({ language, resource, title, count, status }) => {
    const localized = createInstance()
    void localized.init({ lng: language, initImmediate: false, resources: { [language]: { workspace: resource } } })
    const onOpen = vi.fn(() => {
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      expect(trigger).toHaveFocus()
    })
    render(<I18nextProvider i18n={localized}>
      <ProjectActivity activities={[{
        conversationId: 'completed-only', projectId: 'remote', projectName: 'Remote', title: 'Release notes', status: 'completed'
      }]} onOpenConversation={onOpen} />
    </I18nextProvider>)
    const trigger = screen.getByRole('button', { name: new RegExp(title) })
    expect(within(trigger).getByText(count)).toBeInTheDocument()
    expect(trigger.querySelector('.project-activity__attention')).not.toBeInTheDocument()
    expect(trigger.querySelector('.project-activity__running')).not.toBeInTheDocument()
    expect(trigger.querySelector('.project-activity__completed .lucide-check')).toBeInTheDocument()
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    const project = screen.getByRole('menuitem', { name: `Remote ${count}` })
    expect(project).toHaveFocus()
    fireEvent.keyDown(project, { key: 'ArrowRight' })
    const conversation = screen.getByRole('menuitem', { name: `Release notes ${status}` })
    expect(conversation).toHaveFocus()
    fireEvent.click(conversation)
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('completed-only')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })

  it('navigates arrows, Home/End, Enter and two-stage Escape before the sidebar listener', () => {
    render(view())
    const sidebarEscape = vi.fn()
    document.addEventListener('keydown', sidebarEscape)
    const trigger = open()
    const local = screen.getByRole('menuitem', { name: /Local/ })
    const remote = screen.getByRole('menuitem', { name: /Remote/ })
    expect(local).toHaveFocus()
    fireEvent.keyDown(local, { key: 'ArrowDown' })
    expect(remote).toHaveFocus()
    fireEvent.keyDown(remote, { key: 'ArrowRight' })
    const first = screen.getByRole('menuitem', { name: 'Choose target Waiting for your answer' })
    expect(first).toHaveFocus()
    fireEvent.keyDown(first, { key: 'End' })
    expect(screen.getByRole('menuitem', { name: 'Deploy Running' })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(screen.getByRole('menuitem', { name: 'Approve command Waiting for approval' })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    expect(first).toHaveFocus()
    sidebarEscape.mockClear()
    fireEvent.keyDown(first, { key: 'Escape' })
    expect(remote).toHaveFocus()
    expect(screen.queryByRole('menu', { name: 'Remote' })).not.toBeInTheDocument()
    fireEvent.keyDown(remote, { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(sidebarEscape).not.toHaveBeenCalled()
    document.removeEventListener('keydown', sidebarEscape)
  })

  it('navigates the exact unloaded conversation after closing without stealing destination focus', () => {
    const onOpen = vi.fn(() => {
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      screen.getByRole('button', { name: 'Destination' }).focus()
    })
    render(view(activities, onOpen))
    open()
    fireEvent.click(screen.getByRole('menuitem', { name: /No project/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Background task Needs attention' }))
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('unloaded')
    expect(screen.getByRole('button', { name: 'Destination' })).toHaveFocus()
  })

  it('keeps the submenu open across the adjoining pointer boundary', () => {
    render(view())
    open()
    const remote = screen.getByRole('menuitem', { name: /Remote/ })
    // jsdom does not provide PointerEvent's pointerType.
    const event = new MouseEvent('pointerover', { bubbles: true })
    Object.defineProperty(event, 'pointerType', { value: 'mouse' })
    fireEvent(remote, event)
    const menu = screen.getByRole('menu', { name: 'Remote' })
    fireEvent.pointerLeave(remote)
    fireEvent.pointerEnter(menu)
    expect(menu).toBeInTheDocument()
    expect(remote).toHaveAttribute('aria-expanded', 'true')
  })

  it('dismisses on outside pointer, focus, Tab and toggle with focus restoration', () => {
    render(view())
    const trigger = open()
    fireEvent.pointerDown(document.body)
    expect(trigger).toHaveFocus()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    open()
    act(() => screen.getByRole('button', { name: 'Destination' }).focus())
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Destination' })).toHaveFocus()
    open()
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    open()
    fireEvent.click(trigger)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('preserves live focus and recovers when the selected project drains', () => {
    const { rerender } = render(view())
    open()
    fireEvent.click(screen.getByRole('menuitem', { name: /Remote/ }))
    const row = screen.getByRole('menuitem', { name: 'Choose target Waiting for your answer' })
    rerender(view(activities.filter((activity) => activity.status !== 'running')))
    expect(row).toHaveFocus()
    rerender(view(activities.filter((activity) => activity.projectId === 'local')))
    expect(screen.getByRole('menuitem', { name: /Local/ })).toHaveFocus()
    rerender(view([]))
    expect(screen.queryByRole('button', { name: /All project activity/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    rerender(view())
    expect(screen.getByRole('button', { name: /All project activity/ })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('closes when the sidebar is hidden', () => {
    const { rerender } = render(view())
    open()
    rerender(view(activities, vi.fn(), undefined, false))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('positions beside the anchor, falls left and drills down in a narrow viewport', () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(900)
    render(view())
    const trigger = screen.getByRole('button', { name: /All project activity/ })
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(new DOMRect(600, 100, 200, 32))
    open()
    const menu = screen.getByRole('menu', { name: 'All project activity' })
    fireEvent.click(screen.getByRole('menuitem', { name: /Remote/ }))
    expect(menu).toHaveAttribute('data-left', 'true')
    expect(menu.style.left).toBe('600px')
    expect(screen.getByRole('menu', { name: 'Remote' }).style.left).toBe('336px')
    expect(menu.style.top).toBe('136px')
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(400)
    fireEvent(window, new Event('resize'))
    expect(menu).toHaveAttribute('data-compact', 'true')
    expect(menu.style.width).toBe('264px')
    fireEvent.click(screen.getByRole('button', { name: 'Back to projects' }))
    expect(screen.getByRole('menuitem', { name: /Remote/ })).toHaveFocus()
    expect(menu).toHaveAttribute('data-submenu', 'false')
  })

  it('clamps a tall submenu independently without moving or widening the project menu', () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1000)
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(600)
    render(view())
    const trigger = screen.getByRole('button', { name: /All project activity/ })
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(new DOMRect(24, 300, 240, 32))
    open()
    const menu = screen.getByRole('menu', { name: 'All project activity' })
    vi.spyOn(menu, 'offsetHeight', 'get').mockReturnValue(200)
    const remote = screen.getByRole('menuitem', { name: /Remote/ })
    vi.spyOn(remote, 'getBoundingClientRect').mockReturnValue(new DOMRect(32, 410, 248, 52))
    fireEvent.click(remote)
    const sessions = screen.getByRole('menu', { name: 'Remote' })
    vi.spyOn(sessions, 'offsetHeight', 'get').mockReturnValue(100)
    fireEvent(window, new Event('resize'))
    expect(sessions.style.top).toBe('410px')
    vi.spyOn(sessions, 'offsetHeight', 'get').mockReturnValue(480)
    fireEvent(window, new Event('resize'))
    expect(sessions.style.top).toBe('104px')
    expect(sessions.style.left).toBe('288px')
    expect(menu.style.top).toBe('336px')
    expect(menu.style.left).toBe('24px')
    expect(menu.style.width).toBe('264px')
  })

  it('drills down when neither side of the project menu can fit a submenu', () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(640)
    render(view())
    const trigger = screen.getByRole('button', { name: /All project activity/ })
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(new DOMRect(200, 100, 200, 32))
    open()
    fireEvent.click(screen.getByRole('menuitem', { name: /Remote/ }))
    expect(screen.getByRole('menu', { name: 'All project activity' })).toHaveAttribute('data-compact', 'true')
    const sessions = screen.getByRole('menu', { name: 'Remote' })
    expect(sessions.style.left).toBe('')
    expect(sessions.style.top).toBe('')
  })

  it('uses shared native-browser occlusion only where menus intersect the viewport', () => {
    render(view())
    open()
    const menu = screen.getByRole('menu')
    vi.spyOn(menu, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 10, 264, 200))
    const host = screen.getByRole('button', { name: 'Destination' })
    expect(isBrowserViewportOccluded(host, new DOMRect(200, 10, 500, 500))).toBe(true)
    expect(isBrowserViewportOccluded(host, new DOMRect(400, 10, 500, 500))).toBe(false)
    fireEvent.click(screen.getByRole('menuitem', { name: /Remote/ }))
    vi.spyOn(screen.getByRole('menu', { name: 'Remote' }), 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(274, 60, 264, 480))
    expect(isBrowserViewportOccluded(host, new DOMRect(400, 300, 500, 500))).toBe(true)
  })
})
