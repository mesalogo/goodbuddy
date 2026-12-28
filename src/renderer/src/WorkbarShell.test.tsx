import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from '@testing-library/react'
import {
  useEffect,
  useState,
  type ReactNode
} from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  WorkbarTabInstance,
  WorkbarTargetRef
} from '../../shared/workbar-contracts'
import {
  DEFAULT_WORKBAR_INSTANCES,
  WorkbarShell,
  type WorkbarInstanceCreateRequest
} from './WorkbarShell'
import { readStylesheetBundle } from './stylesheet-bundle'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const terminalOne: WorkbarTabInstance = {
  id: '20000000-0000-4000-8000-000000000001',
  appId: 'terminal',
  title: '终端 · 本机 1',
  targetRef: { type: 'local' }
}
const stylesheet = readStylesheetBundle()

function ControlledShell({
  initialInstances = DEFAULT_WORKBAR_INSTANCES,
  onCreate = vi.fn(),
  onClose,
  onTerminalTarget = vi.fn((): WorkbarTargetRef => ({
    type: 'local'
  }))
}: {
  initialInstances?: readonly WorkbarTabInstance[]
  onCreate?: (request: WorkbarInstanceCreateRequest) => void
  onClose?: (instance: WorkbarTabInstance) => boolean | void | Promise<boolean | void>
  onTerminalTarget?: () =>
    | WorkbarTargetRef
    | Promise<WorkbarTargetRef>
}): ReactNode {
  const [instances, setInstances] = useState(initialInstances)
  const [activeId, setActiveId] = useState(
    initialInstances[0]?.id ?? null
  )

  return (
    <>
      <output data-testid="active-workbar-instance">
        {activeId ?? 'none'}
      </output>
      <WorkbarShell
        activeInstanceId={activeId}
        instances={instances}
        onActiveInstanceChange={setActiveId}
        onCloseInstance={async (instance) => {
          const accepted = await onClose?.(instance)
          if (accepted === false) return false
          setInstances((current) =>
            current.filter((candidate) => candidate.id !== instance.id)
          )
          return true
        }}
        onCreateInstance={onCreate}
        onResolveTerminalTarget={onTerminalTarget}
        renderPanel={(instance) => <p>{instance.title}内容</p>}
      />
    </>
  )
}

