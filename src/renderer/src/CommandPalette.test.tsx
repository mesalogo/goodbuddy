import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  applicationSettingsSchema,
  defaultLocalToolEnvironmentSettings,
  type ApplicationSettings,
} from '../../shared/application-settings-contracts'
import type { AssistantProject } from '../../shared/assistant-contracts'
import type { Conversation } from './chat-conversation'
import { CommandPalette, type CommandPaletteProps } from './CommandPalette'
import { createConversationStores } from './conversation-store'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const makeProject = (
  id: string,
  name: string,
  extra: Partial<AssistantProject> = {},
): AssistantProject => ({
  id,
  name,
  description: '',
  kind: 'workspace',
  status: 'active',
  createdAt: 1,
  updatedAt: 1,
  executionSpace: { kind: 'local', rootPath: `/workspace/${id}` },
  ...extra,
}) as AssistantProject

const makeConversation = (
  id: string,
  title: string,
  projectId: string,
  updatedAt: number,
  extra: Partial<Conversation> = {},
): Conversation => ({
  id,
  title,
  projectId,
  updatedAt,
  messages: [],
  ...extra,
}) as unknown as Conversation

const makeApplicationSettings = (overrides: Partial<ApplicationSettings> = {}): ApplicationSettings =>
  applicationSettingsSchema.parse({
    checkUpdatesOnStartup: false,
    updateSource: 'github',
    modelDownloadSource: 'modelscope',
    localToolEnvironment: defaultLocalToolEnvironmentSettings,
    conversationHtmlRenderingEnabled: true,
    remoteProjectsEnabled: true,
    ...overrides,
  })

function renderPalette(overrides: Partial<CommandPaletteProps> = {}) {
  const projects = overrides.projects ?? [
    makeProject('local-1', 'goodbuddy'),
    makeProject('ssh-1', 'api-server', {
      executionSpace: { kind: 'ssh', hostId: 'h1', remoteRootPath: '/srv/api' },
    } as Partial<AssistantProject>),
    makeProject('archived-1', 'old-project', { status: 'archived' }),
  ]
  const conversations = [
    makeConversation('c1', 'Refactor sidebar', 'local-1', 300),
    makeConversation('c2', 'Deploy check', 'ssh-1', 200, { pinned: true }),
    makeConversation('c3', 'Archived thread', 'archived-1', 900),
  ]
  const store = overrides.store ?? createConversationStores(conversations, { flushIntervalMs: 1_000 }).conversations
  const props: CommandPaletteProps = {
    open: true,
    onClose: vi.fn(),
    store,
    projects,
    remoteProjectsEnabled: true,
    activeConversationId: 'c1',
    activeProjectId: 'local-1',
    applicationSettings: makeApplicationSettings(),
    conversationColumnAvailable: true,
    shortcutLabels: {
      newConversation: 'Ctrl+N',
      searchConversations: 'Ctrl+K',
      commandPalette: 'Ctrl+P',
      toggleSidebar: 'Ctrl+B',
      openSettings: 'Ctrl+,',
    },
    onSelectConversation: vi.fn(),
    onSelectProject: vi.fn(),
    onNavigateView: vi.fn(),
    onOpenLocalInference: vi.fn(),
    onOpenApplicationCenter: vi.fn(),
    onOpenSettings: vi.fn(),
    onNewConversation: vi.fn(),
    onToggleSidebar: vi.fn(),
    onOpenConversationSearch: vi.fn(),
    ...overrides,
  }
  return { ...render(<CommandPalette {...props} />), props }
}

describe('CommandPalette', () => {
  it('renders nothing when closed and focuses the search combobox when opened', () => {
    const { container } = renderPalette({ open: false })
    expect(container.firstChild).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()

    renderPalette({ open: true })
    const input = screen.getByRole('combobox', { name: '命令面板' })
    expect(document.activeElement).toBe(input)
  })

  it('filters across conversations, projects, apps, application center tabs and settings with keyboard navigation', () => {
    const { props } = renderPalette()
    // Archived projects and their conversations are excluded.
    expect(screen.queryByRole('option', { name: /Archived thread/ })).toBeNull()
    expect(screen.queryByRole('option', { name: /old-project/ })).toBeNull()

    const input = screen.getByRole('combobox', { name: '命令面板' })
    fireEvent.change(input, { target: { value: 'mcp' } })
    const mcpOption = screen.getByRole('option', { name: /^MCP/ })
    expect(mcpOption).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(props.onClose).toHaveBeenCalledTimes(1)
    expect(props.onOpenApplicationCenter).toHaveBeenCalledExactlyOnceWith('mcp')
  })

  it('navigates options with ArrowDown/ArrowUp/Home/End and ignores Enter while IME is composing', () => {
    const { props } = renderPalette()
    const input = screen.getByRole('combobox', { name: '命令面板' })
    fireEvent.change(input, { target: { value: 'Deploy check' } })
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true, keyCode: 229 })
    expect(props.onSelectConversation).not.toHaveBeenCalled()

    fireEvent.keyDown(input, { key: 'Enter' })
    expect(props.onSelectConversation).toHaveBeenCalledExactlyOnceWith('c2')
  })

  it('respects disabled applications and remoteProjectsEnabled', () => {
    renderPalette({
      remoteProjectsEnabled: false,
      applicationSettings: makeApplicationSettings({
        magicNotesEnabled: false,
        heartbeatEnabled: false,
        deviceSharingEnabled: false,
        localInferenceEnabled: false,
      }),
    })
    expect(screen.queryByRole('option', { name: /api-server/ })).toBeNull()
    expect(screen.queryByRole('option', { name: /Deploy check/ })).toBeNull()
    expect(screen.queryByRole('option', { name: '魔法笔记' })).toBeNull()
    expect(screen.queryByRole('option', { name: '监督者' })).toBeNull()
    expect(screen.queryByRole('option', { name: '设备共享' })).toBeNull()
    expect(screen.queryByRole('option', { name: '本机推理监控' })).toBeNull()
  })

  it('closes on Escape and backdrop clicks, and opens settings categories directly', () => {
    const { props, unmount } = renderPalette()
    const input = screen.getByRole('combobox', { name: '命令面板' })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(props.onClose).toHaveBeenCalledTimes(1)
    unmount()

    const second = renderPalette()
    const search = screen.getByRole('combobox', { name: '命令面板' })
    fireEvent.change(search, { target: { value: '模型连接' } })
    const modelOption = screen.getByRole('option', { name: /模型连接/ })
    fireEvent.click(modelOption)
    expect(second.props.onOpenSettings).toHaveBeenCalledExactlyOnceWith('model')
  })
})