describe('WorkbarShell', () => {
  it('preserves task state and latest props while keeping hidden terminal and browser effects live', () => {
    const stopped = vi.fn()
    function Panel({ id, value }: { id: string; value: string }): ReactNode {
      const [count, setCount] = useState(0)
      useEffect(() => () => stopped(id), [id])
      return <button onClick={() => setCount(count + 1)}>{id}:{value}:{count}</button>
    }
    const props = {
      instances: [...DEFAULT_WORKBAR_INSTANCES, terminalOne],
      onActiveInstanceChange: vi.fn(), onCloseInstance: vi.fn(), onCreateInstance: vi.fn(),
      onResolveTerminalTarget: (): WorkbarTargetRef => ({ type: 'local' })
    }
    const panel = (value: string) => (instance: WorkbarTabInstance): ReactNode =>
      <Panel id={instance.appId} value={value} />
    const { rerender } = render(<WorkbarShell {...props}
      activeInstanceId={DEFAULT_WORKBAR_INSTANCES[0]!.id} renderPanel={panel('old')} />)
    fireEvent.click(screen.getByRole('button', { name: 'tasks:old:0' }))
    rerender(<WorkbarShell {...props} activeInstanceId={terminalOne.id} renderPanel={panel('new')} />)
    expect(stopped).toHaveBeenCalledWith('tasks')
    expect(stopped).not.toHaveBeenCalledWith('terminal')
    expect(stopped).not.toHaveBeenCalledWith('browser')
    rerender(<WorkbarShell {...props}
      activeInstanceId={DEFAULT_WORKBAR_INSTANCES[0]!.id} renderPanel={panel('latest')} />)
    expect(screen.getByRole('button', { name: 'tasks:latest:1' })).toBeVisible()
    expect(stopped).not.toHaveBeenCalledWith('terminal')
    expect(stopped).not.toHaveBeenCalledWith('browser')
  })

  it('shows overflow controls, scrolls without switching tabs, and hides them after widening', () => {
    let resize = (): void => {}
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback }
      observe(): void {}
      disconnect(): void {}
    })
    render(<ControlledShell />)
    expect(screen.queryByRole('button', { name: '向左滚动标签栏' })).toBeNull()
    const list = screen.getByRole('tablist')
    const strip = list.parentElement!
    const scroll = strip.parentElement!
    const row = scroll.parentElement!
    let rowWidth = 340
    let viewportWidth = 230
    let left = 0
    Object.defineProperty(row, 'clientWidth', { get: () => rowWidth })
    Object.defineProperty(strip, 'scrollWidth', { get: () => 600 })
    Object.defineProperty(scroll, 'scrollWidth', { get: () => 600 })
    Object.defineProperty(scroll, 'clientWidth', { get: () => viewportWidth })
    Object.defineProperty(scroll, 'scrollLeft', {
      get: () => left,
      set: (value: number) => { left = Math.max(0, Math.min(600 - viewportWidth, value)) }
    })
    act(() => resize())
    const previous = screen.getByRole('button', { name: '向左滚动标签栏' })
    const next = screen.getByRole('button', { name: '向右滚动标签栏' })
    expect(previous).toBeDisabled()
    expect(next).toBeEnabled()
    fireEvent.click(next)
    expect(left).toBe(184)
    expect(previous).toBeEnabled()
    fireEvent.click(next)
    fireEvent.click(next)
    expect(next).toBeDisabled()
    expect(screen.getByRole('tab', { name: '任务中心' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(previous)
    expect(left).toBe(186)
    expect(next).toBeEnabled()
    left = 0
    fireEvent.scroll(scroll)
    expect(previous).toBeDisabled()
    const add = screen.getByRole('button', { name: '打开工作栏应用' })
    expect(add.parentElement).toBe(row.parentElement)
    expect(row.nextElementSibling).toBe(add)
    expect(scroll).not.toContainElement(add)
    expect(row.firstElementChild).toBe(previous)
    expect(row.lastElementChild).toBe(next)
    rowWidth = 800
    viewportWidth = 600
    act(() => resize())
    expect(screen.queryByRole('button', { name: '向右滚动标签栏' })).toBeNull()
  })

  it('reveals an activated tab outside the scroll viewport', () => {
    render(<ControlledShell />)
    const scroll = screen.getByRole('tablist').parentElement!.parentElement!
    const workspace = screen.getByRole('tab', { name: '工作区' })
    vi.spyOn(scroll, 'getBoundingClientRect').mockReturnValue({ left: 20, right: 220 } as DOMRect)
    vi.spyOn(workspace.parentElement!, 'getBoundingClientRect').mockReturnValue({ left: 200, right: 320 } as DOMRect)
    fireEvent.click(workspace)
    expect(scroll.scrollLeft).toBe(100)
    expect(workspace).toHaveAttribute('aria-selected', 'true')
  })

  it('keeps tabs and their controls rounded', () => {
    expect(stylesheet).toMatch(
      /\.workbar-shell__tab-item\s*\{[^}]*border-radius:\s*var\(--radius-control\) var\(--radius-control\) 0 0;/u
    )
    expect(stylesheet).toMatch(
      /\.workbar-shell__tab-close,\s*\n\.workbar-shell__add\s*\{[^}]*border-radius:\s*var\(--radius-control\);/u
    )
  })

  it('keeps the close control background transparent when a tab reveals it', () => {
    expect(stylesheet).toMatch(
      /\.workbar-shell__tab-close\s*\{[^}]*background:\s*transparent;/u
    )
  })

  it('provides fixed defaults plus a browser tab and keeps add outside the tablist', () => {
    render(<ControlledShell />)

    const tablist = screen.getByRole('tablist', {
      name: '已打开的工作栏应用'
    })
    expect(within(tablist).getAllByRole('tab')).toHaveLength(3)
    expect(within(tablist).getAllByRole('tab').map((tab) => tab.textContent))
      .toEqual(DEFAULT_WORKBAR_INSTANCES.map((instance) => instance.title))
    expect(
      within(tablist).queryByRole('button', {
        name: '打开工作栏应用'
      })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: '打开工作栏应用' })
    ).toBeVisible()
    expect(tablist.parentElement!.parentElement).toHaveClass(
      'workbar-shell__tab-scroll'
    )
    expect(
      screen.getByRole('tab', { name: '任务中心' }).parentElement
    ).toHaveClass('workbar-shell__tab-item--active')
    expect(
      screen.getByRole('tab', { name: '工作区' }).parentElement
    ).not.toHaveClass('workbar-shell__tab-item--active')
  })

  it('pins tasks and workspace in supplied layouts and navigates in displayed order', () => {
    const [tasks, workspace, browser] = DEFAULT_WORKBAR_INSTANCES
    render(
      <ControlledShell
        initialInstances={[terminalOne, workspace!, tasks!, browser!]}
      />
    )

    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((tab) => tab.textContent)).toEqual(
      [tasks!, workspace!, terminalOne, browser!].map((instance) => instance.title)
    )
    expect(tabs[2]).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(tabs[2]!, { key: 'Home' })
    expect(tabs[0]).toHaveFocus()
    fireEvent.keyDown(tabs[0]!, { key: 'ArrowRight' })
    expect(tabs[1]).toHaveFocus()
    fireEvent.keyDown(tabs[1]!, { key: 'ArrowRight' })
    expect(tabs[2]).toHaveFocus()
  })

  it('does not expose close controls for fixed tabs', () => {
    render(<ControlledShell />)

    expect(
      screen.queryByRole('button', { name: '关闭任务中心' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: '关闭工作区' })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: '关闭浏览器' })
    ).toBeInTheDocument()
  })

  it('opens the catalog, focuses its first choice, and restores add-button focus on Escape', async () => {
    render(<ControlledShell />)
    const addButton = screen.getByRole('button', {
      name: '打开工作栏应用'
    })

    fireEvent.click(addButton)
    const firstChoice = screen
      .getByText('浏览器', { selector: 'strong' })
      .closest('button')!
    await waitFor(() => expect(firstChoice).toHaveFocus())
    expect(screen.queryByText('任务中心', { selector: 'strong' })).not.toBeInTheDocument()
    expect(screen.queryByText('工作区', { selector: 'strong' })).not.toBeInTheDocument()
    expect(document.querySelector('.workbar-shell__catalog-copy small')).not.toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: '新建工作栏应用' })
    ).toBeInTheDocument()

    fireEvent.keyDown(firstChoice, { key: 'Escape' })
    await waitFor(() => expect(addButton).toHaveFocus())
    expect(
      screen.queryByRole('heading', { name: '新建工作栏应用' })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('tab', { name: '任务中心' })
    ).toHaveAttribute('aria-selected', 'true')
  })

  it('focuses an existing single instance instead of requesting a duplicate', async () => {
    const onCreate = vi.fn()
    render(<ControlledShell onCreate={onCreate} initialInstances={[
      ...DEFAULT_WORKBAR_INSTANCES,
      { id: 'notes-instance', appId: 'notes', title: '笔记' }
    ]} />)

    fireEvent.click(
      screen.getByRole('button', { name: '打开工作栏应用' })
    )
    fireEvent.click(
      screen
        .getByText('笔记', { selector: 'strong' })
        .closest('button')!
    )

    const workspaceTab = screen.getByRole('tab', {
      name: '笔记'
    })
    await waitFor(() => expect(workspaceTab).toHaveFocus())
    expect(workspaceTab).toHaveAttribute('aria-selected', 'true')
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('resolves the current terminal target for every multiple-instance creation', async () => {
    const onCreate = vi.fn()
    const onTerminalTarget = vi.fn((): WorkbarTargetRef => ({
      type: 'local'
    }))
    render(
      <ControlledShell
        initialInstances={[...DEFAULT_WORKBAR_INSTANCES, terminalOne]}
        onCreate={onCreate}
        onTerminalTarget={onTerminalTarget}
      />
    )

    for (let count = 1; count <= 2; count += 1) {
      fireEvent.click(
        screen.getByRole('button', {
          name: '打开工作栏应用'
        })
      )
      fireEvent.click(
        screen.getByRole('button', { name: /^终端/u })
      )
      await waitFor(() =>
        expect(onCreate).toHaveBeenCalledTimes(count)
      )
    }

    expect(onTerminalTarget).toHaveBeenCalledTimes(2)
    expect(onCreate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        appId: 'terminal',
        targetRef: { type: 'local' }
      })
    )
  })

  it('allows another browser instance to be requested', () => {
    const onCreate = vi.fn()
    render(<ControlledShell onCreate={onCreate} />)

    fireEvent.click(
      screen.getByRole('button', { name: '打开工作栏应用' })
    )
    fireEvent.click(
      screen.getByText('浏览器', { selector: 'strong' }).closest('button')!
    )

    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ appId: 'browser' })
    )
  })

  it('supports roving Arrow, Home, and End navigation', () => {
    render(<ControlledShell />)
    const tasks = screen.getByRole('tab', { name: '任务中心' })

    tasks.focus()
    fireEvent.keyDown(tasks, { key: 'ArrowRight' })
    const workspace = screen.getByRole('tab', { name: '工作区' })
    expect(workspace).toHaveFocus()
    expect(workspace).toHaveAttribute('tabindex', '0')

    fireEvent.keyDown(workspace, { key: 'End' })
    const browser = screen.getByRole('tab', { name: '浏览器' })
    expect(browser).toHaveFocus()

    fireEvent.keyDown(browser, { key: 'Home' })
    expect(tasks).toHaveFocus()
  })

  it('closes an active closable tab, activates its neighbor, and restores focus', async () => {
    render(
      <ControlledShell
        initialInstances={[...DEFAULT_WORKBAR_INSTANCES, terminalOne]}
      />
    )
    const browser = screen.getByRole('tab', { name: '浏览器' })
    fireEvent.click(browser)
    fireEvent.click(
      screen.getByRole('button', { name: '关闭浏览器' })
    )

    const terminal = screen.getByRole('tab', { name: terminalOne.title })
    await waitFor(() => expect(terminal).toHaveFocus())
    expect(terminal).toHaveAttribute('aria-selected', 'true')
    expect(
      screen.queryByRole('tab', { name: '浏览器' })
    ).not.toBeInTheDocument()
  })

  it('keeps the current active tab focused when a background tab closes', async () => {
    render(<ControlledShell />)
    const tasks = screen.getByRole('tab', { name: '任务中心' })
    fireEvent.click(
      screen.getByRole('button', { name: '关闭浏览器' })
    )

    await waitFor(() => expect(tasks).toHaveFocus())
    expect(tasks).toHaveAttribute('aria-selected', 'true')
  })

  it('does not steal the selected tab after an asynchronous close decision', async () => {
    let finish!: (accepted: boolean) => void
    render(<ControlledShell onClose={() => new Promise<boolean>(resolve => { finish = resolve })} />)
    fireEvent.click(screen.getByRole('tab', { name: '浏览器' }))
    fireEvent.click(screen.getByRole('button', { name: '关闭浏览器' }))
    const tasks = screen.getByRole('tab', { name: '任务中心' })
    fireEvent.click(tasks)
    await act(async () => { finish(true) })
    expect(tasks).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('tab', { name: '浏览器' })).toBeNull()
  })

  it('retains an instance when its close operation rejects', async () => {
    const onClose = vi.fn(async () => {
      throw new Error('Close denied')
    })
    render(
      <ControlledShell
        initialInstances={[terminalOne]}
        onClose={onClose}
      />
    )

    fireEvent.click(
      screen.getByRole('button', { name: `关闭${terminalOne.title}` })
    )

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(screen.getByRole('tab', { name: terminalOne.title }))
      .toBeInTheDocument()
  })

  it('shows the empty state while preserving the add command after the last close', async () => {
    render(
      <ControlledShell initialInstances={[terminalOne]} />
    )
    fireEvent.click(
      screen.getByRole('button', { name: `关闭${terminalOne.title}` })
    )

    const addButton = screen.getByRole('button', {
      name: '打开工作栏应用'
    })
    await waitFor(() => expect(addButton).toHaveFocus())
    expect(
      screen.getByText('还没有打开的工作栏应用')
    ).toBeInTheDocument()
    expect(screen.getByTestId('active-workbar-instance')).toHaveTextContent(
      'none'
    )
    expect(addButton).toBeVisible()
  })

  it('puts its tab row into a cell and selects no tab while the conversation is in front', async () => {
    const slot = document.body.appendChild(document.createElement('div'))
    const [tasks, workspace, browser] = DEFAULT_WORKBAR_INSTANCES
    const onActive = vi.fn()
    const onCollapsed = vi.fn()
    function CellShell(): ReactNode {
      const [collapsed, setCollapsed] = useState(true)
      const [activeId, setActiveId] = useState<string | null>(browser!.id)
      return <WorkbarShell
        activeInstanceId={activeId}
        collapsed={collapsed}
        instances={DEFAULT_WORKBAR_INSTANCES}
        isTabVisible={(instance) => instance.id !== workspace!.id}
        onActiveInstanceChange={(id) => { onActive(id); setActiveId(id) }}
        onCloseInstance={vi.fn()}
        onCollapsedChange={(value) => { onCollapsed(value); setCollapsed(value) }}
        onCreateInstance={vi.fn()}
        onResolveTerminalTarget={() => ({ type: 'local' })}
        renderPanel={(instance) => <p>{instance.title}内容</p>}
        tabContainer={slot}
      />
    }
    render(<CellShell />)
    const tabs = within(slot).getAllByRole('tab')
    expect(tabs.map((tab) => tab.textContent)).toEqual([tasks!.title, browser!.title])
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'false'])
    expect(within(slot).queryByRole('button', { name: '关闭浏览器' })).toBeNull()

    // With no tab selected the arrows only move the focus.
    tabs[0]!.focus()
    fireEvent.keyDown(tabs[0]!, { key: 'ArrowRight' })
    expect(tabs[1]).toHaveFocus()
    fireEvent.keyDown(tabs[1]!, { key: 'ArrowLeft', altKey: true })
    expect(tabs[1]).toHaveFocus()
    expect(onActive).not.toHaveBeenCalled()

    // Cancelling the catalog returns to the conversation it was opened from.
    const add = within(slot).getByRole('button', { name: '打开工作栏应用' })
    fireEvent.click(add)
    expect(onCollapsed).toHaveBeenLastCalledWith(false)
    fireEvent.click(add)
    expect(onCollapsed).toHaveBeenLastCalledWith(true)
    await waitFor(() => expect(add).toHaveFocus())

    fireEvent.click(tabs[1]!)
    expect(onCollapsed).toHaveBeenLastCalledWith(false)
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true')
    expect(within(slot).getByRole('button', { name: '关闭浏览器' })).toBeInTheDocument()
    slot.remove()
  })
})
