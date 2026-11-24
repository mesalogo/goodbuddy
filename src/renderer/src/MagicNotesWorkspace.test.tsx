import { act, cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import i18n from './i18n'
import type { DesktopApi } from '../../shared/contracts'
import { defaultLocalToolEnvironmentSettings, defaultApplicationNavigation, type ApplicationSettings } from '../../shared/application-settings-contracts'
import type { MagicNoteContent as NoteContent, MagicNoteCanvasContent, MagicNoteDetail, MagicNoteRichContent, MagicNotesSnapshot, MagicTodoItem } from '../../shared/magic-notes-contracts'
import { magicNoteAnalyzeSchema, magicNoteDraftAnalyzeSchema, magicNoteQuestionSchema, magicTodoIdSchema } from '../../shared/magic-notes-contracts'
import type { MagicCanvasEditorProps, MagicCanvasEditorHandle } from './MagicCanvasEditor'
import { MagicNotesWorkspace } from './MagicNotesWorkspace'

vi.mock('./MagicNoteEditor', () => ({
  MagicNoteEditor: ({ onChange, onParagraphCommit }: {
    onChange: (content: MagicNoteRichContent) => void
    onParagraphCommit?: (content: MagicNoteRichContent) => void
  }) => <div><button data-testid="magic-note-editor" type="button" onClick={() => {
    const content = { version: 1 as const, ops: [{ insert: '新的句子\n' }] }
    onChange(content)
    onParagraphCommit?.(content)
  }}>模拟输入并回车</button>
    <button data-testid="magic-note-table-editor" type="button" onClick={() => onChange({ version: 1, ops: [
      { insert: '\n', attributes: { table: 'row-1' } }
    ] })}>模拟空表格</button>
  </div>
}))

vi.mock('./MagicCanvasThumbnail', () => ({ MagicCanvasThumbnail: () => <img alt="画布首页" /> }))

const canvas = vi.hoisted(() => ({ flush: vi.fn(), capture: vi.fn(), viewCapture: vi.fn(), focus: vi.fn(), ready: undefined as MagicCanvasEditorProps['onReady'] }))
vi.mock('./magic-canvas/capture-saved-pages', () => ({
  captureSavedPages: (_content: unknown, count: number, images: boolean) => canvas.capture(count, images)
}))

vi.mock('./MagicCanvasEditor', async () => {
  const { forwardRef, useImperativeHandle, useLayoutEffect } = await import('react')
  const model = await import('./magic-canvas/model')
  return { ...model, MagicCanvasEditor: forwardRef<MagicCanvasEditorHandle, MagicCanvasEditorProps>(function Editor({ onChange, onReady, disabled }, ref) {
    useLayoutEffect(() => { canvas.ready = onReady }, [onReady])
    useImperativeHandle(ref, () => ({ flush: canvas.flush, capturePages: canvas.capture, focus: canvas.focus, activePage: async () => 1, pageElement: async () => document.body }))
    return <button data-testid="canvas-editor" disabled={disabled} onClick={() => onChange(canvasContent)}>Draw</button>
  }) }
})

vi.mock('./MagicNoteContent', async () => {
  const { useImperativeHandle } = await import('react')
  return { MagicNoteContent: function Content({ content, canvasRef }: { content: NoteContent; canvasRef?: React.Ref<{ capturePages: typeof canvas.viewCapture }> }) {
    useImperativeHandle(canvasRef, () => ({ capturePages: canvas.viewCapture, activePage: async () => 1 }))
    if (content.version === 2) return <div data-testid="canvas-content">画布正文</div>
    return <div>
    <span>记录正文</span>
    <output data-testid="magic-note-checklist-state">{content.ops.find((op) => op.attributes?.list)?.attributes?.list ?? 'none'}</output>
  </div>
  } }
})

const noteId = '00000000-0000-4000-8000-000000000601'
const entryId = '00000000-0000-4000-8000-000000000602'
const secondNoteId = '00000000-0000-4000-8000-000000000608'
const createdEntryId = '00000000-0000-4000-8000-000000000613'
const content: MagicNoteRichContent = { version: 1, ops: [{ insert: '新的句子\n' }] }
const canvasContent: MagicNoteCanvasContent = { version: 2, kind: 'paged-canvas', assets: [], pages: [
  { id: 'page-1', width: 794, height: 1123, background: { type: 'template', template: 'blank' }, objects: [{ type: 'i-text', text: 'Canvas text', left: 20, top: 20 }] }
] }
const canvasImages = [{ pageId: 'page-1', dataUrl: 'data:image/png;base64,YQ==' }]
const detail: MagicNoteDetail = {
  id: noteId, title: '发布笔记', preview: '整理发布清单', entryCount: 1,
  pinned: false, tags: [], revision: 1, createdAt: '2026-08-01T00:00:00.000Z', updatedAt: '2026-08-01T00:01:00.000Z',
  entries: [{
    id: entryId, noteId, content: { version: 1, ops: [{ insert: '整理发布清单\n' }] }, plainText: '整理发布清单',
    comments: [{ id: 'comment', kind: 'suggestion', content: '先核对发布材料。' }],
    analyzedAt: '2026-08-01T00:02:00.000Z', revision: 1,
    createdAt: '2026-08-01T00:01:00.000Z', updatedAt: '2026-08-01T00:02:00.000Z'
  }]
}
const second: MagicNoteDetail = { ...detail, id: secondNoteId, title: '演示笔记', preview: '', entryCount: 0, entries: [] }
const todo: MagicTodoItem = {
  id: '00000000-0000-4000-8000-000000000603', noteId, noteTitle: detail.title, entryId,
  sourceIndex: 0, source: 'note', title: '核对发布材料', instructions: '', completed: false,
  comments: [], revision: 1, createdAt: detail.createdAt, updatedAt: detail.updatedAt
}
const otherTodo: MagicTodoItem = { ...todo, id: '00000000-0000-4000-8000-000000000604', noteId: secondNoteId, noteTitle: second.title, title: '准备演示' }
const settings: ApplicationSettings = {
  desktopNotificationsEnabled: true,
  transparentFrostedEffectEnabled: false,
  chatMinimapEnabled: true,
  checkUpdatesOnStartup: false, updateSource: 'github', modelDownloadSource: 'modelscope',
  localToolEnvironment: defaultLocalToolEnvironmentSettings, applicationNavigation: defaultApplicationNavigation,
  localInferenceEnabled: true, deviceSharingEnabled: false, conversationHtmlRenderingEnabled: true, remoteProjectsEnabled: false,
  magicNotesEnabled: true, magicNotesShowIncompleteTodoCount: true,
  magicNoteCommentMode: 'immediate', magicNoteCommentFormat: 'combined', magicNoteCanvasPageCount: 1
}
const list = vi.fn<DesktopApi['magicNotes']['list']>()
const get = vi.fn<DesktopApi['magicNotes']['get']>()
const listTodos = vi.fn<DesktopApi['magicNotes']['listTodos']>()
const create = vi.fn<DesktopApi['magicNotes']['create']>()
const remove = vi.fn<DesktopApi['magicNotes']['remove']>()
const update = vi.fn<DesktopApi['magicNotes']['update']>()
const createEntry = vi.fn<DesktopApi['magicNotes']['createEntry']>()
const updateEntry = vi.fn<DesktopApi['magicNotes']['updateEntry']>()
const removeEntry = vi.fn<DesktopApi['magicNotes']['removeEntry']>()
const analyze = vi.fn<DesktopApi['magicNotes']['analyze']>()
const updateTodo = vi.fn<DesktopApi['magicNotes']['updateTodo']>()
const analyzeTodo = vi.fn<DesktopApi['magicNotes']['analyzeTodo']>()
const analyzeDraft = vi.fn<DesktopApi['magicNotes']['analyzeDraft']>()
const ask = vi.fn<DesktopApi['magicNotes']['ask']>()
const getSettings = vi.fn<() => Promise<ApplicationSettings>>()
const getRuntime = vi.fn(async () => ({
  supportsImageInput: true,
  defaultModelProfileId: 'default',
  modelProfiles: [{ id: 'default', supportsImageInput: true }]
}))
const onNotify = vi.fn()
const unsubscribeChanges = vi.fn()
let changeListener: (() => void) | undefined
let analysisListener: Parameters<DesktopApi['magicNotes']['onAnalysisEvent']>[0] | undefined
const originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')

beforeEach(async () => {
  vi.resetAllMocks()
  canvas.flush.mockResolvedValue(canvasContent)
  canvas.capture.mockResolvedValue(canvasImages)
  canvas.viewCapture.mockResolvedValue(canvasImages)
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  localStorage.clear()
  await i18n.changeLanguage('zh-CN')
  changeListener = undefined
  analysisListener = undefined
  list.mockResolvedValue({ notes: [detail, second], tags: [] })
  get.mockImplementation(async (id) => id === secondNoteId ? second : detail)
  listTodos.mockResolvedValue({ todos: [todo, otherTodo] })
  create.mockResolvedValue({ ...second, title: '新笔记' })
  remove.mockResolvedValue()
  update.mockResolvedValue({ ...detail, pinned: true, revision: 2 })
  const saved = { ...detail, revision: 2, entryCount: 2, entries: [...detail.entries, { ...detail.entries[0]!, id: createdEntryId, content, comments: [] }] }
  createEntry.mockResolvedValue({ ...saved, createdEntryId })
  updateEntry.mockResolvedValue({ ...detail, revision: 2 })
  removeEntry.mockResolvedValue({ ...detail, revision: 2, entries: [] })
  analyze.mockResolvedValue({ ...saved, entries: saved.entries.map((entry) => entry.id === createdEntryId ? {
    ...entry, comments: [{ id: 'saved-comment', kind: 'suggestion', content: '保存后的自动评论。' }]
  } : entry) })
  analyzeDraft.mockResolvedValue({ id: 'draft-analysis', comments: [{ id: 'draft-comment', kind: 'summary', content: '这是最新的草稿评论。' }], analyzedAt: detail.updatedAt })
  analyzeTodo.mockResolvedValue({ ...todo, comments: [{ id: 'todo-comment', kind: 'suggestion', content: '先补充明确的验收条件。' }], revision: 2 })
  updateTodo.mockImplementation(async (input) => ({
    todo: { ...todo, completed: input.completed, revision: input.expectedRevision + 1 },
    note: { ...detail, revision: 2, entries: [{ ...detail.entries[0]!, content: {
      version: 1, ops: [{ insert: todo.title }, { insert: '\n', attributes: { list: input.completed ? 'checked' : 'unchecked' } }]
    } }] }
  }))
  ask.mockResolvedValue({ requestId: 'ask-request', answer: '这是回答。' })
  getSettings.mockResolvedValue(settings)
  getRuntime.mockResolvedValue({ supportsImageInput: true, defaultModelProfileId: 'default', modelProfiles: [{ id: 'default', supportsImageInput: true }] })
  Object.defineProperty(window, 'goodbuddy', { configurable: true, value: {
    magicNotes: { list, get, listTodos, create, remove, update, createEntry, updateEntry, removeEntry, updateTodo,
      ask: (...[input]: Parameters<typeof ask>) => { magicNoteQuestionSchema.parse(input); return ask(input) },
      analyze: (...[entryId, options]: Parameters<typeof analyze>) => { magicNoteAnalyzeSchema.parse({ entryId, ...options }); return analyze(entryId, options) },
      analyzeTodo: (...[todoId, options]: Parameters<typeof analyzeTodo>) => { magicTodoIdSchema.parse({ todoId, ...options }); return analyzeTodo(todoId, options) },
      analyzeDraft: (...[content, options]: Parameters<typeof analyzeDraft>) => { magicNoteDraftAnalyzeSchema.parse({ content, ...options }); return analyzeDraft(content, options) },
      onChanged: (listener: () => void) => { changeListener = listener; return unsubscribeChanges },
      onAnalysisEvent: (listener: NonNullable<typeof analysisListener>) => { analysisListener = listener; return vi.fn() }
    }, updates: { getSettings }, settings: { getRuntime }
  } as unknown as DesktopApi })
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  vi.restoreAllMocks()
  if (originalScrollIntoView) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView)
  else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
})

async function openNote(title = detail.title): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`${title}.*条记录`) }))
  await screen.findByDisplayValue(title)
}

it.each(['immediate', 'after-save-auto', 'after-save-manual'] as const)('shows complete text composer help for %s without triggering analysis', async (mode) => {
  getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: mode })
  render(<MagicNotesWorkspace onNotify={onNotify} />)
  await openNote()
  const help = screen.getByRole('button', { name: '新记录内容' })
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  expect(help.closest('label, button button, [role="tab"]')).toBeNull()
  fireEvent.click(help)
  const tooltip = screen.getByRole('tooltip')
  expect(tooltip).toHaveTextContent('输入 -、1.、[ ] 或 [x] 后按空格可创建列表')
  expect(tooltip).toHaveTextContent(mode === 'immediate' ? '停止输入 5 秒后自动评论' : '也可粘贴或拖入本地文件')
  if (mode === 'after-save-auto') expect(tooltip).toHaveTextContent('保存记录后，AI 会自动评论。')
  expect(screen.getByRole('button', { name: '保存记录' })).toBeVisible()
  expect(analyzeDraft).not.toHaveBeenCalled()
  expect(analyze).not.toHaveBeenCalled()
})

function back(): void {
  fireEvent.click(screen.getByRole('button', { name: '返回总览' }))
}

function newEntry(): void {
  expect(document.querySelector('.magic-note-composer')).toBeVisible()
  expect(screen.queryByRole('button', { name: '新增记录' })).not.toBeInTheDocument()
}

function openIndex(): void {
  const show = screen.queryByRole('button', { name: '展开记录索引' })
  if (show) fireEvent.click(show)
}

function showAi(): void {
  const show = screen.queryByRole('button', { name: '显示 AI 评论' })
  if (show) fireEvent.click(show)
}

async function openTodo(): Promise<void> {
  await screen.findByText(detail.title)
  fireEvent.click(screen.getByRole('button', { name: '切换到待办' }))
  fireEvent.click(screen.getByRole('button', { name: /核对发布材料.*发布笔记/ }))
  await screen.findByRole('heading', { name: todo.title })
}

describe('MagicNotesWorkspace tags', () => {
  const workTag = { id: '00000000-0000-4000-8000-000000000701', name: 'Work', noteCount: 2 }
  const releaseTag = { id: '00000000-0000-4000-8000-000000000702', name: '发布', noteCount: 1 }
  const tagged = { ...detail, tags: ['Work', '发布'] }
  const taggedSecond = { ...second, tags: ['Work'] }

  beforeEach(() => {
    list.mockResolvedValue({ notes: [tagged, taggedSecond], tags: [workTag, releaseTag] })
    get.mockImplementation(async (id) => id === secondNoteId ? taggedSecond : tagged)
  })

  it('filters overview cards by all selected tags, shows card chips and keeps the filter in the side list', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    const filter = await screen.findByRole('group', { name: '按标签筛选' })
    const cards = document.querySelector('.magic-notes-card-grid')!
    expect(within(cards as HTMLElement).getAllByText('Work')).toHaveLength(2)
    fireEvent.click(within(filter).getByRole('button', { name: 'Work，2 篇' }))
    expect(screen.getByText(detail.title)).toBeVisible()
    expect(screen.getByText(second.title)).toBeVisible()
    fireEvent.click(within(filter).getByRole('button', { name: '发布，1 篇' }))
    expect(screen.getByText(detail.title)).toBeVisible()
    expect(screen.queryByText(second.title)).not.toBeInTheDocument()
    expect(within(filter).getByRole('button', { name: '全部' })).toHaveAttribute('aria-pressed', 'false')

    await openNote()
    expect(screen.queryByRole('group', { name: '按标签筛选' })).not.toBeInTheDocument()
    expect(screen.getByText('Work · 发布')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '清除标签筛选' }))
    expect(screen.getByRole('button', { name: new RegExp(`${second.title}.*条记录`) })).toBeVisible()
  })

  it('matches tag names from the search box and clears tag filters from the empty state', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await screen.findByText(detail.title)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '发布' } })
    expect(screen.getByText(detail.title)).toBeVisible()
    expect(screen.queryByText(second.title)).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } })
    list.mockResolvedValue({ notes: [tagged, taggedSecond], tags: [workTag, releaseTag, { id: '00000000-0000-4000-8000-000000000703', name: 'Empty', noteCount: 1 }] })
    await act(async () => changeListener?.())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Empty，1 篇' })).toBeVisible())
    fireEvent.click(screen.getByRole('button', { name: 'Empty，1 篇' }))
    expect(screen.getByText('没有符合条件的笔记')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
    expect(screen.getByRole('button', { name: '全部' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(second.title)).toBeVisible()
  })

  it('adds an existing or new tag with the keyboard and removes one with the chip button', async () => {
    update.mockImplementation(async (input) => ({ ...tagged, tags: input.tags ?? tagged.tags, revision: input.expectedRevision + 1 }))
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    const tagList = screen.getByRole('list', { name: '笔记标签' })
    expect(within(tagList).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Work', '发布'])

    fireEvent.click(screen.getByRole('button', { name: '移除标签 发布' }))
    await waitFor(() => expect(update).toHaveBeenLastCalledWith({ noteId, tags: ['Work'], expectedRevision: 1 }))

    fireEvent.click(await screen.findByRole('button', { name: '添加标签' }))
    const input = screen.getByRole('combobox', { name: '新标签名称' })
    expect(input).toHaveFocus()
    fireEvent.change(input, { target: { value: '发' } })
    expect(screen.getByRole('option', { name: '发布' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(update).toHaveBeenLastCalledWith({ noteId, tags: ['Work', '发布'], expectedRevision: 2 }))

    fireEvent.change(input, { target: { value: 'Q4 计划' } })
    expect(screen.getByRole('option', { name: '新建“Q4 计划”' })).toBeVisible()
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(update).toHaveBeenLastCalledWith({ noteId, tags: ['Work', '发布', 'Q4 计划'], expectedRevision: 3 }))

    fireEvent.change(input, { target: { value: 'a,b' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByRole('combobox', { name: '新标签名称' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '添加标签' })).toBeVisible()
  })

  it('renames, merges and deletes tags from the manager dialog', async () => {
    const renameTag = vi.fn<DesktopApi['magicNotes']['renameTag']>()
    const removeTag = vi.fn<DesktopApi['magicNotes']['removeTag']>().mockResolvedValue()
    Object.assign(window.goodbuddy.magicNotes, { renameTag, removeTag })
    renameTag.mockResolvedValueOnce({ tag: { ...workTag, name: 'Job' }, merged: false })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await screen.findByText(detail.title)
    fireEvent.click(screen.getByRole('button', { name: 'Work，2 篇' }))

    fireEvent.click(screen.getByRole('button', { name: '管理标签' }))
    const dialog = screen.getByRole('dialog', { name: '管理标签' })
    expect(within(dialog).getByRole('button', { name: '关闭' })).toHaveFocus()
    expect(within(dialog).getByText('2 篇笔记')).toBeVisible()

    fireEvent.click(within(dialog).getByRole('button', { name: '重命名标签 Work' }))
    const input = within(dialog).getByRole('textbox', { name: '重命名标签 Work' })
    fireEvent.change(input, { target: { value: '发布' } })
    expect(within(dialog).getByText('已有同名标签“发布”，保存后两个标签会合并。')).toBeVisible()
    fireEvent.change(input, { target: { value: 'a#b' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '保存' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('标签不能包含逗号、# 或控制字符')
    expect(renameTag).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: ' Job ' } })
    list.mockResolvedValue({ notes: [{ ...tagged, tags: ['Job', '发布'] }, { ...taggedSecond, tags: ['Job'] }], tags: [{ ...workTag, name: 'Job' }, releaseTag] })
    fireEvent.click(within(dialog).getByRole('button', { name: '保存' }))
    await waitFor(() => expect(renameTag).toHaveBeenCalledWith({ tagId: workTag.id, name: 'Job' }))
    expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'success', message: '标签已重命名' }))
    // The active filter follows the renamed tag.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Job，2 篇' })).toHaveAttribute('aria-pressed', 'true'))

    fireEvent.click(within(dialog).getByRole('button', { name: '删除标签 Job' }))
    expect(within(dialog).getByText('从 2 篇笔记中移除“Job”？')).toBeVisible()
    list.mockResolvedValue({ notes: [{ ...tagged, tags: ['发布'] }, { ...taggedSecond, tags: [] }], tags: [releaseTag] })
    fireEvent.click(within(dialog).getByRole('button', { name: '删除' }))
    await waitFor(() => expect(removeTag).toHaveBeenCalledWith(workTag.id))
    await waitFor(() => expect(within(dialog).queryByText('Job')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: '全部' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(second.title)).toBeVisible()

    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: '管理标签' })).not.toBeInTheDocument()
  })
})

describe('MagicNotesWorkspace overview navigation', () => {
  it('opens an externally requested note and entry after initial loading and renders its source', async () => {
    const source = { kind: 'message' as const, conversationId: 'conversation-a', messageIds: ['message-a'], capturedAt: detail.createdAt, conversationTitle: 'Original discussion' }
    get.mockResolvedValue({ ...detail, entries: [{ ...detail.entries[0]!, source }] })
    const onOpenSource = vi.fn(async () => 'opened' as const)
    render(<MagicNotesWorkspace onNotify={onNotify} navigation={{ noteId, entryId, requestId: 1 }} onOpenSource={onOpenSource} />)
    expect(await screen.findByDisplayValue(detail.title)).toBeVisible()
    fireEvent.click(await screen.findByRole('button', { name: '查看来源消息' }))
    expect(onOpenSource).toHaveBeenCalledWith(source, 'message-a')
    expect(document.getElementById(`magic-note-entry-${entryId}`)).toBeVisible()
  })
  it('flushes pending canvas input before an App leave and retains it when continuing', async () => {
    let requestLeave: ((leave: () => void) => void) | undefined
    const leave = vi.fn()
    render(<MagicNotesWorkspace onNotify={onNotify} onBeforeLeave={(requester) => { requestLeave = requester }} />)
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '画布' }))
    let finish!: (content: NoteContent) => void
    canvas.flush.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    act(() => requestLeave!(leave))
    expect(leave).not.toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await act(async () => finish(canvasContent))
    expect(screen.getByRole('alertdialog')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }))
    expect(leave).not.toHaveBeenCalled()
    act(() => requestLeave!(leave))
    await screen.findByRole('alertdialog')
    fireEvent.click(screen.getByRole('button', { name: '放弃草稿并切换' }))
    expect(leave).toHaveBeenCalledOnce()
  })

  it('preserves a title typed during AI analysis and saves it with the returned revision', async () => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-manual' })
    let finish!: (value: MagicNoteDetail) => void
    analyze.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '重新分析' }))
    await waitFor(() => expect(analyze).toHaveBeenCalled())
    const title = screen.getByLabelText('笔记标题')
    fireEvent.change(title, { target: { value: 'AI 期间的新标题' } })
    fireEvent.blur(title)
    expect(update).not.toHaveBeenCalled()
    await act(async () => finish({ ...detail, revision: 2 }))
    expect(title).toHaveValue('AI 期间的新标题')
    fireEvent.blur(title)
    await waitFor(() => expect(update).toHaveBeenCalledWith({ noteId, title: 'AI 期间的新标题', expectedRevision: 2 }))
  })

  it('acknowledges only the submitted title while retaining subsequent input', async () => {
    let finish!: (value: MagicNoteDetail) => void
    update.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    const title = screen.getByLabelText('笔记标题')
    fireEvent.change(title, { target: { value: '  First title  ' } })
    fireEvent.blur(title)
    await waitFor(() => expect(update).toHaveBeenCalled())
    fireEvent.change(title, { target: { value: 'Later title' } })
    await act(async () => finish({ ...detail, title: 'First title', revision: 2 }))
    expect(title).toHaveValue('Later title')
    fireEvent.blur(title)
    await waitFor(() => expect(update).toHaveBeenLastCalledWith({ noteId, title: 'Later title', expectedRevision: 2 }))
  })

  it('keeps the default top draft while navigating thumbnails and guards leaving', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    const editor = screen.getByTestId('magic-note-editor')
    fireEvent.click(editor)
    fireEvent.click(document.querySelector<HTMLButtonElement>('.magic-note-record')!)
    expect(screen.getByTestId('magic-note-editor')).toBe(editor)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(document.getElementById(`magic-note-entry-${entryId}`)!.scrollIntoView).toHaveBeenCalled()
    back()
    expect(screen.getByRole('alertdialog')).toBeVisible()
  })

  it('keeps the new-entry editor mounted and expanded until cancel, with actions in its header', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    const editor = screen.getByTestId('magic-note-editor')
    editor.focus()
    const region = await screen.findByRole('region', { name: '新记录' })
    expect(region).toHaveClass('magic-note-entry-focus')
    expect(screen.getByTestId('magic-note-editor')).toBe(editor)
    const header = region.querySelector('.magic-note-composer__header')!
    expect(header).toContainElement(screen.getByRole('button', { name: '保存记录' }))
    expect(header).toContainElement(screen.getByRole('group', { name: '新记录类型' }))
    expect(region.querySelector('footer')).toBeNull()
    screen.getByRole('button', { name: '返回总览' }).focus()
    expect(region).toHaveClass('magic-note-composer--active')
    fireEvent.click(within(region).getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: '新记录' })).not.toBeInTheDocument())
    expect(createEntry).not.toHaveBeenCalled()
  })

  it('starts a fresh canvas after saving and permits leaving its blank initialized page', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '画布' }))
    const editor = screen.getByTestId('canvas-editor')
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '保存记录' })).toBeEnabled())
    expect(screen.getByTestId('canvas-editor')).not.toBe(editor)
    expect(screen.queryByRole('button', { name: '保存修改' })).not.toBeInTheDocument()
    canvas.flush.mockResolvedValue({ ...canvasContent, pages: [{ ...canvasContent.pages[0]!, id: 'fresh-page', objects: [] }], flow: { ops: [{ insert: '\n' }] } })
    back()
    await waitFor(() => expect(screen.queryByRole('region', { name: '笔记记录' })).not.toBeInTheDocument())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('keeps three records mounted and scrolls from the index and AI without discarding a draft', async () => {
    const older = { ...detail.entries[0]!, id: createdEntryId, plainText: 'Older entry' }
    get.mockResolvedValue({ ...detail, entries: [older, { ...older, id: 'third', plainText: 'Third entry' }, ...detail.entries] })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    expect(screen.getAllByRole('article')).toHaveLength(3)
    expect(screen.getByTestId('magic-note-editor')).toBeVisible()
    openIndex()
    expect(screen.getByRole('navigation', { name: '记录' })).toBeVisible()
    fireEvent.click(within(document.getElementById(`magic-note-entry-${entryId}`)!).getByRole('button', { name: '编辑' }))
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    const editor = screen.getByTestId('magic-note-editor')
    fireEvent.click(screen.getByRole('button', { name: /Older entry/ }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(document.getElementById(`magic-note-entry-${createdEntryId}`)!.scrollIntoView).toHaveBeenCalled()
    showAi()
    fireEvent.click(document.querySelector<HTMLButtonElement>('.magic-notes-ai-group:last-child > button')!)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('magic-note-editor')).toBe(editor)
    expect(screen.getAllByRole('article')).toHaveLength(3)
    expect(document.getElementById(`magic-note-entry-${createdEntryId}`)).toBeVisible()
    back()
    expect(screen.getByRole('alertdialog')).toBeVisible()
  })

  it.each([false, true])('resets the composer after creation and only edits a saved record explicitly (auto analysis %s)', async (auto) => {
    if (auto) getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-auto' })
    const saved = structuredClone(detail)
    analyze.mockImplementation(async (entryId) => {
      saved.entries.find((entry) => entry.id === entryId)!.revision++
      return structuredClone(saved)
    })
    createEntry.mockImplementation(async ({ content }) => {
      saved.entries.push({ ...saved.entries[0]!, id: createdEntryId, content, revision: 1 })
      return { ...structuredClone(saved), createdEntryId }
    })
    updateEntry.mockImplementation(async ({ entryId, content, expectedRevision }) => {
      const entry = saved.entries.find((entry) => entry.id === entryId)!
      expect(entry.revision).toBe(expectedRevision)
      entry.content = content
      entry.revision++
      return structuredClone(saved)
    })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    const composer = screen.getByTestId('magic-note-editor')
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '保存记录' })).toBeEnabled())
    expect(screen.getByTestId('magic-note-editor')).not.toBe(composer)
    expect(screen.queryByRole('button', { name: '保存修改' })).not.toBeInTheDocument()
    get.mockImplementation(async () => structuredClone(saved))
    back()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await openNote()
    newEntry()
    for (let count = 1; count <= 2; count++) {
      fireEvent.click(within(document.getElementById(`magic-note-entry-${createdEntryId}`)!).getByRole('button', { name: '编辑' }))
      fireEvent.click(screen.getByTestId('magic-note-editor'))
      fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
      await waitFor(() => expect(updateEntry).toHaveBeenCalledTimes(count))
      await waitFor(() => expect(within(document.getElementById(`magic-note-entry-${createdEntryId}`)!).getByRole('button', { name: '编辑' })).toBeEnabled())
      expect(screen.queryByRole('button', { name: '保存修改' })).not.toBeInTheDocument()
    }
    expect(createEntry).toHaveBeenCalledOnce()
    expect(updateEntry).toHaveBeenLastCalledWith({ entryId: createdEntryId, content, expectedRevision: auto ? 4 : 2 })
    expect(screen.getAllByRole('article')).toHaveLength(2)
  })

  it('starts with a compact notes list, one navigation button and search without fetching a detail', async () => {
    const { container } = render(<MagicNotesWorkspace onNotify={onNotify} />)
    await screen.findByText(detail.title)
    expect(get).not.toHaveBeenCalled()
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: '笔记列表' })).toBeVisible()
    expect(screen.getByRole('searchbox', { name: '搜索当前范围的笔记' })).toBeVisible()
    expect(screen.getByRole('button', { name: '新建笔记' })).toBeVisible()
    expect(screen.queryByLabelText('笔记标题')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('AI 评论')).not.toBeInTheDocument()
    // The overview is a full-width page of all notes; no split separator or empty detail pane.
    expect(screen.queryByRole('separator', { name: '调整笔记列表宽度' })).not.toBeInTheDocument()
    expect(container.querySelector('.magic-notes-workspace')).toHaveClass('magic-notes-workspace--overview')
    expect(container.querySelector('.magic-notes-detail-container')).not.toBeVisible()
    expect(container.querySelector('.magic-notes-card-grid')).toBeVisible()
    expect(container.querySelector('.magic-notes-layout')).not.toHaveClass('magic-notes-layout--detail')
    const card = screen.getByRole('button', { name: /发布笔记.*条记录/ })
    expect(card.querySelector('time')).toHaveAttribute('datetime', detail.updatedAt)
    expect(card).not.toHaveAttribute('aria-pressed')
    const css = readFileSync('src/renderer/src/styles-magic-notes.css', 'utf8')
    expect(css).toMatch(/\.magic-notes-workspace--notes \.magic-notes-card-grid\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\)/)
    expect(css).toMatch(/\.magic-notes-page #magic-library-switch\s*\{[^}]*flex: 0 0 auto/)
    expect(css).toMatch(/\.magic-notes-page #magic-library-switch\s*\{[^}]*width: fit-content/)
    const switchButton = screen.getByRole('button', { name: '切换到待办' })
    // New note sits in the page header, directly after the library switch; the list heading has no + button.
    const newNoteButton = screen.getByRole('button', { name: '新建笔记' })
    expect(newNoteButton.closest('.page-header__actions')).not.toBeNull()
    expect(switchButton.nextElementSibling).toBe(newNoteButton)
    expect(container.querySelector('#magic-library-panel-notes .magic-notes-pane-heading .icon-button')).toBeNull()
    expect(switchButton.querySelector('.lucide-list-todo')).toBeInTheDocument()
    switchButton.focus()
    fireEvent.click(switchButton)
    expect(screen.getByRole('button', { name: '切换到笔记' })).toBe(switchButton)
    expect(switchButton.querySelector('.lucide-book-open')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: '待办列表' })).toBeVisible()
    expect(container.querySelector('.magic-notes-layout')).not.toHaveClass('magic-notes-layout--detail')
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
    expect(switchButton.nextElementSibling).toBe(screen.getByRole('button', { name: '新建笔记' }))
    await waitFor(() => expect(switchButton).toHaveFocus())
    fireEvent.click(switchButton)
    expect(screen.getByRole('button', { name: '切换到待办' })).toBe(switchButton)
    await waitFor(() => expect(switchButton).toHaveFocus())
    expect(css).toContain('container: magic-notes-detail / inline-size')
    expect(css).toMatch(/grid-template-rows: minmax\(0, 1fr\) minmax\(0, min\(40%, 280px\)\)/)
    expect(css).toMatch(/\.magic-notes-layout--overview,\s*\.magic-notes-layout--ai-hidden\s*\{\s*grid-template-columns: minmax\(0, 1fr\);\s*grid-template-rows: minmax\(0, 1fr\)/)
  })

  it('keeps the notes list, search and new action available alongside detail and restores focus on return', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await screen.findByText(detail.title)
    const overview = screen.getByRole('region', { name: '笔记列表' })
    const list = overview.querySelector('.magic-notes-list')!
    const search = screen.getByRole('searchbox')
    fireEvent.change(search, { target: { value: '发布' } })
    list.scrollTop = 180
    const card = screen.getByRole('button', { name: /发布笔记.*条记录/ })
    await openNote()
    expect(overview).toBeVisible()
    expect(card).toHaveAttribute('aria-current', 'true')
    // The page header stays stable; the note title is the editable heading in the stream.
    expect(screen.getByRole('heading', { level: 1, name: '魔法笔记' })).toBeVisible()
    expect(screen.getByRole('textbox', { name: '笔记标题' })).toHaveValue(detail.title)
    expect(screen.getByRole('separator', { name: '调整笔记列表宽度' })).toBeVisible()
    // Back to overview lives in the page header's top-right actions while a note is open.
    expect(screen.getByRole('button', { name: '返回总览' }).closest('.page-header__actions')).not.toBeNull()
    expect(screen.getByRole('button', { name: '返回总览' }).nextElementSibling).toBe(screen.getByRole('button', { name: '新建笔记' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '返回总览' })).toHaveFocus())
    fireEvent.click(screen.getByRole('button', { name: '新建笔记' }))
    expect(within(overview).getByLabelText('笔记标题')).toBeVisible()
    expect(within(overview).getByLabelText('笔记标题')).toHaveFocus()
    fireEvent.click(within(overview).getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('button', { name: '切换到待办' })).not.toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toBeVisible()
    expect(screen.getByRole('button', { name: '新建笔记' })).toBeVisible()
    expect(screen.getByRole('region', { name: '笔记记录' })).toBeVisible()
    expect(screen.getByRole('region', { name: '笔记记录' }).parentElement?.parentElement).toHaveClass('magic-notes-layout--detail')
    const css = readFileSync('src/renderer/src/styles-magic-notes.css', 'utf8')
    expect(css).toMatch(/\.magic-notes-layout--detail\s*\{\s*border: 0;\s*border-radius: 0;/)
    expect(css).toMatch(/\.magic-notes-stream-pane\s*\{[^}]*padding: 0 var\(--magic-note-stream-gutter\)/)
    back()
    expect(overview).toBeVisible()
    expect(screen.getByRole('heading', { level: 1, name: '魔法笔记' })).toBeVisible()
    expect(search).toHaveValue('发布')
    expect(list.scrollTop).toBe(180)
    expect(screen.queryByRole('region', { name: '笔记记录' })).not.toBeInTheDocument()
    await waitFor(() => expect(card).toHaveFocus())
    await openNote()
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('switches directly between notes without moving the list and restores each reading position', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    const list = document.querySelector('.magic-notes-list')!
    list.scrollTop = 180
    const stream = screen.getByRole('region', { name: '笔记记录' })
    fireEvent.scroll(stream, { target: { scrollTop: 360 } })
    await openNote(second.title)
    await waitFor(() => expect(stream.scrollTop).toBe(0))
    expect(list.scrollTop).toBe(180)
    expect(document.getElementById(`magic-note-select-${secondNoteId}`)).toHaveAttribute('aria-current', 'true')
    fireEvent.scroll(stream, { target: { scrollTop: 120 } })
    await openNote()
    await waitFor(() => expect(stream.scrollTop).toBe(360))
    expect(list.scrollTop).toBe(180)
    await openNote(second.title)
    await waitFor(() => expect(stream.scrollTop).toBe(120))
    const calls = get.mock.calls.length
    await openNote(second.title)
    expect(get).toHaveBeenCalledTimes(calls)
  })

  it('resizes and collapses the notes sidebar and remembers desktop preferences', async () => {
    const view = render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    const separator = screen.getByRole('separator', { name: '调整笔记列表宽度' })
    expect(separator).toHaveAttribute('aria-valuenow', '200')
    fireEvent.keyDown(separator, { key: 'ArrowRight' })
    expect(separator).toHaveAttribute('aria-valuenow', '216')
    fireEvent.keyDown(separator, { key: 'End' })
    expect(separator).toHaveAttribute('aria-valuenow', '420')
    fireEvent.keyDown(separator, { key: 'Home' })
    expect(separator).toHaveAttribute('aria-valuenow', '160')
    fireEvent.click(screen.getByRole('button', { name: '收起笔记列表' }))
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: '笔记记录' })).toBeVisible()
    expect(screen.queryByRole('separator', { name: '调整笔记列表宽度' })).not.toBeInTheDocument()
    view.unmount()
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    expect(screen.getByRole('button', { name: '展开笔记列表' })).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(screen.getByRole('button', { name: '展开笔记列表' }))
    expect(screen.getByRole('separator', { name: '调整笔记列表宽度' })).toHaveAttribute('aria-valuenow', '160')
  })

  it.each([600, 700])('keeps the notes list beside detail at %ipx', async (width) => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(width)
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    expect(screen.getByRole('region', { name: '笔记列表' })).toBeVisible()
    expect(screen.getByRole('separator', { name: '调整笔记列表宽度' })).toBeVisible()
  })

  it('decides the notes drawer from the page content width, not the window width', async () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1600)
    const rect = HTMLElement.prototype.getBoundingClientRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      // The workspace measures 0 (display: contents in the workbench grid); the page keeps its box.
      if (this.classList.contains('magic-notes-page')) return { left: 0, right: 560, top: 0, bottom: 600, width: 560, height: 600, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
      return rect.call(this)
    })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    expect(document.querySelector('.magic-notes-workspace')).toHaveClass('magic-notes-workspace--narrow')
    expect(screen.queryByRole('separator', { name: '调整笔记列表宽度' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '展开笔记列表' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('opens the notes drawer below 600px and dismisses or switches notes', async () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(599)
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    expect(screen.queryByRole('region', { name: '笔记列表' })).not.toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: '展开笔记列表' })
    fireEvent.click(toggle)
    const sidebar = screen.getByRole('region', { name: '笔记列表' })
    expect(sidebar).toBeVisible()
    expect(screen.getByRole('searchbox')).toHaveFocus()
    expect(screen.queryByRole('separator', { name: '调整笔记列表宽度' })).not.toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' })
    expect(toggle).toHaveFocus()
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    fireEvent.click(document.querySelector('.magic-notes-list-backdrop')!)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    fireEvent.click(within(sidebar).getByRole('button', { name: '收起笔记列表' }))
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    await openNote(second.title)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByLabelText('笔记标题')).toHaveValue(second.title)
  })

  it('pins and deletes through the persistent sidebar while detail is open', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    const sidebar = screen.getByRole('region', { name: '笔记列表' })
    const more = within(sidebar).getByRole('button', { name: `更多笔记操作 ${detail.title}` })
    fireEvent.click(more)
    fireEvent.click(screen.getByRole('menuitem', { name: '置顶笔记' }))
    await waitFor(() => expect(update).toHaveBeenCalledWith({ noteId, pinned: true, expectedRevision: 1 }))
    await waitFor(() => expect(more).not.toBeDisabled())
    expect(screen.getByDisplayValue(detail.title)).toBeVisible()
    fireEvent.click(more)
    expect(screen.getByRole('menuitem', { name: '取消置顶' })).toBeVisible()
    fireEvent.click(screen.getByRole('menuitem', { name: '删除笔记' }))
    expect(remove).not.toHaveBeenCalled()
    list.mockResolvedValue({ notes: [second], tags: [] })
    fireEvent.click(screen.getByRole('button', { name: '删除笔记' }))
    await waitFor(() => expect(remove).toHaveBeenCalledWith(noteId))
    await waitFor(() => expect(screen.queryByRole('region', { name: '笔记记录' })).not.toBeInTheDocument())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it.each(['composer', 'entry', 'title', 'canvas'] as const)('protects the current %s draft through sidebar delete cancellation, failure and success', async (draft) => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    if (draft === 'title') fireEvent.change(screen.getByLabelText('笔记标题'), { target: { value: '未保存标题' } })
    else if (draft === 'canvas') fireEvent.click(screen.getByRole('button', { name: '画布' }))
    else {
      if (draft === 'entry') fireEvent.click(screen.getByRole('button', { name: '编辑' }))
      fireEvent.click(screen.getByTestId('magic-note-editor'))
    }
    const requestDelete = async () => {
      fireEvent.click(within(screen.getByRole('region', { name: '笔记列表' })).getByRole('button', { name: `更多笔记操作 ${detail.title}` }))
      fireEvent.click(screen.getByRole('menuitem', { name: '删除笔记' }))
      fireEvent.click(screen.getByRole('button', { name: '删除笔记' }))
      await screen.findByRole('alertdialog')
    }
    await requestDelete()
    expect(remove).not.toHaveBeenCalled()
    if (draft === 'canvas') expect(canvas.flush).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }))
    expect(screen.getByRole('region', { name: '笔记记录' })).toBeVisible()
    if (draft === 'title') expect(screen.getByLabelText('笔记标题')).toHaveValue('未保存标题')
    await requestDelete()
    remove.mockRejectedValueOnce(new Error('delete failed'))
    fireEvent.click(screen.getByRole('button', { name: '放弃草稿并切换' }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error', message: 'delete failed' })))
    await requestDelete()
    expect(remove).toHaveBeenCalledTimes(1)
    list.mockResolvedValue({ notes: [second], tags: [] })
    fireEvent.click(screen.getByRole('button', { name: '放弃草稿并切换' }))
    await waitFor(() => expect(remove).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByRole('region', { name: '笔记记录' })).not.toBeInTheDocument())
    await openNote(second.title)
    back()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('retains the current editing and title drafts when deleting another sidebar note', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.change(screen.getByLabelText('笔记标题'), { target: { value: '未保存标题' } })
    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    const editor = screen.getByTestId('magic-note-editor')
    fireEvent.click(editor)
    fireEvent.click(within(screen.getByRole('region', { name: '笔记列表' })).getByRole('button', { name: `更多笔记操作 ${second.title}` }))
    fireEvent.click(screen.getByRole('menuitem', { name: '删除笔记' }))
    list.mockResolvedValue({ notes: [detail], tags: [] })
    fireEvent.click(screen.getByRole('button', { name: '删除笔记' }))
    await waitFor(() => expect(remove).toHaveBeenCalledWith(secondNoteId))
    await waitFor(() => expect(screen.queryByRole('button', { name: `更多笔记操作 ${second.title}` })).not.toBeInTheDocument())
    expect(screen.getByLabelText('笔记标题')).toHaveValue('未保存标题')
    expect(screen.getByTestId('magic-note-editor')).toBe(editor)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    back()
    expect(screen.getByRole('alertdialog')).toBeVisible()
  })

  it.each(['composer', 'title'] as const)('guards direct note switching with a dirty %s', async (draft) => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    if (draft === 'title') fireEvent.change(screen.getByRole('textbox', { name: '笔记标题' }), { target: { value: '未保存标题' } })
    else fireEvent.click(screen.getByTestId('magic-note-editor'))
    fireEvent.click(document.getElementById(`magic-note-select-${secondNoteId}`)!)
    expect(await screen.findByRole('alertdialog')).toBeVisible()
    expect(get).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }))
    expect(screen.getByRole('textbox', { name: '笔记标题' })).toHaveValue(draft === 'title' ? '未保存标题' : detail.title)
    fireEvent.click(document.getElementById(`magic-note-select-${secondNoteId}`)!)
    fireEvent.click(await screen.findByRole('button', { name: '放弃草稿并切换' }))
    await screen.findByDisplayValue(second.title)
  })

  it.each(['composer', 'entry', 'title'] as const)('guards returning with a dirty %s and cancels or discards through the existing dialog', async (draft) => {
    const { container } = render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    if (draft === 'composer') newEntry()
    let editor: HTMLElement | null = null
    if (draft === 'entry') {
      fireEvent.click(screen.getByRole('button', { name: '编辑' }))
      editor = document.querySelector<HTMLElement>('.magic-note-entry__editor [data-testid="magic-note-editor"]')!
    }
    if (draft === 'title') fireEvent.change(screen.getByLabelText('笔记标题'), { target: { value: '未保存标题' } })
    else { editor = screen.getByTestId('magic-note-editor'); fireEvent.click(editor) }
    back()
    const dialog = screen.getByRole('alertdialog', { name: '放弃当前未保存草稿？' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription('切换后，当前记录草稿中的文字和附件将被丢弃。')
    expect(container.querySelector<HTMLElement>('.page-header')?.inert).toBe(true)
    const cancel = screen.getByRole('button', { name: '继续编辑' })
    const discard = screen.getByRole('button', { name: '放弃草稿并切换' })
    expect(cancel).toHaveFocus()
    discard.focus()
    fireEvent.keyDown(discard, { key: 'Tab' })
    expect(cancel).toHaveFocus()
    fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true })
    expect(discard).toHaveFocus()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(container.querySelector<HTMLElement>('.page-header')?.inert).toBe(false)
    if (draft !== 'title') await waitFor(() => expect(editor).toHaveFocus())
    back()
    fireEvent.click(screen.getByRole('button', { name: '放弃草稿并切换' }))
    expect(screen.getByRole('button', { name: '切换到待办' })).toBeVisible()
    expect(createEntry).not.toHaveBeenCalled()
    expect(updateEntry).not.toHaveBeenCalled()
    await openNote()
    back()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('creates from either overview and enters the new note, retaining input after failure', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await screen.findByText(detail.title)
    fireEvent.click(screen.getByRole('button', { name: '切换到待办' }))
    fireEvent.click(screen.getByRole('button', { name: '新建笔记' }))
    fireEvent.click(screen.getByRole('button', { name: '创建笔记' }))
    expect(screen.getByText('请输入笔记标题')).toBeVisible()
    fireEvent.change(screen.getByLabelText('笔记标题'), { target: { value: '新笔记' } })
    create.mockRejectedValueOnce(new Error('create failed'))
    fireEvent.click(screen.getByRole('button', { name: '创建笔记' }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'create failed' })))
    expect(screen.getByLabelText('笔记标题')).toHaveValue('新笔记')
    fireEvent.click(screen.getByRole('button', { name: '创建笔记' }))
    await waitFor(() => expect(screen.getByRole('region', { name: '笔记记录' })).toBeVisible())
    expect(screen.getByLabelText('笔记标题')).toHaveValue('新笔记')
    expect(create).toHaveBeenLastCalledWith({ title: '新笔记' })
    back()
    await waitFor(() => expect(screen.getByRole('button', { name: '新建笔记' })).toHaveFocus())
  })

  it('keeps the first pending entry switch and saves the original draft after cancellation', async () => {
    const anotherEntry = { ...detail.entries[0]!, id: createdEntryId }
    get.mockResolvedValue({ ...detail, entries: [...detail.entries, anotherEntry] })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(document.querySelectorAll<HTMLButtonElement>('.magic-note-record')[0]!)
    const original = within(document.getElementById(`magic-note-entry-${entryId}`)!)
    fireEvent.click(original.getByRole('button', { name: '编辑' }))
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    fireEvent.click(document.querySelectorAll<HTMLButtonElement>('.magic-note-record')[1]!)
    back()
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }))
    expect(screen.getByTestId('magic-note-editor')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(updateEntry).toHaveBeenCalledWith({ entryId, content, expectedRevision: 1 }))

    get.mockResolvedValue({ ...detail, entries: [...detail.entries, anotherEntry] })
    act(() => changeListener?.())
    await waitFor(() => expect(document.querySelectorAll('.magic-note-record')).toHaveLength(2))
    fireEvent.click(original.getByRole('button', { name: '编辑' }))
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    fireEvent.click(document.querySelectorAll<HTMLButtonElement>('.magic-note-record')[1]!)
    back()
    fireEvent.click(screen.getByRole('button', { name: '放弃草稿并切换' }))
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: '笔记列表' })).toBeVisible()
  })

  it('saves the composer after cancelling return without fetching another note or losing content', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    expect(document.querySelectorAll('.magic-note-composer')).toHaveLength(1)
    expect(document.querySelector('.magic-note-composer')).toContainElement(screen.getByRole('button', { name: '保存记录' }))
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    back()
    expect(get).toHaveBeenCalledOnce()
    expect(create).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }))
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    await waitFor(() => expect(createEntry).toHaveBeenCalledWith({ noteId, content }))
  })

  it('keeps an empty-cell table draft expanded after focus leaves the editor', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    fireEvent.click(screen.getByTestId('magic-note-table-editor'))
    screen.getByDisplayValue(detail.title).focus()
    expect(document.querySelector('.magic-note-composer')).toHaveClass('magic-note-composer--active')
  })

  it('saves an empty-cell table instead of treating it as an empty entry', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()

    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    expect(screen.getByText('请先输入记录内容')).toBeVisible()
    expect(createEntry).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('magic-note-table-editor'))
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    await waitFor(() => expect(createEntry).toHaveBeenCalledWith({
      noteId,
      content: { version: 1, ops: [{ insert: '\n', attributes: { table: 'row-1' } }] }
    }))
  })

  it('cancels a new entry only after confirming that its draft will be discarded', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    await waitFor(() => expect(screen.getByRole('button', { name: '返回总览' })).toHaveFocus())
    newEntry()
    const composer = document.querySelector('.magic-note-composer')!
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    const cancel = within(composer as HTMLElement).getByRole('button', { name: '取消' })
    // fireEvent.click does not focus like a native click; the modal must restore its actual opener.
    cancel.focus()
    fireEvent.click(cancel)
    expect(await screen.findByRole('alertdialog')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }))
    await waitFor(() => expect(screen.getByTestId('magic-note-editor')).toHaveFocus())
    expect(document.querySelector('.magic-note-composer')).toHaveClass('magic-note-composer--active')
    cancel.focus()
    fireEvent.click(cancel)
    fireEvent.click(await screen.findByRole('button', { name: '放弃草稿并切换' }))
    await waitFor(() => expect(document.querySelector('.magic-note-composer')).not.toHaveClass('magic-note-composer--active'))
    await waitFor(() => expect(document.getElementById(`magic-note-entry-${entryId}`)).toHaveFocus())
    expect(createEntry).not.toHaveBeenCalled()
  })

  it('edits only in the record column and restores focus and reading position on cancel', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    const article = document.getElementById(`magic-note-entry-${entryId}`)!
    const stream = document.querySelector<HTMLElement>('.magic-notes-stream-pane')!
    stream.scrollTop = 420
    fireEvent.click(within(article).getByRole('button', { name: '编辑' }))
    const dialog = screen.getByRole('region', { name: '编辑记录内容' })
    expect(dialog.parentElement).toBe(document.getElementById('magic-note-entry-focus-host'))
    expect(dialog).not.toHaveAttribute('aria-modal')
    expect(document.querySelector<HTMLElement>('.page-header')?.inert).not.toBe(true)
    expect(screen.getByRole('region', { name: '笔记列表' }).closest('[inert]')).toBeNull()
    expect(dialog).not.toHaveClass('magic-note-entry')
    await within(dialog).findByTestId('magic-note-editor')
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }))
    await waitFor(() => expect(within(article).getByRole('button', { name: '编辑' })).toHaveFocus())
    expect(stream.scrollTop).toBe(420)
  })

  it('keeps todo filters and search when opening its source note and returning', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await screen.findByText(detail.title)
    fireEvent.click(screen.getByRole('button', { name: '切换到待办' }))
    expect(screen.getByRole('region', { name: '待办列表' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '全部' }))
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '核对' } })
    const item = screen.getByRole('button', { name: /核对发布材料.*发布笔记/ })
    fireEvent.click(item)
    const source = await screen.findByRole('region', { name: '对应的笔记记录' })
    await within(source).findByText('记录正文')
    expect(screen.getByRole('region', { name: '待办详情' })).toContainElement(source)
    expect(screen.getByRole('heading', { name: todo.title })).toBeVisible()
    expect(screen.getByRole('searchbox')).toBeVisible()
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    expect(item).toHaveAttribute('aria-expanded', 'true')
    const scroll = vi.mocked(HTMLElement.prototype.scrollIntoView)
    fireEvent.click(screen.getByRole('button', { name: '打开原笔记修改' }))
    await screen.findByDisplayValue(detail.title)
    await waitFor(() => expect(scroll).toHaveBeenCalledWith({ block: 'center' }))
    expect(document.getElementById(`magic-note-entry-${entryId}`)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '返回待办' }))
    expect(screen.getByRole('button', { name: '切换到笔记' })).toBeVisible()
    expect(screen.getByRole('searchbox')).toHaveValue('核对')
    expect(screen.getByRole('button', { name: '全部' })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(item).toHaveFocus())
    expect(screen.getByRole('heading', { name: todo.title })).toBeVisible()
    fireEvent.click(item)
    expect(screen.queryByRole('heading', { name: todo.title })).not.toBeInTheDocument()
    expect(item).toHaveAttribute('aria-expanded', 'false')
  })

  it('clears searches and status filters when the overview has no results', async () => {
    listTodos.mockResolvedValue({ todos: [{ ...todo, completed: true }] })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await screen.findByText(detail.title)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '不存在' } })
    expect(screen.getByText('没有符合条件的笔记')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
    expect(screen.getByRole('searchbox')).toHaveValue('')
    fireEvent.click(screen.getByRole('button', { name: '切换到待办' }))
    expect(screen.getByText('没有符合条件的待办')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
    expect(screen.getByRole('button', { name: '全部' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(todo.title)).toBeVisible()
  })

  it('supports retrying initial overview and detail failures independently', async () => {
    list.mockRejectedValueOnce(new Error('list failed'))
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await screen.findByText('魔法笔记加载失败')
    expect(screen.queryByText('还没有笔记')).not.toBeInTheDocument()
    expect(screen.queryByText('还没有待办')).not.toBeInTheDocument()
    expect(onNotify).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await screen.findByText(detail.title)
    expect(get).not.toHaveBeenCalled()
    get.mockRejectedValueOnce(new Error('detail failed'))
    fireEvent.click(screen.getByRole('button', { name: /发布笔记.*条记录/ }))
    await screen.findByText('魔法笔记加载失败')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await screen.findByDisplayValue(detail.title)
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('ignores a late detail response after returning and opening another card', async () => {
    let resolveDetail!: (value: MagicNoteDetail) => void
    get.mockImplementationOnce(() => new Promise((resolve) => { resolveDetail = resolve }))
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    fireEvent.click(await screen.findByRole('button', { name: /发布笔记.*条记录/ }))
    back()
    await openNote(second.title)
    await act(async () => resolveDetail(detail))
    expect(screen.getByLabelText('笔记标题')).toHaveValue(second.title)
  })

  it('portals note actions with keyboard navigation, confirmation and outside dismissal', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    const trigger = await screen.findByRole('button', { name: `更多笔记操作 ${detail.title}` })
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({ right: 5000, bottom: 5000 } as DOMRect)
    fireEvent.click(trigger)
    const menu = screen.getByRole('menu')
    expect(menu.parentElement).toBe(document.body)
    expect(parseFloat(menu.style.left)).toBeLessThanOrEqual(window.innerWidth - 8)
    expect(parseFloat(menu.style.top)).toBeLessThanOrEqual(window.innerHeight - 8)
    expect(screen.getByRole('menuitem', { name: '置顶笔记' })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(screen.getByRole('menuitem', { name: '删除笔记' })).toHaveFocus()
    fireEvent.click(document.activeElement!)
    expect(screen.getByRole('alertdialog')).toHaveTextContent(detail.title)
    expect(screen.getByRole('button', { name: '取消' })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.getByRole('menuitem', { name: '删除笔记' })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(trigger).toHaveFocus()
    fireEvent.click(trigger)
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    fireEvent.click(trigger)
    act(() => screen.getByRole('searchbox').focus())
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('button', { name: '切换到待办' }))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(remove).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '切换到笔记' }))
    fireEvent.click(screen.getByRole('button', { name: `更多笔记操作 ${detail.title}` }))
    await openNote()
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('pins and deletes overview cards without opening a detail, retaining failed confirmation', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    const trigger = await screen.findByRole('button', { name: `更多笔记操作 ${detail.title}` })
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: '置顶笔记' }))
    await waitFor(() => expect(update).toHaveBeenCalledWith({ noteId, pinned: true, expectedRevision: 1 }))
    fireEvent.click(trigger)
    expect(screen.getByRole('menuitem', { name: '取消置顶' })).toBeVisible()
    update.mockRejectedValueOnce(new Error('revision conflict'))
    fireEvent.click(screen.getByRole('menuitem', { name: '取消置顶' }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'revision conflict' })))
    expect(update).toHaveBeenLastCalledWith({ noteId, pinned: false, expectedRevision: 2 })
    expect(document.querySelector('.magic-note-list-item__title')).toHaveTextContent(detail.title)
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: '删除笔记' }))
    remove.mockRejectedValueOnce(new Error('delete failed'))
    fireEvent.click(screen.getByRole('button', { name: '删除笔记' }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'delete failed' })))
    expect(screen.getByRole('alertdialog')).toBeVisible()
    list.mockResolvedValue({ notes: [second], tags: [] })
    fireEvent.click(screen.getByRole('button', { name: '删除笔记' }))
    await waitFor(() => expect(screen.queryByText(detail.title)).not.toBeInTheDocument())
    expect(screen.getByText(second.title)).toBeVisible()
    expect(get).not.toHaveBeenCalled()
  })
})

describe('MagicNotesWorkspace detail behavior', () => {
  it('pins one entry below the composer, replaces it, restores order on unpin and retains state on failure', async () => {
    const thirdEntryId = '00000000-0000-4000-8000-000000000614'
    let current: MagicNoteDetail = { ...detail, entryCount: 3, entries: [
      detail.entries[0]!,
      { ...detail.entries[0]!, id: createdEntryId, content: canvasContent, plainText: 'Canvas entry' },
      { ...detail.entries[0]!, id: thirdEntryId, plainText: 'Newest entry' }
    ] }
    get.mockImplementation(async () => current)
    update.mockImplementation(async (input) => {
      current = { ...current, pinnedEntryId: input.pinnedEntryId ?? undefined, revision: current.revision + 1 }
      return current
    })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    const order = (): string[] => [...document.querySelectorAll('.magic-note-entry-stream > article')].map((node) => node.id.replace('magic-note-entry-', ''))
    const entry = (id: string): HTMLElement => document.getElementById(`magic-note-entry-${id}`)!
    expect(order()).toEqual([thirdEntryId, createdEntryId, entryId])
    fireEvent.click(within(entry(entryId)).getByRole('button', { name: '置顶记录' }))
    await waitFor(() => {
      expect(order()).toEqual([entryId, thirdEntryId, createdEntryId])
      expect(within(entry(entryId)).getByRole('button', { name: '取消置顶记录' })).toHaveAttribute('aria-pressed', 'true')
      expect(within(entry(entryId)).getByRole('img', { name: '已置顶' })).toBeVisible()
    })
    expect(update).toHaveBeenLastCalledWith({ noteId, pinnedEntryId: entryId, expectedRevision: 1 })
    const composer = screen.getByTestId('magic-note-editor')
    expect(composer.compareDocumentPosition(entry(entryId)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(within(entry(createdEntryId)).getByRole('button', { name: '置顶记录' }))
    await waitFor(() => {
      expect(order()).toEqual([createdEntryId, thirdEntryId, entryId])
      expect(screen.getAllByRole('button', { name: '取消置顶记录' })).toHaveLength(1)
      expect(within(entry(entryId)).queryByRole('img', { name: '已置顶' })).not.toBeInTheDocument()
      expect(within(entry(createdEntryId)).getByRole('img', { name: '已置顶' })).toBeVisible()
    })
    update.mockRejectedValueOnce(new Error('Pin failed'))
    fireEvent.click(within(entry(createdEntryId)).getByRole('button', { name: '取消置顶记录' }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'Pin failed' })))
    expect(order()).toEqual([createdEntryId, thirdEntryId, entryId])
    fireEvent.click(within(entry(createdEntryId)).getByRole('button', { name: '取消置顶记录' }))
    await waitFor(() => expect(order()).toEqual([thirdEntryId, createdEntryId, entryId]))
    expect(document.querySelector('.magic-note-entry__pin')).not.toBeInTheDocument()
    expect(update).toHaveBeenLastCalledWith({ noteId, pinnedEntryId: null, expectedRevision: 3 })
  })

  it.each(['text', 'canvas'] as const)('exits %s editing after saving and stays out when automatic analysis completes', async (kind) => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-auto' })
    const originalContent = kind === 'canvas' ? canvasContent : detail.entries[0]!.content
    const editedContent = kind === 'canvas' ? { ...canvasContent, flow: { ops: [{ insert: 'Changed body\n' }] } } : content
    get.mockResolvedValue({ ...detail, entries: [{ ...detail.entries[0]!, content: originalContent }] })
    const saved = { ...detail, revision: 2, entries: [{ ...detail.entries[0]!, content: editedContent, revision: 2 }] }
    updateEntry.mockResolvedValue(saved)
    canvas.flush.mockResolvedValue(editedContent)
    let finish!: (value: MagicNoteDetail) => void
    analyze.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    const entry = within(screen.getByRole('article'))
    const editLabel = kind === 'canvas' ? '展开编辑画布' : '编辑'
    const editorId = kind === 'canvas' ? 'canvas-editor' : 'magic-note-editor'
    fireEvent.click(entry.getByRole('button', { name: editLabel }))
    fireEvent.click(within(screen.getByRole('region', { name: '编辑记录内容' })).getByTestId(editorId))
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(analyze).toHaveBeenCalledWith(entryId, expect.objectContaining({ expectedRevision: 2 })))
    expect(updateEntry).toHaveBeenCalledWith({ entryId, content: editedContent, expectedRevision: 1 })
    expect(entry.queryByTestId(editorId)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '保存修改' })).not.toBeInTheDocument()
    expect(entry.getByRole('button', { name: editLabel })).toBeVisible()
    await act(async () => finish({ ...saved, revision: 3, entries: [{ ...saved.entries[0]!, revision: 3 }] }))
    expect(entry.queryByTestId(editorId)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '保存修改' })).not.toBeInTheDocument()
    expect(entry.getByRole('button', { name: editLabel })).toBeEnabled()
    fireEvent.click(entry.getByRole('button', { name: editLabel }))
    expect(within(screen.getByRole('region', { name: '编辑记录内容' })).getByTestId(editorId)).toBeVisible()
  })

  it.each(['text', 'canvas'] as const)('retains the %s editor and draft after a failed save and exits after retry', async (kind) => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-auto' })
    const originalContent = kind === 'canvas' ? canvasContent : detail.entries[0]!.content
    const editedContent = kind === 'canvas' ? { ...canvasContent, flow: { ops: [{ insert: 'Unsaved body\n' }] } } : content
    get.mockResolvedValue({ ...detail, entries: [{ ...detail.entries[0]!, content: originalContent }] })
    const saved = { ...detail, revision: 2, entries: [{ ...detail.entries[0]!, content: editedContent, revision: 2 }] }
    updateEntry.mockRejectedValueOnce(new Error('save failed')).mockResolvedValue(saved)
    analyze.mockResolvedValue(saved)
    canvas.flush.mockResolvedValue(editedContent)
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    const entry = within(screen.getByRole('article'))
    const editLabel = kind === 'canvas' ? '展开编辑画布' : '编辑'
    const editorId = kind === 'canvas' ? 'canvas-editor' : 'magic-note-editor'
    fireEvent.click(entry.getByRole('button', { name: editLabel }))
    const editor = within(screen.getByRole('region', { name: '编辑记录内容' })).getByTestId(editorId)
    fireEvent.click(editor)
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'save failed' })))
    expect(within(screen.getByRole('region', { name: '编辑记录内容' })).getByTestId(editorId)).toBe(editor)
    expect(screen.getByRole('button', { name: '保存修改' })).toBeEnabled()
    expect(entry.getByRole('button', { name: editLabel })).toBeDisabled()
    expect(analyze).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(entry.getByRole('button', { name: editLabel })).toBeEnabled())
    expect(entry.queryByTestId(editorId)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '保存修改' })).not.toBeInTheDocument()
    expect(updateEntry).toHaveBeenCalledTimes(2)
    expect(updateEntry).toHaveBeenNthCalledWith(1, { entryId, content: editedContent, expectedRevision: 1 })
    expect(updateEntry).toHaveBeenNthCalledWith(2, { entryId, content: editedContent, expectedRevision: 1 })
  })

  it('selects the explicitly created ID when an Agent appends before the local create completes', async () => {
    const agentEntry = { ...detail.entries[0]!, id: 'agent-entry', plainText: 'Agent A' }
    const localEntry = { ...detail.entries[0]!, id: createdEntryId, content, plainText: 'Local B' }
    const laterEntry = { ...detail.entries[0]!, id: 'later-entry', plainText: 'Agent C' }
    const returned = { ...detail, entries: [...detail.entries, agentEntry, localEntry, laterEntry] }
    createEntry.mockResolvedValue({ ...returned, createdEntryId })
    updateEntry.mockResolvedValue(returned)
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '保存记录' })).toBeEnabled())
    openIndex()
    expect(screen.getByRole('button', { name: /Local B/ })).toHaveAttribute('aria-current', 'true')
    fireEvent.click(within(document.getElementById(`magic-note-entry-${createdEntryId}`)!).getByRole('button', { name: '编辑' }))
    expect(screen.getByRole('region', { name: '编辑记录内容' })).toHaveAttribute('data-entry-id', createdEntryId)
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(updateEntry).toHaveBeenCalledWith({ entryId: createdEntryId, content, expectedRevision: localEntry.revision }))
  })

  it.each(['cancel', 'save'] as const)('clears an edited text draft timer on %s and leaves the next composer usable', async (action) => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    showAi()
    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    vi.useFakeTimers()
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    if (action === 'cancel') {
      fireEvent.click(screen.getByRole('button', { name: '取消' }))
      fireEvent.click(screen.getByRole('button', { name: '放弃草稿并切换' }))
    } else await act(async () => { fireEvent.click(screen.getByRole('button', { name: '保存修改' })) })
    await act(() => vi.advanceTimersByTimeAsync(6000))
    expect(analyzeDraft).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: '保存修改' })).not.toBeInTheDocument()
    newEntry()
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(analyzeDraft).toHaveBeenCalledWith(content, expect.any(Object))
    expect(screen.getByText('这是最新的草稿评论。')).toBeVisible()
  })

  it.each(['cancel', 'save'] as const)('invalidates queued and in-flight edited draft analysis on %s', async (action) => {
    let finish!: (value: Awaited<ReturnType<DesktopApi['magicNotes']['analyzeDraft']>>) => void
    analyzeDraft.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    showAi()
    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    vi.useFakeTimers()
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    await act(() => vi.advanceTimersByTimeAsync(5000))
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(analyzeDraft).toHaveBeenCalledOnce()
    if (action === 'cancel') {
      fireEvent.click(screen.getByRole('button', { name: '取消' }))
      fireEvent.click(screen.getByRole('button', { name: '放弃草稿并切换' }))
    } else await act(async () => { fireEvent.click(screen.getByRole('button', { name: '保存修改' })) })
    const options = analyzeDraft.mock.calls[0]![1]
    act(() => analysisListener?.({ requestId: options.requestId, type: 'text', delta: 'Late stream', direction: 'general', format: 'combined' }))
    await act(async () => finish({ id: 'late', analyzedAt: detail.updatedAt, comments: [{ id: 'late', kind: 'summary', content: 'Late result' }] }))
    await act(() => vi.advanceTimersByTimeAsync(10000))
    expect(analyzeDraft).toHaveBeenCalledOnce()
    expect(screen.queryByText('Late stream')).not.toBeInTheDocument()
    expect(screen.queryByText('Late result')).not.toBeInTheDocument()
  })

  it('does not dispatch an abandoned edited draft after pending analysis settings resolve', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    let finish!: (value: ApplicationSettings) => void
    getSettings.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    vi.useFakeTimers()
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    await act(() => vi.advanceTimersByTimeAsync(5000))
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    fireEvent.click(screen.getByRole('button', { name: '放弃草稿并切换' }))
    await act(async () => finish(settings))
    expect(analyzeDraft).not.toHaveBeenCalled()
  })
  it('keeps a stable sibling list and detail, searches instructions and translates without reloading', async () => {
    listTodos.mockResolvedValue({ todos: [{ ...todo, instructions: '确认验收条件' }, otherTodo] })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openTodo()
    const first = screen.getByRole('button', { name: /核对发布材料.*发布笔记/ })
    expect(screen.getByRole('button', { name: '切换到笔记' })).toBeVisible()
    expect(screen.getByRole('separator', { name: '调整待办列表与详情宽度' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '返回总览' })).not.toBeInTheDocument()
    expect(first).toHaveAttribute('aria-controls', `magic-todo-detail-${todo.id}`)
    const list = first.closest('.magic-notes-list')!
    const pane = screen.getByRole('region', { name: '待办详情' })
    expect(list.parentElement).toContainElement(pane)
    expect(list).not.toContainElement(pane)
    const toolbar = screen.getByRole('searchbox').closest('.magic-todo-toolbar')!
    expect(toolbar).toContainElement(screen.getByRole('group', { name: '筛选待办' }))
    const css = readFileSync('src/renderer/src/styles-magic-notes.css', 'utf8')
    expect(css).toContain('grid-template-columns: var(--magic-notes-todo-width, 320px) 1px minmax(0, 1fr)')
    expect(css).toContain('@container magic-notes-page (max-width: 700px)')
    expect(css).toMatch(/\.magic-todo-workspace--selected > \.magic-notes-list,\s*\.magic-todo-detail--empty\s*\{\s*display: none/)
    fireEvent.click(screen.getByRole('button', { name: /准备演示.*演示笔记/ }))
    expect(first).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getAllByRole('region', { name: '待办详情' })).toHaveLength(1)
    expect(first.closest('.magic-notes-list')).toBe(list)
    fireEvent.click(screen.getByRole('button', { name: '返回待办列表' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /准备演示.*演示笔记/ })).toHaveFocus())
    expect(screen.queryByRole('region', { name: '待办详情' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '验收' } })
    expect(screen.queryByRole('region', { name: '待办详情' })).not.toBeInTheDocument()
    expect(screen.getByText('1 / 2 项')).toBeVisible()
    fireEvent.click(first)
    expect(screen.getByText('确认验收条件')).toBeVisible()
    await act(async () => { await i18n.changeLanguage('en-US') })
    expect(screen.getByRole('region', { name: 'To-do details' })).toBeVisible()
    expect(screen.getByPlaceholderText('Search tasks, instructions, or source notes')).toHaveValue('验收')
    expect(screen.getByText('1 / 2 items')).toBeVisible()
    expect(listTodos).toHaveBeenCalledOnce()
  })

  it('resizes the todo split and collapses note groups without clearing the selected detail', async () => {
    const view = render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openTodo()
    const separator = screen.getByRole('separator', { name: '调整待办列表与详情宽度' })
    Object.defineProperties(separator, { setPointerCapture: { value: vi.fn() }, hasPointerCapture: { value: () => true }, releasePointerCapture: { value: vi.fn() } })
    fireEvent.pointerDown(separator, { button: 0, pointerId: 21 })
    fireEvent.pointerMove(separator, { clientX: 401, pointerId: 21 })
    fireEvent.pointerUp(separator, { pointerId: 21 })
    expect(separator).toHaveAttribute('aria-valuenow', '400')
    fireEvent.keyDown(separator, { key: 'ArrowRight' })
    expect(separator).toHaveAttribute('aria-valuenow', '416')
    const group = screen.getByRole('button', { name: '发布笔记 (1)' })
    fireEvent.click(group)
    expect(group).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: /核对发布材料.*发布笔记/ })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: '待办详情' })).toBeVisible()
    fireEvent.click(group)
    expect(screen.getByRole('button', { name: /核对发布材料.*发布笔记/ })).toBeVisible()
    view.unmount()
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openTodo()
    expect(screen.getByRole('separator', { name: '调整待办列表与详情宽度' })).toHaveAttribute('aria-valuenow', '416')
  })

  it('retries source failures and ignores a late source from a previously expanded task', async () => {
    get.mockRejectedValueOnce(new Error('source failed'))
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openTodo()
    fireEvent.click(await screen.findByRole('button', { name: '重试加载来源' }))
    await within(screen.getByRole('region', { name: '对应的笔记记录' })).findByText('记录正文')
    expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'source failed' }))
    let finish!: (value: MagicNoteDetail) => void
    get.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    fireEvent.click(screen.getByRole('button', { name: /准备演示.*演示笔记/ }))
    await waitFor(() => expect(get).toHaveBeenLastCalledWith(secondNoteId))
    fireEvent.click(screen.getByRole('button', { name: /核对发布材料.*发布笔记/ }))
    await waitFor(() => expect(get).toHaveBeenLastCalledWith(noteId))
    await act(async () => finish(second))
    expect(within(screen.getByRole('region', { name: '对应的笔记记录' })).getByText('记录正文')).toBeVisible()
  })

  it('retains the expanded task and saved comments after completion or analysis failures', async () => {
    listTodos.mockResolvedValue({ todos: [{ ...todo, comments: [{ id: 'saved', kind: 'suggestion', content: '已保存的建议' }] }, otherTodo] })
    updateTodo.mockRejectedValueOnce(new Error('revision conflict'))
    analyzeTodo.mockRejectedValueOnce(new Error('model failed'))
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openTodo()
    const check = screen.getByRole('button', { name: `标记为已完成：${todo.title}` })
    fireEvent.click(check)
    await waitFor(() => expect(check).toBeEnabled())
    expect(check).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'AI 分析' }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'model failed' })))
    expect(screen.getByText('已保存的建议')).toBeVisible()
    expect(screen.getByRole('button', { name: /核对发布材料.*发布笔记/ })).toHaveAttribute('aria-expanded', 'true')
  })

  it('opens AI for notes with comments, keeps it closed for notes without, and persists a manual pin', async () => {
    const view = render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote(second.title)
    expect(screen.queryByRole('complementary', { name: 'AI 评论' })).not.toBeInTheDocument()
    fireEvent.click(document.getElementById(`magic-note-select-${noteId}`)!)
    await screen.findByDisplayValue(detail.title)
    // The first note already has comments, so AI opens without a pin.
    expect(screen.getByRole('complementary', { name: 'AI 评论' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '隐藏 AI 评论' }))
    expect(screen.queryByRole('complementary', { name: 'AI 评论' })).not.toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('goodbuddy.magic-notes-layout.v1')!)).toMatchObject({ aiPanePinned: false })
    fireEvent.click(document.getElementById(`magic-note-select-${secondNoteId}`)!)
    await screen.findByDisplayValue(second.title)
    fireEvent.click(screen.getByRole('button', { name: '显示 AI 评论' }))
    expect(JSON.parse(localStorage.getItem('goodbuddy.magic-notes-layout.v1')!)).toMatchObject({ aiPanePinned: true })
    view.unmount()
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote(second.title)
    expect(screen.getByRole('complementary', { name: 'AI 评论' })).toBeVisible()
  })

  it('retains AI visibility and width across navigation and remounts', async () => {
    const view = render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    showAi()
    const toggle = screen.getByRole('button', { name: '隐藏 AI 评论', expanded: true })
    expect(toggle).toHaveClass('icon-button')
    expect(toggle).toHaveAttribute('title', '隐藏 AI 评论')
    expect(toggle).toHaveAttribute('aria-controls', 'magic-notes-ai-pane')
    const pane = screen.getByRole('complementary', { name: 'AI 评论' })
    expect(pane).toHaveAttribute('id', toggle.getAttribute('aria-controls'))
    expect(within(pane).queryByText('AI 评论', { exact: true })).not.toBeInTheDocument()
    expect(pane.querySelector('.magic-notes-pane-heading')).toBeNull()
    expect(screen.queryByRole('group', { name: 'AI 评论形式' })).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'AI 评论方向' })).toBeVisible()
    fireEvent.keyDown(screen.getByRole('separator', { name: '调整编辑区与 AI 评论宽度' }), { key: 'End' })
    const width = screen.getByRole('separator', { name: '调整编辑区与 AI 评论宽度' }).getAttribute('aria-valuenow')
    toggle.focus()
    fireEvent.click(toggle)
    expect(toggle).toHaveFocus()
    expect(screen.getByRole('button', { name: '显示 AI 评论', expanded: false })).toBe(toggle)
    expect(toggle).toHaveAttribute('title', '显示 AI 评论')
    expect(screen.queryByRole('complementary', { name: 'AI 评论' })).not.toBeInTheDocument()
    view.unmount()
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    showAi()
    expect(screen.getByRole('separator', { name: '调整编辑区与 AI 评论宽度' })).toHaveAttribute('aria-valuenow', width)
    expect(JSON.parse(localStorage.getItem('goodbuddy.magic-notes-layout.v1')!)).toMatchObject({ recordIndexOpen: false, indexPaneWidth: 168, aiPaneWidth: Number(width) })
  })

  it('resizes AI with pointer and keyboard and disables resizing in narrow layouts', async () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1200)
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    const separator = screen.getByRole('separator', { name: '调整编辑区与 AI 评论宽度' })
    const layout = separator.closest('.magic-notes-layout') as HTMLElement
    const release = vi.fn()
    Object.defineProperties(separator, { setPointerCapture: { value: vi.fn() }, hasPointerCapture: { value: () => true }, releasePointerCapture: { value: release } })
    fireEvent.pointerDown(separator, { button: 0, clientX: 920, pointerId: 12 })
    fireEvent.pointerMove(separator, { clientX: 600, pointerId: 12 })
    expect(layout).toHaveClass('magic-notes-layout--resizing')
    expect(layout.style.getPropertyValue('--magic-notes-ai-width')).toBe('520px')
    fireEvent.pointerUp(separator, { pointerId: 12 })
    expect(release).toHaveBeenCalledWith(12)
    expect(layout).not.toHaveClass('magic-notes-layout--resizing')
    fireEvent.keyDown(separator, { key: 'Home' })
    expect(separator).toHaveAttribute('aria-valuenow', '240')
    fireEvent.keyDown(separator, { key: 'ArrowLeft' })
    expect(separator).toHaveAttribute('aria-valuenow', '256')
    fireEvent.keyDown(separator, { key: 'End' })
    expect(separator).toHaveAttribute('aria-valuenow', '520')
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(700)
    back()
    await openNote()
    // 601-800px keeps AI beside the editor, so it stays resizable.
    expect(screen.getByRole('separator', { name: '调整编辑区与 AI 评论宽度' })).toHaveAttribute('aria-disabled', 'false')
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(560)
    back()
    await openNote()
    expect(screen.getByRole('separator', { name: '调整编辑区与 AI 评论宽度' })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('separator', { name: '调整编辑区与 AI 评论宽度' })).toHaveAttribute('tabindex', '-1')
    const toggle = screen.getByRole('button', { name: '隐藏 AI 评论', expanded: true })
    fireEvent.click(toggle)
    expect(screen.queryByRole('complementary', { name: 'AI 评论' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '显示 AI 评论', expanded: false })).toBe(toggle)
    fireEvent.click(toggle)
    expect(screen.getByRole('complementary', { name: 'AI 评论' })).toBeVisible()
    expect(screen.getByRole('combobox', { name: 'AI 评论方向' })).toBeVisible()
  })

  it('resizes the record column, clamps against AI, and preserves preferences across hidden and narrow layouts', async () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1200)
    const view = render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    expect(screen.queryByRole('separator', { name: '调整记录索引宽度' })).not.toBeInTheDocument()
    openIndex()
    const separator = screen.getByRole('separator', { name: '调整记录索引宽度' })
    const layout = separator.closest('.magic-notes-layout') as HTMLElement
    expect(separator).toHaveAttribute('aria-valuenow', '168')
    expect(separator).toHaveAttribute('aria-controls', 'magic-notes-index')
    Object.defineProperties(separator, { setPointerCapture: { value: vi.fn() }, hasPointerCapture: { value: () => true }, releasePointerCapture: { value: vi.fn() } })
    fireEvent.pointerDown(separator, { button: 0, clientX: 168, pointerId: 7 })
    fireEvent.pointerMove(separator, { clientX: 900, pointerId: 8 })
    expect(layout.style.getPropertyValue('--magic-notes-index-width')).toBe('168px')
    fireEvent.pointerMove(separator, { clientX: 900, pointerId: 7 })
    expect(layout.style.getPropertyValue('--magic-notes-index-width')).toBe('320px')
    fireEvent.pointerUp(separator, { pointerId: 7 })
    expect(separator).toHaveAttribute('aria-valuenow', '320')
    fireEvent.pointerDown(separator, { button: 0, clientX: 320, pointerId: 9 })
    fireEvent.pointerMove(separator, { clientX: -100, pointerId: 9 })
    expect(layout.style.getPropertyValue('--magic-notes-index-width')).toBe('140px')
    fireEvent.pointerCancel(separator, { pointerId: 9 })
    expect(layout).not.toHaveClass('magic-notes-layout--resizing')
    fireEvent.keyDown(separator, { key: 'Home' })
    fireEvent.keyDown(separator, { key: 'ArrowLeft' })
    expect(separator).toHaveAttribute('aria-valuenow', '140')
    fireEvent.keyDown(separator, { key: 'ArrowRight' })
    expect(separator).toHaveAttribute('aria-valuenow', '156')
    fireEvent.keyDown(separator, { key: 'End' })
    expect(separator).toHaveAttribute('aria-valuenow', '320')
    fireEvent.click(document.getElementById('magic-notes-index-toggle')!)
    expect(screen.queryByRole('separator', { name: '调整记录索引宽度' })).not.toBeInTheDocument()
    expect(layout).toHaveClass('magic-notes-layout--index-hidden')
    fireEvent.click(document.getElementById('magic-notes-index-toggle')!)
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(820)
    back()
    await openNote()
    const index = screen.getByRole('separator', { name: '调整记录索引宽度' })
    const ai = screen.getByRole('separator', { name: '调整编辑区与 AI 评论宽度' })
    expect(Number(index.getAttribute('aria-valuenow')) + Number(ai.getAttribute('aria-valuenow')) + 18 + 300).toBeLessThanOrEqual(818)
    expect(JSON.parse(localStorage.getItem('goodbuddy.magic-notes-layout.v1')!).indexPaneWidth).toBe(320)
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(700)
    back()
    await openNote()
    fireEvent.click(document.getElementById('magic-notes-index-toggle')!)
    expect(screen.queryByRole('separator', { name: '调整记录索引宽度' })).not.toBeInTheDocument()
    view.unmount()
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1200)
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    expect(screen.getByRole('separator', { name: '调整记录索引宽度' })).toHaveAttribute('aria-valuenow', '320')
  })

  it('shows loading then the AI empty state for a note without entries', async () => {
    let resolveDetail!: (value: MagicNoteDetail) => void
    get.mockImplementationOnce(() => new Promise((resolve) => { resolveDetail = resolve }))
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    fireEvent.click(await screen.findByRole('button', { name: /发布笔记.*条记录/ }))
    fireEvent.click(await screen.findByRole('button', { name: '显示 AI 评论' }))
    const pane = screen.getByRole('complementary', { name: 'AI 评论' })
    expect(within(pane).getByText('正在加载笔记…')).toBeVisible()
    await act(async () => resolveDetail({ ...detail, entries: [], entryCount: 0 }))
    expect(within(pane).getByText('写完一句并停止输入 5 秒后，评论会显示在这里。')).toBeVisible()
  })

  it('keeps entry editing contained and supports deletion confirmation', async () => {
    const { container } = render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    expect(container.querySelector('.magic-note-detail-header > :first-child')).toBe(screen.getByLabelText('笔记标题'))
    expect(screen.getByRole('button', { name: '删除记录' })).toHaveClass('magic-note-entry__action-button', 'magic-note-entry__delete-button')
    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    expect(document.querySelector('.magic-note-entry__editor')).toBeVisible()
    expect(screen.getByRole('button', { name: '删除记录' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    fireEvent.click(screen.getByRole('button', { name: '删除记录' }))
    expect(screen.getByText('删除这条记录？此操作不可撤销。')).toBeVisible()
    expect(document.querySelector('.magic-note-entry__editor')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    expect(screen.queryByText('删除这条记录？此操作不可撤销。')).not.toBeInTheDocument()
  })

  it('preserves composer content across save failures and language changes', async () => {
    createEntry.mockRejectedValueOnce(new Error('save failed'))
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    await act(async () => { await i18n.changeLanguage('en-US') })
    fireEvent.click(screen.getByRole('button', { name: 'Save entry' }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'save failed' })))
    fireEvent.click(screen.getByRole('button', { name: 'Save entry' }))
    await waitFor(() => expect(createEntry).toHaveBeenCalledTimes(2))
    expect(createEntry).toHaveBeenNthCalledWith(1, { noteId, content })
    expect(createEntry).toHaveBeenNthCalledWith(2, { noteId, content })
    expect(list).toHaveBeenCalledOnce()
  })

  it.each(['create', 'edit'] as const)('finalizes %s before a todo refresh failure', async (operation) => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    listTodos.mockRejectedValueOnce(new Error('todo refresh failed'))
    if (operation === 'edit') fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    else newEntry()
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    fireEvent.click(screen.getByRole('button', { name: operation === 'create' ? '保存记录' : '保存修改' }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'todo refresh failed' })))
    expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({
      tone: 'success', message: operation === 'create' ? '记录已保存' : '记录已更新'
    }))
    if (operation === 'create') {
      expect(createEntry).toHaveBeenCalledOnce()
      expect(screen.getByRole('button', { name: '保存记录' })).toBeVisible()
    } else {
      expect(updateEntry).toHaveBeenCalledWith({ entryId, content, expectedRevision: 1 })
      expect(screen.queryByRole('button', { name: '保存修改' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: '编辑' })).toBeEnabled()
    }
  })

  it('synchronizes completion in the list without opening another task, and applies status filters', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openTodo()
    fireEvent.click(screen.getByRole('button', { name: '全部' }))
    fireEvent.click(screen.getByRole('button', { name: `标记为已完成：${todo.title}` }))
    await waitFor(() => expect(updateTodo).toHaveBeenCalledWith({ todoId: todo.id, completed: true, expectedRevision: 1 }))
    expect(screen.getByTestId('magic-note-checklist-state')).toHaveTextContent('checked')
    fireEvent.click(screen.getByRole('button', { name: `标记为未完成：${todo.title}` }))
    await waitFor(() => expect(updateTodo).toHaveBeenLastCalledWith({ todoId: todo.id, completed: false, expectedRevision: 2 }))
    await waitFor(() => expect(screen.getByTestId('magic-note-checklist-state')).toHaveTextContent('unchecked'))
    fireEvent.click(screen.getByRole('button', { name: /核对发布材料.*发布笔记/ }))
    fireEvent.click(screen.getByRole('button', { name: '未完成' }))
    fireEvent.click(screen.getByRole('button', { name: `标记为已完成：${todo.title}` }))
    await waitFor(() => expect(updateTodo).toHaveBeenCalledTimes(3))
    expect(screen.getByRole('button', { name: '切换到笔记' })).toBeVisible()
    expect(screen.queryByRole('region', { name: '待办详情' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /核对发布材料.*发布笔记/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /准备演示.*演示笔记/ })).toHaveAttribute('aria-expanded', 'false')
  })

  it('reuses AI for todo details with snapshotted streaming options', async () => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentFormat: 'narrative' })
    let finish!: (value: MagicTodoItem) => void
    analyzeTodo.mockImplementationOnce((_id, options) => new Promise((resolve) => {
      finish = resolve
      analysisListener?.({ requestId: options.requestId, type: 'text', delta: '正在扩展内容。', direction: 'expand', format: 'narrative' })
    }))
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openTodo()
    fireEvent.change(screen.getByRole('combobox', { name: 'AI 评论方向' }), { target: { value: 'expand' } })
    fireEvent.click(screen.getByRole('button', { name: 'AI 分析' }))
    await screen.findByText('正在扩展内容。')
    fireEvent.change(screen.getByRole('combobox', { name: 'AI 评论方向' }), { target: { value: 'polish' } })
    expect(screen.getByText(/正在生成 ·/)).toHaveTextContent('扩展写作')
    expect(screen.getByRole('button', { name: '打开原笔记修改' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /准备演示.*演示笔记/ })).toBeDisabled()
    expect(screen.queryByRole('button', { name: '返回总览' })).not.toBeInTheDocument()
    await act(async () => finish({ ...todo, comments: [{ id: 'result', kind: 'narrative', content: '扩展完成。', direction: 'expand', format: 'narrative' }] }))
    expect(screen.getByText('扩展完成。')).toBeVisible()
    expect(document.querySelector('.magic-note-comment__direction')).toHaveTextContent('扩展写作')
    expect(analyzeTodo).toHaveBeenCalledWith(todo.id, expect.objectContaining({ direction: 'expand', format: 'narrative' }))
    expect(screen.getByRole('combobox', { name: 'AI 评论方向' })).toHaveValue('polish')
  })

  it.each([true, false])('shows the updated checklist when opening the source after setting completion to %s', async (completed) => {
    listTodos.mockResolvedValue({ todos: [{ ...todo, completed: !completed }] })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await screen.findByText(detail.title)
    fireEvent.click(screen.getByRole('button', { name: '切换到待办' }))
    fireEvent.click(screen.getByRole('button', { name: '全部' }))
    fireEvent.click(screen.getByRole('button', { name: /核对发布材料.*发布笔记/ }))
    fireEvent.click(screen.getByRole('button', { name: `${completed ? '标记为已完成' : '标记为未完成'}：${todo.title}` }))
    await waitFor(() => expect(updateTodo).toHaveBeenCalledWith({ todoId: todo.id, completed, expectedRevision: 1 }))
    const result = await updateTodo.mock.results[0]!.value
    get.mockResolvedValue(result.note)
    expect(screen.getByRole('button', { name: `${completed ? '标记为未完成' : '标记为已完成'}：${todo.title}` })).toHaveAttribute('aria-pressed', String(completed))
    expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'success', message: completed ? '待办已完成' : '待办已恢复为未完成' }))
    fireEvent.click(screen.getByRole('button', { name: '打开原笔记修改' }))
    await screen.findByDisplayValue(detail.title)
    expect(within(screen.getByRole('region', { name: '笔记记录' })).getByTestId('magic-note-checklist-state')).toHaveTextContent(completed ? 'checked' : 'unchecked')
  })

  it('renders a completed todo analysis inline with default options', async () => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-manual' })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openTodo()
    fireEvent.click(screen.getByRole('button', { name: 'AI 分析' }))
    await within(screen.getByRole('region', { name: 'AI 评论' })).findByText('先补充明确的验收条件。')
    expect(analyzeTodo).toHaveBeenCalledWith(todo.id, expect.objectContaining({ requestId: expect.any(String), direction: 'general', format: 'combined' }))
    expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'success', message: 'AI 评论已添加' }))
  })

  it('automatically analyzes a saved entry in auto mode', async () => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-auto' })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    showAi()
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    await screen.findByText('保存后的自动评论。')
    expect(analyze).toHaveBeenCalledWith(createdEntryId, expect.objectContaining({ direction: 'general', format: 'combined' }))
  })

  it('retains manual entry analysis and the overview translations without reloading data', async () => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-manual' })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '重新分析' }))
    await waitFor(() => expect(analyze).toHaveBeenCalledWith(entryId, expect.objectContaining({ direction: 'general', format: 'combined' })))
    await waitFor(() => expect(screen.getByRole('button', { name: '返回总览' })).toBeEnabled())
    back()
    await act(async () => { await i18n.changeLanguage('en-US') })
    expect(screen.getByRole('heading', { name: 'Magic Notes' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Switch to to-dos' }))
    expect(screen.getByRole('button', { name: 'Switch to notes' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'New note' })).toBeVisible()
    expect(list).toHaveBeenCalledOnce()
  })

  it('does not show a discarded draft analysis in the next note', async () => {
    let finish!: (value: Awaited<ReturnType<DesktopApi['magicNotes']['analyzeDraft']>>) => void
    analyzeDraft.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    showAi()
    vi.useFakeTimers()
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(analyzeDraft).toHaveBeenCalledOnce()
    back()
    fireEvent.click(screen.getByRole('button', { name: '放弃草稿并切换' }))
    vi.useRealTimers()
    await openNote(second.title)
    expect(screen.queryByText(/正在生成 ·/)).not.toBeInTheDocument()
    await act(async () => finish({ id: 'old-analysis', comments: [{ id: 'old-comment', kind: 'summary', content: 'Discarded comment' }], analyzedAt: detail.updatedAt }))
    expect(screen.queryByText('Discarded comment')).not.toBeInTheDocument()
  })

  it('analyzes an unsaved draft five seconds after Enter and cancels queued work when leaving', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    showAi()
    vi.useFakeTimers()
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    await act(() => vi.advanceTimersByTimeAsync(4999))
    expect(analyzeDraft).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(analyzeDraft).toHaveBeenCalledWith(content, expect.objectContaining({ direction: 'general', format: 'combined' }))
    expect(screen.getByText('这是最新的草稿评论。')).toBeVisible()
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    back()
    fireEvent.click(screen.getByRole('button', { name: '放弃草稿并切换' }))
    await act(() => vi.advanceTimersByTimeAsync(6000))
    expect(analyzeDraft).toHaveBeenCalledOnce()
  })
})

describe('MagicNotesWorkspace canvas integration', () => {
  it('compares flush with the normalized saved baseline, preserves it on unchanged refresh, and protects failed/new edits', async () => {
    const original = { ...detail, entries: [{ ...detail.entries[0]!, content: canvasContent }] }
    get.mockResolvedValue(original)
    const saved = { ...original, entries: [{ ...original.entries[0]!, revision: 2 }] }
    updateEntry.mockResolvedValue(saved)
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '展开编辑画布' })).toBeEnabled())
    expect(screen.queryByTestId('canvas-editor')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
    const normalized = { ...canvasContent, flow: { version: 1 as const, ops: [{ insert: '\n' }] } }
    act(() => canvas.ready?.(normalized))
    canvas.flush.mockResolvedValue(normalized)
    get.mockResolvedValue(saved)
    const editor = screen.getByTestId('canvas-editor')
    act(() => changeListener?.())
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    await act(async () => {})
    expect(screen.getByTestId('canvas-editor')).toBe(editor)
    back()
    await waitFor(() => expect(screen.queryByRole('region', { name: '笔记记录' })).not.toBeInTheDocument())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
    act(() => canvas.ready?.(normalized))
    canvas.flush.mockResolvedValue({ ...normalized, flow: { ops: [{ insert: 'New edit\n' }] } })
    updateEntry.mockRejectedValueOnce(new Error('Write failed'))
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'Write failed' })))
    back()
    await screen.findByRole('alertdialog')
    expect(updateEntry).toHaveBeenLastCalledWith(expect.objectContaining({ expectedRevision: 2 }))
  })

  it('collapses the left index and AI independently without remounting the editor', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    const editor = screen.getByTestId('magic-note-editor')
    // The record index starts collapsed; its icon toggle sits in the note toolbar.
    const toggle = screen.getByRole('button', { name: '展开记录索引' })
    expect(toggle.closest('[role="toolbar"]')).toHaveAccessibleName('笔记工具栏')
    expect(screen.getByRole('button', { name: '收起笔记列表' }).nextElementSibling).toBe(toggle)
    const aiToggle = screen.getByRole('button', { name: '隐藏 AI 评论' })
    expect(toggle).toHaveAttribute('aria-controls', 'magic-notes-index')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(document.querySelector('.magic-notes-index-pane')).toHaveAttribute('hidden')
    expect(document.querySelector('.magic-notes-layout')).toHaveClass('magic-notes-layout--index-hidden')
    toggle.focus()
    fireEvent.click(toggle)
    expect(toggle).toHaveFocus()
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(toggle).toHaveAttribute('title', '收起记录索引')
    expect(screen.getByRole('navigation', { name: '记录' })).toBeVisible()
    expect(screen.getByRole('complementary', { name: 'AI 评论' })).toBeVisible()
    fireEvent.click(aiToggle)
    expect(aiToggle).toHaveAttribute('aria-label', '显示 AI 评论')
    expect(screen.queryByRole('complementary', { name: 'AI 评论' })).not.toBeInTheDocument()
    fireEvent.click(toggle)
    expect(screen.queryByRole('navigation', { name: '记录' })).not.toBeInTheDocument()
    expect(screen.getByTestId('magic-note-editor')).toBe(editor)
  })

  it('opens and closes the narrow index beside the back button and returns Escape focus', async () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(700)
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    const toggle = screen.getByRole('button', { name: '展开记录索引' })
    expect(toggle.closest('[role="toolbar"]')).toHaveAccessibleName('笔记工具栏')
    expect(screen.getByRole('button', { name: '返回总览' }).closest('.page-header__actions')).not.toBeNull()
    expect(document.querySelector('.magic-notes-index-pane')).toHaveAttribute('hidden')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    const index = screen.getByRole('navigation', { name: '记录' })
    within(index).getAllByRole('button')[0]!.focus()
    fireEvent.keyDown(index, { key: 'Escape' })
    expect(toggle).toHaveFocus()
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(index).not.toBeVisible()
    const css = readFileSync('src/renderer/src/styles-magic-notes.css', 'utf8')
    expect(css).toMatch(/\.magic-notes-layout--index-hidden\s*\{\s*grid-template-columns: minmax\(300px, 1fr\) 9px/)
    expect(css).toMatch(/\.magic-notes-layout--index-hidden\.magic-notes-layout--ai-hidden\s*\{\s*grid-template-columns: minmax\(0, 1fr\)/)
    expect(css).toMatch(/@container magic-notes-detail \(max-width: 800px\)\s*\{\s*\.magic-notes-layout\s*\{\s*grid-template-columns: minmax\(300px, 1fr\) 9px var\(--magic-notes-ai-width, 280px\)/)
    expect(css).toMatch(/@container magic-notes-detail \(max-width: 600px\)\s*\{\s*\.magic-notes-layout\s*\{\s*grid-template-columns: minmax\(0, 1fr\)/)
  })
  it.each(['immediate', 'after-save-auto', 'after-save-manual'] as const)('keeps canvas actions above the editor without duplicate hints or footer actions (%s)', async (mode) => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: mode })
    const canvasDetail = { ...detail, entries: [{ ...detail.entries[0]!, content: canvasContent, comments: [] }] }
    get.mockResolvedValue(canvasDetail)
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    fireEvent.click(screen.getByRole('button', { name: '画布' }))
    showAi()
    const header = document.querySelector('.magic-note-composer__header')!
    const actions = header.querySelector('.magic-note-canvas-actions')!
    expect(Array.from(actions.querySelectorAll('button'), (button) => button.textContent)).toEqual(['分析画布草稿', '取消', '保存记录'])
    expect(header.nextElementSibling).toBe(screen.getByTestId('canvas-editor'))
    expect(screen.getAllByRole('button', { name: '取消' })).toHaveLength(1)
    expect(document.querySelector('.magic-note-composer > footer')).toBeNull()
    expect(screen.queryByText(/不随笔画自动请求|保存后自动分析画布/)).not.toBeInTheDocument()
    // An empty flush permits switching to the saved record without a dirty draft.
    canvas.flush.mockResolvedValueOnce({ ...canvasContent, pages: [{ ...canvasContent.pages[0]!, objects: [] }] })
    fireEvent.click(document.querySelector<HTMLButtonElement>('.magic-note-record')!)
    await waitFor(() => expect(screen.getByRole('button', { name: '展开编辑画布' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
    await screen.findByTestId('canvas-editor')
    const focusEditor = screen.getByRole('region', { name: '编辑记录内容' })
    const editHeader = focusEditor.querySelector('header')!
    expect(Array.from(editHeader.querySelectorAll('button'), (button) => button.textContent)).toEqual(['分析画布草稿', '取消', '保存修改'])
    expect(editHeader.nextElementSibling).toContainElement(screen.getByTestId('canvas-editor'))
    expect(focusEditor.querySelectorAll('.magic-note-entry__editor-actions')).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: '保存修改' })).toHaveLength(1)
    expect(screen.getByRole('button', { name: '保存修改' })).toHaveClass('primary-button')
    expect(screen.queryByText(/不随笔画自动请求|保存后自动分析画布/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    await screen.findByRole('button', { name: '展开编辑画布' })
    expect(updateEntry).not.toHaveBeenCalled()
    const css = readFileSync('src/renderer/src/styles-magic-notes.css', 'utf8')
    expect(css).toMatch(/\.magic-note-canvas-actions\s*\{[^}]*justify-content: flex-end;[^}]*flex-wrap: wrap;[^}]*margin-left: auto;/)
    expect(css).toMatch(/\.magic-note-entry > header\s*\{[^}]*flex-wrap: wrap;/)
  })

  it.each(['create', 'edit', 'draft', 'entry', 'todo'] as const)('skips image capture for the current text-only default model during %s analysis', async (action) => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-auto' })
    // The selected profile wins over a stale top-level capability flag.
    getRuntime.mockResolvedValue({ supportsImageInput: true, defaultModelProfileId: 'text', modelProfiles: [{ id: 'vision', supportsImageInput: true }, { id: 'text', supportsImageInput: false }] })
    get.mockResolvedValue({ ...detail, entries: [{ ...detail.entries[0]!, content: canvasContent }] })
    canvas.capture.mockResolvedValue([{ pageId: 'page-1', text: 'First page', dataUrl: '' }])
    canvas.viewCapture.mockResolvedValue([{ pageId: 'page-1', text: 'First page', dataUrl: '' }])
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    if (action === 'todo') {
      await openTodo()
      await screen.findByTestId('canvas-content')
      fireEvent.click(screen.getByRole('button', { name: 'AI 分析' }))
    } else {
      await openNote()
      if (action === 'entry') fireEvent.click(screen.getByRole('button', { name: '重新分析' }))
      else if (action === 'edit') {
        fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
        await screen.findByTestId('canvas-editor')
        canvas.flush.mockResolvedValue({ ...canvasContent, flow: { ops: [{ insert: 'New text\n' }] } })
        fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
      } else {
        newEntry()
        fireEvent.click(screen.getByRole('button', { name: '画布' }))
        fireEvent.click(screen.getByRole('button', { name: action === 'draft' ? '分析画布草稿' : '保存记录' }))
      }
    }
    const analyzeCall = action === 'todo' ? analyzeTodo : action === 'draft' ? analyzeDraft : analyze
    await waitFor(() => expect(analyzeCall).toHaveBeenCalledOnce())
    expect(analyzeCall.mock.calls[0]![1]).not.toHaveProperty('canvasImages')
    expect(getRuntime).toHaveBeenCalledOnce()
    expect(action === 'entry' || action === 'todo' ? canvas.viewCapture : canvas.capture).toHaveBeenCalledWith(1, false)
    expect(analyzeCall.mock.calls[0]![1]).toHaveProperty('canvasPageText', [{ pageId: 'page-1', text: 'First page' }])
  })

  describe('free-form question', () => {
    const pane = (): HTMLElement => screen.getByRole('complementary', { name: 'AI 评论' })
    const ask$ = async (text: string): Promise<void> => {
      fireEvent.change(within(pane()).getByRole('textbox', { name: '自由问答' }), { target: { value: text } })
      fireEvent.click(within(pane()).getByRole('button', { name: '提问' }))
    }

    it('offers the three context scopes with the product wording', async () => {
      render(<MagicNotesWorkspace onNotify={onNotify} />)
      await openNote()
      showAi()
      const select = within(pane()).getByRole('combobox', { name: '上下文' })
      expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual(['当前页', '指定页码', '全部文档'])
      expect(within(pane()).queryByRole('spinbutton')).not.toBeInTheDocument()
      fireEvent.change(select, { target: { value: 'pages' } })
      expect(within(pane()).getByRole('spinbutton', { name: '起始页' })).toBeVisible()
      expect(within(pane()).getByRole('spinbutton', { name: '结束页' })).toBeVisible()
    })

    it('disables asking until text is entered, then shows the answer and clears the draft', async () => {
      render(<MagicNotesWorkspace onNotify={onNotify} />)
      await openNote()
      showAi()
      expect(within(pane()).getByRole('button', { name: '提问' })).toBeDisabled()
      await ask$('发布前要检查什么？')
      await within(pane()).findByText('这是回答。')
      expect(ask).toHaveBeenCalledWith({ noteId, question: '发布前要检查什么？', scope: 'page', entryId: detail.entries[0]!.id, pageStart: 1, pageEnd: 1, contexts: [{ entryId, revision: 1, pages: [] }], history: [] })
      expect(within(pane()).getByText('发布前要检查什么？')).toBeVisible()
      expect(within(pane()).getByRole('textbox', { name: '自由问答' })).toHaveValue('')
    })

    it('sends no entry for the whole document scope', async () => {
      render(<MagicNotesWorkspace onNotify={onNotify} />)
      await openNote()
      showAi()
      fireEvent.change(within(pane()).getByRole('combobox', { name: '上下文' }), { target: { value: 'document' } })
      await ask$('总结全文')
      await waitFor(() => expect(ask).toHaveBeenCalledOnce())
      expect(ask).toHaveBeenCalledWith({ noteId, question: '总结全文', scope: 'document', contexts: [{ entryId, revision: 1, pages: [] }], history: [] })
    })

    it('uses the record receiving pointer or keyboard focus for current-page questions', async () => {
      get.mockResolvedValue({ ...detail, entries: [detail.entries[0]!, { ...detail.entries[0]!, id: createdEntryId }] })
      render(<MagicNotesWorkspace onNotify={onNotify} />)
      await openNote()
      showAi()
      fireEvent.pointerDown(document.getElementById(`magic-note-entry-${entryId}`)!)
      await ask$('读这一条')
      await within(pane()).findByText('这是回答。')
      expect(ask.mock.calls[0]![0].entryId).toBe(entryId)
      fireEvent.focus(document.getElementById(`magic-note-entry-${createdEntryId}`)!)
      await ask$('再读另一条')
      await waitFor(() => expect(ask).toHaveBeenCalledTimes(2))
      expect(ask.mock.calls[1]![0].entryId).toBe(createdEntryId)
    })

    it('sends the page range and the matching page text and images for a canvas entry', async () => {
      get.mockResolvedValue({ ...detail, entries: [{ ...detail.entries[0]!, content: { ...canvasContent, pages: [1, 2, 3].map(i => ({ ...canvasContent.pages[0]!, id: `page-${i}` })) } }] })
      canvas.viewCapture.mockImplementation(async (_count, _images, page) => [{ pageId: `page-${page}`, text: page === 2 ? 'Second' : 'Third', dataUrl: 'data:image/png;base64,YQ==' }])
      render(<MagicNotesWorkspace onNotify={onNotify} />)
      await openNote()
      showAi()
      fireEvent.change(within(pane()).getByRole('combobox', { name: '上下文' }), { target: { value: 'pages' } })
      fireEvent.change(within(pane()).getByRole('spinbutton', { name: '起始页' }), { target: { value: '2' } })
      fireEvent.change(within(pane()).getByRole('spinbutton', { name: '结束页' }), { target: { value: '3' } })
      await ask$('这两页讲了什么？')
      await waitFor(() => expect(ask).toHaveBeenCalledOnce())
      expect(canvas.viewCapture).toHaveBeenCalledWith(1, true, 2)
      expect(canvas.viewCapture).toHaveBeenCalledWith(1, true, 3)
      expect(ask).toHaveBeenCalledWith(expect.objectContaining({
        scope: 'pages', pageStart: 2, pageEnd: 3,
        contexts: [{ entryId, revision: 1, pages: [{ pageId: 'page-2', text: 'Second', dataUrl: 'data:image/png;base64,YQ==' }, { pageId: 'page-3', text: 'Third', dataUrl: 'data:image/png;base64,YQ==' }] }]
      }))
    })

    it('reports a failed answer and keeps the draft for retry', async () => {
      ask.mockRejectedValueOnce(new Error('AI 问答超时'))
      render(<MagicNotesWorkspace onNotify={onNotify} />)
      await openNote()
      showAi()
      await ask$('再问一次')
      await waitFor(() => expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error' })))
      expect(within(pane()).getByRole('textbox', { name: '自由问答' })).toHaveValue('再问一次')
      expect(within(pane()).getByRole('button', { name: '提问' })).toBeEnabled()
    })
  })

  it('reads fresh capability for every analysis rather than caching the previous model', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    fireEvent.click(screen.getByRole('button', { name: '画布' }))
    fireEvent.click(screen.getByRole('button', { name: '分析画布草稿' }))
    await waitFor(() => expect(analyzeDraft).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.getByRole('button', { name: '分析画布草稿' })).toBeEnabled())
    getRuntime.mockResolvedValue({ supportsImageInput: false, defaultModelProfileId: 'text', modelProfiles: [{ id: 'text', supportsImageInput: false }] })
    fireEvent.click(screen.getByRole('button', { name: '分析画布草稿' }))
    await waitFor(() => expect(analyzeDraft).toHaveBeenCalledTimes(2))
    expect(analyzeDraft.mock.calls[0]![1]).toHaveProperty('canvasImages', canvasImages)
    expect(analyzeDraft.mock.calls[1]![1]).not.toHaveProperty('canvasImages')
    expect(canvas.capture).toHaveBeenNthCalledWith(1, 1, true)
    expect(canvas.capture).toHaveBeenNthCalledWith(2, 1, false)
    expect(getRuntime).toHaveBeenCalledTimes(2)
  })

  it('still updates an entry if automatic analysis preparation fails', async () => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-auto' })
    get.mockResolvedValue({ ...detail, entries: [{ ...detail.entries[0]!, content: canvasContent }] })
    canvas.capture.mockRejectedValue(new Error('capture failed'))
    canvas.flush.mockResolvedValue({ ...canvasContent, flow: { ops: [{ insert: 'Changed body\n' }] } })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
    await screen.findByTestId('canvas-editor')
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ message: '记录已保存，但自动分析失败：capture failed。可稍后重新分析。' })))
    expect(updateEntry).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: '保存修改' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('canvas-editor')).not.toBeInTheDocument()
    expect(analyze).not.toHaveBeenCalled()
  })

  it.each(['change', 'cancel', 'save', 'switch'] as const)('clears canvas draft comments on %s without leaving stale analysis', async (action) => {
    get.mockResolvedValue({ ...detail, entries: [{ ...detail.entries[0]!, content: canvasContent }, { ...detail.entries[0]!, id: createdEntryId }] })
    analyzeDraft.mockResolvedValue({ id: 'canvas-draft', analyzedAt: detail.updatedAt, comments: [{ id: 'draft', kind: 'summary', content: 'Canvas draft result' }] })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(document.querySelectorAll<HTMLButtonElement>('.magic-note-record')[0]!)
    showAi()
    fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
    const editor = await screen.findByTestId('canvas-editor')
    fireEvent.click(screen.getByRole('button', { name: '分析画布草稿' }))
    await screen.findByText('Canvas draft result')
    await waitFor(() => expect(screen.getByRole('button', { name: '分析画布草稿' })).toBeEnabled())
    if (action === 'change') {
      // The editor mock emits canvasContent; change its ref snapshot first via flush.
      canvas.flush.mockResolvedValue({ ...canvasContent, flow: { ops: [{ insert: 'Changed text' }] } })
      fireEvent.click(screen.getByRole('button', { name: '分析画布草稿' }))
      await waitFor(() => expect(analyzeDraft).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(editor).toBeEnabled())
      fireEvent.click(editor)
    } else if (action === 'cancel') fireEvent.click(screen.getByRole('button', { name: '取消' }))
    else if (action === 'save') fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    else fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    await waitFor(() => expect(screen.queryByText('Canvas draft result')).not.toBeInTheDocument())
  })

  it.each([
    ['canvas-images', true], ['text-fallback', false], ['text', false], [undefined, false]
  ] as const)('re-analyzes moved canvas objects only when existing comments used %s', async (inputMode, expected) => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-auto' })
    get.mockResolvedValue({ ...detail, entries: [{ ...detail.entries[0]!, content: canvasContent,
      comments: [{ ...detail.entries[0]!.comments[0]!, inputMode }] }] })
    const moved = structuredClone(canvasContent)
    moved.pages[0]!.objects[0]!.left = 150
    canvas.flush.mockResolvedValue(moved)
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
    await screen.findByTestId('canvas-editor')
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(updateEntry).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.getByRole('button', { name: '保存记录' })).toBeEnabled())
    expect(screen.queryByRole('button', { name: '保存修改' })).not.toBeInTheDocument()
    expect(analyze).toHaveBeenCalledTimes(expected ? 1 : 0)
    expect(canvas.capture).toHaveBeenCalledTimes(expected ? 1 : 0)
  })

  it.each([false, true])('without existing comments, analyzes semantic changes=%s but skips layout-only edits', async (semanticChange) => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-auto' })
    get.mockResolvedValue({ ...detail, entries: [{ ...detail.entries[0]!, content: canvasContent, comments: [] }] })
    const edited = structuredClone(canvasContent)
    edited.pages[0]!.objects[0]!.left = 200
    if (semanticChange) edited.pages[0]!.objects.push({ type: 'path', path: [['M', 0, 0], ['L', 100, 100]] })
    canvas.flush.mockResolvedValue(edited)
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
    await screen.findByTestId('canvas-editor')
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(updateEntry).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.getByRole('button', { name: '保存记录' })).toBeEnabled())
    expect(screen.queryByRole('button', { name: '保存修改' })).not.toBeInTheDocument()
    expect(analyze).toHaveBeenCalledTimes(semanticChange ? 1 : 0)
  })

  it('clears rich-text draft comments when switching to a saved canvas', async () => {
    get.mockResolvedValue({ ...detail, entries: [{ ...detail.entries[0]!, content: canvasContent }] })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    showAi()
    vi.useFakeTimers()
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(screen.getByText('这是最新的草稿评论。')).toBeVisible()
    vi.useRealTimers()
    analyzeDraft.mockResolvedValue({ id: 'canvas', analyzedAt: detail.updatedAt, comments: [{ id: 'canvas-comment', kind: 'summary', content: 'Canvas-only result' }] })
    fireEvent.click(document.querySelector<HTMLButtonElement>('.magic-note-record')!)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
    fireEvent.click(screen.getByRole('button', { name: '放弃草稿并切换' }))
    showAi()
    await screen.findByTestId('canvas-editor')
    fireEvent.click(screen.getByRole('button', { name: '分析画布草稿' }))
    await screen.findByText('Canvas-only result')
    await waitFor(() => expect(screen.getByRole('button', { name: '取消' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByText('Canvas-only result')).not.toBeInTheDocument())
    expect(screen.queryByText('这是最新的草稿评论。')).not.toBeInTheDocument()
  })

  it('does not re-analyze unchanged canvas-image content and uses refreshed comment metadata', async () => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-auto' })
    const entry = { ...detail.entries[0]!, content: canvasContent, comments: [{ ...detail.entries[0]!.comments[0]!, inputMode: 'canvas-images' as const }] }
    get.mockResolvedValue({ ...detail, entries: [entry] })
    updateEntry.mockResolvedValue({ ...detail, entries: [entry] })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
    await screen.findByTestId('canvas-editor')
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(updateEntry).toHaveBeenCalledOnce())
    expect(analyze).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByRole('button', { name: '展开编辑画布' })).toBeEnabled())
    expect(screen.queryByTestId('canvas-editor')).not.toBeInTheDocument()
    showAi()
    fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
    get.mockResolvedValue({ ...detail, entries: [{ ...entry, comments: [{ ...entry.comments[0]!, inputMode: 'text-fallback' }] }] })
    act(() => changeListener?.())
    await screen.findByText('仅文字分析（未使用画布图像）')
    const moved = structuredClone(canvasContent)
    moved.pages[0]!.objects[0]!.left = 300
    canvas.flush.mockResolvedValue(moved)
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(updateEntry).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByRole('button', { name: '展开编辑画布' })).toBeEnabled())
    expect(screen.queryByTestId('canvas-editor')).not.toBeInTheDocument()
    expect(analyze).not.toHaveBeenCalled()
  })

  it('guards switching record types and preserves a failed save through retry', async () => {
    createEntry.mockRejectedValueOnce(new Error('canvas save failed'))
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    const typeSwitch = screen.getByRole('group', { name: '新记录类型' })
    expect(typeSwitch).toHaveClass('segmented-control')
    expect(within(typeSwitch).getByRole('button', { name: '文字' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.querySelector('.magic-note-composer__title')).toHaveTextContent('新记录')
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    const textEditor = screen.getByTestId('magic-note-editor')
    fireEvent.click(within(typeSwitch).getByRole('button', { name: '文字' }))
    expect(screen.getByTestId('magic-note-editor')).toBe(textEditor)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '画布' }))
    expect(screen.getByRole('alertdialog')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }))
    expect(screen.getByTestId('magic-note-editor')).toBeVisible()
    expect(within(typeSwitch).getByRole('button', { name: '文字' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: '画布' }))
    fireEvent.click(screen.getByRole('button', { name: '放弃草稿并切换' }))
    const editor = screen.getByTestId('canvas-editor')
    expect(screen.getByRole('button', { name: '画布' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'canvas save failed' })))
    expect(screen.getByTestId('canvas-editor')).toBe(editor)
    fireEvent.click(screen.getByRole('button', { name: '文字' }))
    await screen.findByRole('alertdialog')
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }))
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    await waitFor(() => expect(createEntry).toHaveBeenCalledTimes(2))
    expect(createEntry).toHaveBeenLastCalledWith({ noteId, content: canvasContent })
    expect(canvas.flush.mock.invocationCallOrder[0]).toBeLessThan(createEntry.mock.invocationCallOrder[0]!)
  })

  it.each(['create', 'edit', 'entry', 'todo', 'draft'] as const)('sends the captured source revision through the production schema for %s analysis', async (action) => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-auto' })
    const source = { ...detail.entries[0]!, content: canvasContent, revision: 7 }
    get.mockResolvedValue({ ...detail, revision: 20, entries: [source] })
    const changed = { ...canvasContent, flow: { ops: [{ insert: 'Changed body\n' }] } }
    canvas.flush.mockResolvedValue(changed)
    const savedId = action === 'create' ? createdEntryId : entryId
    const saved = { ...detail, revision: 30, entries: [
      { ...source, id: savedId, content: changed, revision: 11 },
      { ...source, id: secondNoteId, revision: 91 }
    ] }
    createEntry.mockResolvedValue({ ...saved, createdEntryId: savedId })
    updateEntry.mockResolvedValue(saved)
    analyze.mockResolvedValue(saved)
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    if (action === 'todo') {
      await openTodo()
      await screen.findByTestId('canvas-content')
      fireEvent.click(screen.getByRole('button', { name: 'AI 分析' }))
    } else {
      await openNote()
      if (action === 'entry') fireEvent.click(screen.getByRole('button', { name: '重新分析' }))
      else if (action === 'edit') {
        fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
        await screen.findByTestId('canvas-editor')
        fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
      } else {
        fireEvent.click(screen.getByRole('button', { name: '画布' }))
        fireEvent.click(screen.getByRole('button', { name: action === 'draft' ? '分析画布草稿' : '保存记录' }))
      }
    }
    const call = action === 'todo' ? analyzeTodo : action === 'draft' ? analyzeDraft : analyze
    await waitFor(() => expect(call).toHaveBeenCalledOnce())
    expect(call.mock.calls[0]![1]).toEqual({
      requestId: expect.any(String), direction: 'general', format: 'combined', canvasImages,
      canvasPageText: [{ pageId: 'page-1', text: '' }],
      ...(action === 'todo' ? { sourceEntryRevision: 7 } : action === 'draft' ? {} : { expectedRevision: action === 'entry' ? 7 : 11 })
    })
    if (action !== 'todo' && action !== 'draft') expect(analyze.mock.calls[0]![0]).toBe(savedId)
  })

  it.each(['entry', 'todo'] as const)('keeps the original %s revision when an external refresh finishes during capture', async (action) => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-manual' })
    const source = { ...detail, entries: [{ ...detail.entries[0]!, content: canvasContent, revision: 7 }] }
    get.mockResolvedValue(source)
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    if (action === 'todo') await openTodo()
    else await openNote()
    await screen.findByTestId('canvas-content')
    let finishRefresh!: (detail: MagicNoteDetail) => void
    get.mockImplementationOnce(() => new Promise(resolve => { finishRefresh = resolve }))
    listTodos.mockResolvedValue({ todos: [{ ...todo }, { ...otherTodo }] })
    act(() => changeListener?.())
    await waitFor(() => expect(finishRefresh).toBeDefined())
    let finishCapture!: (images: typeof canvasImages) => void
    canvas.viewCapture.mockImplementationOnce(() => new Promise(resolve => { finishCapture = resolve }))
    fireEvent.click(screen.getByRole('button', { name: action === 'todo' ? 'AI 分析' : '重新分析' }))
    await waitFor(() => expect(finishCapture).toBeDefined())
    await act(async () => finishRefresh({ ...source, revision: 50, entries: [{ ...source.entries[0]!, revision: 19 }] }))
    await act(async () => finishCapture(canvasImages))
    const call = action === 'todo' ? analyzeTodo : analyze
    await waitFor(() => expect(call).toHaveBeenCalledOnce())
    expect(call.mock.calls[0]![1]).toEqual(expect.objectContaining({ canvasImages,
      ...(action === 'todo' ? { sourceEntryRevision: 7 } : { expectedRevision: 7 })
    }))
  })

  it.each(['text', 'text-fallback'] as const)('re-analyzes %s comments when a blank page changes text page numbers', async (inputMode) => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-auto' })
    get.mockResolvedValue({ ...detail, entries: [{ ...detail.entries[0]!, content: canvasContent,
      comments: [{ ...detail.entries[0]!.comments[0]!, inputMode }] }] })
    canvas.flush.mockResolvedValue({ ...canvasContent, pages: [
      { ...canvasContent.pages[0]!, id: 'blank', objects: [] }, ...canvasContent.pages
    ] })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
    await screen.findByTestId('canvas-editor')
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(analyze).toHaveBeenCalledOnce())
    expect(canvas.capture).toHaveBeenCalledOnce()
  })

  it('commits and releases the composer before preparing automatic analysis', async () => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-auto' })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    fireEvent.click(screen.getByRole('button', { name: '画布' }))
    const editor = screen.getByTestId('canvas-editor')
    let finishCapture!: (value: typeof canvasImages) => void
    canvas.capture.mockImplementation(() => new Promise(resolve => { finishCapture = resolve }))
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    await waitFor(() => {
      expect(canvas.capture).toHaveBeenCalledOnce()
      expect(screen.queryByTestId('canvas-editor')).not.toBe(editor)
      expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ message: '记录已保存' }))
    })
    expect(analyze).not.toHaveBeenCalled()
    await act(async () => finishCapture(canvasImages))
    await waitFor(() => expect(analyze).toHaveBeenCalledWith(createdEntryId, expect.objectContaining({ canvasImages, expectedRevision: 1 })))
    expect(canvas.flush.mock.invocationCallOrder[0]).toBeLessThan(canvas.capture.mock.invocationCallOrder[0]!)
    expect(createEntry.mock.invocationCallOrder[0]).toBeLessThan(canvas.capture.mock.invocationCallOrder[0]!)
    expect(screen.queryByTestId('canvas-editor')).not.toBe(editor)
  })

  it('retains drafts on flush failure but saves successfully when capture fails', async () => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-auto' })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    fireEvent.click(screen.getByRole('button', { name: '画布' }))
    const editor = screen.getByTestId('canvas-editor')
    canvas.flush.mockRejectedValueOnce(new Error('flush failed'))
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'flush failed' })))
    expect(createEntry).not.toHaveBeenCalled()
    expect(screen.getByTestId('canvas-editor')).toBe(editor)
    canvas.capture.mockRejectedValueOnce(new Error('capture failed'))
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ message: '记录已保存，但自动分析失败：capture failed。可稍后重新分析。' })))
    expect(createEntry).toHaveBeenCalledWith({ noteId, content: canvasContent })
    expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'success', message: '记录已保存' }))
    expect(screen.queryByTestId('canvas-editor')).not.toBe(editor)
    expect(analyze).not.toHaveBeenCalled()
  })

  it('uses explicit canvas draft analysis in immediate mode and displays text fallback', async () => {
    analyzeDraft.mockResolvedValue({ id: 'canvas-analysis', analyzedAt: detail.updatedAt, comments: [{ id: 'fallback', kind: 'summary', content: 'Text result', inputMode: 'text-fallback' }] })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    showAi()
    fireEvent.click(screen.getByRole('button', { name: '画布' }))
    vi.useFakeTimers()
    fireEvent.click(screen.getByTestId('canvas-editor'))
    fireEvent.click(screen.getByTestId('canvas-editor'))
    await act(() => vi.advanceTimersByTimeAsync(10000))
    expect(analyzeDraft).not.toHaveBeenCalled()
    vi.useRealTimers()
    fireEvent.click(screen.getByRole('button', { name: '分析画布草稿' }))
    await screen.findByText('仅文字分析（未使用画布图像）')
    expect(analyzeDraft).toHaveBeenCalledWith(canvasContent, expect.objectContaining({ canvasImages }))
    expect(createEntry).not.toHaveBeenCalled()
  })

  it('captures saved canvases and keeps layout-only edits out of automatic analysis', async () => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-auto' })
    const canvasDetail = { ...detail, entries: [{ ...detail.entries[0]!, content: canvasContent }] }
    get.mockResolvedValue(canvasDetail)
    analyze.mockResolvedValue(canvasDetail)
    updateEntry.mockResolvedValue(canvasDetail)
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    expect(screen.getByTestId('canvas-content')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '重新分析' }))
    await waitFor(() => expect(analyze).toHaveBeenCalledWith(entryId, expect.objectContaining({ canvasImages, expectedRevision: 1 })))
    await waitFor(() => expect(screen.getByRole('button', { name: '展开编辑画布' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
    await screen.findByTestId('canvas-editor')
    const moved = structuredClone(canvasContent)
    moved.pages[0]!.objects[0]!.left = 90
    moved.flow = { ops: [{ insert: { canvasPageBreak: 'page-1' } }, { insert: '\n' }] }
    canvas.flush.mockResolvedValue(moved)
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(updateEntry).toHaveBeenCalledWith({ entryId, content: moved, expectedRevision: 1 }))
    await screen.findByTestId('canvas-content')
    expect(screen.queryByTestId('canvas-editor')).not.toBeInTheDocument()
    expect(analyze).toHaveBeenCalledOnce()
    expect(canvas.capture).not.toHaveBeenCalled()
  })

  it('captures canvas sources for todo analysis', async () => {
    get.mockResolvedValue({ ...detail, entries: [{ ...detail.entries[0]!, content: canvasContent }] })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openTodo()
    await screen.findByTestId('canvas-content')
    fireEvent.click(screen.getByRole('button', { name: 'AI 分析' }))
    await waitFor(() => expect(analyzeTodo).toHaveBeenCalledWith(todo.id, expect.objectContaining({ canvasImages, sourceEntryRevision: 1 })))
  })

  it('protects an edited canvas on cancellation and retains it after update failure', async () => {
    get.mockResolvedValue({ ...detail, entries: [{ ...detail.entries[0]!, content: canvasContent }] })
    updateEntry.mockRejectedValueOnce(new Error('canvas revision conflict'))
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
    const editor = await screen.findByTestId('canvas-editor')
    const edited = structuredClone(canvasContent)
    edited.pages[0]!.objects[0]!.text = 'Unsaved changes'
    canvas.flush.mockResolvedValue(edited)
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    await screen.findByRole('alertdialog')
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }))
    expect(screen.getByTestId('canvas-editor')).toBe(editor)
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'canvas revision conflict' })))
    expect(screen.getByTestId('canvas-editor')).toBe(editor)
    expect(updateEntry).toHaveBeenCalledWith({ entryId, content: edited, expectedRevision: 1 })
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    await screen.findByRole('alertdialog')
    fireEvent.click(screen.getByRole('button', { name: '放弃草稿并切换' }))
    expect(screen.getByTestId('canvas-content')).toBeVisible()
  })

  it('saves empty paper layouts without automatically asking the model', async () => {
    getSettings.mockResolvedValue({ ...settings, magicNoteCommentMode: 'after-save-auto' })
    canvas.flush.mockResolvedValue({ ...canvasContent, pages: [{ ...canvasContent.pages[0]!, background: { type: 'template', template: 'grid' }, objects: [] }] })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    fireEvent.click(screen.getByRole('button', { name: '画布' }))
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    await waitFor(() => expect(createEntry).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.getByRole('button', { name: '保存记录' })).toBeEnabled())
    expect(analyze).not.toHaveBeenCalled()
    expect(canvas.capture).not.toHaveBeenCalled()
  })
})

describe('MagicNotesWorkspace external refresh', () => {
  it.each(['external', 'local'] as const)('keeps the fallback selection stable after %s deletion and a later append', async (source) => {
    const remaining = { ...detail.entries[0]!, id: createdEntryId, plainText: 'Remaining record' }
    get.mockResolvedValue({ ...detail, entries: [remaining, ...detail.entries] })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    openIndex()
    expect(document.querySelector('.magic-note-record[aria-current="true"]')).toHaveTextContent(detail.entries[0]!.plainText)
    const afterDelete = { ...detail, entries: [remaining] }
    get.mockResolvedValue(afterDelete)
    if (source === 'local') {
      removeEntry.mockResolvedValue(afterDelete)
      fireEvent.click(within(document.getElementById(`magic-note-entry-${entryId}`)!).getByRole('button', { name: '删除记录' }))
      fireEvent.click(within(document.querySelector<HTMLElement>('.magic-note-entry__delete')!).getByRole('button', { name: '删除记录' }))
    } else act(() => changeListener?.())
    await waitFor(() => expect(screen.getByRole('article')).toHaveAttribute('id', `magic-note-entry-${createdEntryId}`))
    get.mockResolvedValue({ ...afterDelete, entries: [remaining, { ...detail.entries[0]!, id: 'appended', plainText: 'Appended record' }] })
    act(() => changeListener?.())
    await screen.findByRole('button', { name: /Appended record/ })
    expect(screen.getAllByRole('article')).toHaveLength(2)
    expect(document.querySelector('.magic-note-record[aria-current="true"]')).toHaveTextContent('Remaining record')
    fireEvent.click(within(document.getElementById(`magic-note-entry-${createdEntryId}`)!).getByRole('button', { name: '编辑' }))
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    fireEvent.click(screen.getByRole('button', { name: /Remaining record/ }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
  it('flushes pending canvas text before deciding whether an external revision can replace the editor', async () => {
    get.mockResolvedValue({ ...detail, entries: [{ ...detail.entries[0]!, content: canvasContent }] })
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '展开编辑画布' }))
    const editor = await screen.findByTestId('canvas-editor')
    canvas.flush.mockResolvedValue({ ...canvasContent, flow: { ops: [{ insert: 'Pending canvas text\n' }] } })
    get.mockResolvedValue({ ...detail, title: 'External', entries: [{ ...detail.entries[0]!, content: canvasContent, revision: 2 }] })
    act(() => changeListener?.())
    await screen.findByDisplayValue('External')
    expect(screen.getByTestId('canvas-editor')).toBe(editor)
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(updateEntry).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: 1 })))
  })
  it('refreshes a clean selected editor and removes it on external deletion', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    const editor = screen.getByTestId('magic-note-editor')
    get.mockResolvedValue({ ...detail, entries: [{ ...detail.entries[0]!, revision: 2 }] })
    act(() => changeListener?.())
    await waitFor(() => expect(screen.getByTestId('magic-note-editor')).not.toBe(editor))
    get.mockResolvedValue({ ...detail, entries: [] })
    act(() => changeListener?.())
    await waitFor(() => expect(document.querySelector('.magic-note-entry__editor')).not.toBeInTheDocument())
    newEntry()
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
  })
  it('coalesces writes in detail, keeps the selected note, and returns to overview after clean external deletion', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    const renamed = { ...detail, title: 'Agent-renamed note', pinned: true, revision: 2 }
    list.mockResolvedValue({ notes: [second, renamed], tags: [] })
    get.mockResolvedValue(renamed)
    act(() => { changeListener?.(); changeListener?.(); changeListener?.() })
    await screen.findByDisplayValue(renamed.title)
    expect(get).toHaveBeenLastCalledWith(noteId)
    expect(list).toHaveBeenCalledTimes(2)
    list.mockResolvedValue({ notes: [second], tags: [] })
    act(() => changeListener?.())
    await waitFor(() => expect(screen.queryByLabelText('笔记标题')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: '切换到待办' })).toBeVisible()
    expect(screen.getByText(second.title)).toBeVisible()
    expect(get).not.toHaveBeenCalledWith(secondNoteId)
  })

  it('keeps overview data and filters after a post-deletion refresh fails, then retries', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await screen.findByText(detail.title)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '发布' } })
    fireEvent.click(screen.getByRole('button', { name: `更多笔记操作 ${detail.title}` }))
    fireEvent.click(screen.getByRole('menuitem', { name: '删除笔记' }))
    list.mockRejectedValueOnce(new Error('refresh failed'))
    fireEvent.click(screen.getByRole('button', { name: '删除笔记' }))
    await screen.findByText(/刷新失败，已保留当前内容：refresh failed/)
    expect(screen.getByRole('searchbox')).toHaveValue('发布')
    expect(screen.getByRole('button', { name: /发布笔记.*条记录/ })).toBeVisible()
    expect(onNotify).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'error', message: 'refresh failed' }))
    list.mockResolvedValue({ notes: [second], tags: [] })
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await screen.findByText('没有符合条件的笔记')
    expect(screen.queryByText(/refresh failed/)).not.toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toHaveValue('发布')
  })

  it('does not override a newer selection when a retried detail refresh resolves late', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    list.mockRejectedValueOnce(new Error('refresh failed'))
    act(() => changeListener?.())
    await screen.findByText(/refresh failed/)
    let finish!: (value: MagicNoteDetail) => void
    get.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    back()
    await openNote(second.title)
    await act(async () => finish(detail))
    expect(screen.getByLabelText('笔记标题')).toHaveValue(second.title)
    expect(screen.queryByText(/refresh failed/)).not.toBeInTheDocument()
  })

  it('retains a dirty title alone when its note is externally deleted', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.change(screen.getByLabelText('笔记标题'), { target: { value: 'Unsaved title' } })
    list.mockResolvedValue({ notes: [], tags: [] })
    listTodos.mockResolvedValue({ todos: [] })
    act(() => changeListener?.())
    await screen.findByText(/这篇笔记已在其他入口删除/)
    expect(screen.getByLabelText('笔记标题')).toHaveValue('Unsaved title')
    back()
    expect(screen.getByRole('alertdialog')).toBeVisible()
  })

  it('coalesces overview refreshes without opening a note', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await screen.findByText(detail.title)
    list.mockResolvedValue({ notes: [{ ...detail, title: 'Agent note' }], tags: [] })
    act(() => { changeListener?.(); changeListener?.(); changeListener?.() })
    await screen.findByText('Agent note')
    expect(list).toHaveBeenCalledTimes(2)
    expect(get).not.toHaveBeenCalled()
  })

  it('preserves title and composer drafts when external entries arrive', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    const title = screen.getByLabelText('笔记标题')
    fireEvent.change(title, { target: { value: 'Unsaved title' } })
    const editor = screen.getByTestId('magic-note-editor')
    fireEvent.click(editor)
    get.mockResolvedValue({ ...detail, title: 'External title', revision: 2, entries: [...detail.entries, { ...detail.entries[0]!, id: createdEntryId, comments: [] }] })
    act(() => changeListener?.())
    await waitFor(() => expect(document.querySelectorAll('.magic-note-record')).toHaveLength(2))
    expect(screen.getAllByRole('article')).toHaveLength(2)
    expect(title).toHaveValue('Unsaved title')
    expect(screen.getByTestId('magic-note-editor')).toBe(editor)
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    await waitFor(() => expect(createEntry).toHaveBeenCalledWith({ noteId, content }))
  })

  it.each(['updated', 'deleted'] as const)('retains an entry draft externally %s and its original revision', async (change) => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    const editor = document.querySelector<HTMLElement>('.magic-note-entry__editor [data-testid="magic-note-editor"]')!
    fireEvent.click(editor)
    get.mockResolvedValue({ ...detail, title: 'External change', revision: 2, entries: change === 'deleted' ? [] : detail.entries.map((entry) => ({ ...entry, revision: 2 })) })
    act(() => changeListener?.())
    await screen.findByDisplayValue('External change')
    expect(document.querySelector('.magic-note-entry__editor [data-testid="magic-note-editor"]')).toBe(editor)
    if (change === 'deleted') expect(screen.getByText(/正在编辑的记录已在其他入口删除/)).toBeVisible()
    updateEntry.mockRejectedValueOnce(new Error('revision conflict'))
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(updateEntry).toHaveBeenCalledWith({ entryId, content, expectedRevision: 1 }))
    expect(document.querySelector('.magic-note-entry__editor [data-testid="magic-note-editor"]')).toBe(editor)
  })

  it('retains a deleted note with drafts until the user returns to the overview', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    const editor = screen.getByTestId('magic-note-editor')
    fireEvent.click(editor)
    list.mockResolvedValue({ notes: [second], tags: [] })
    act(() => changeListener?.())
    await screen.findByText(/这篇笔记已在其他入口删除/)
    expect(screen.getByTestId('magic-note-editor')).toBe(editor)
    back()
    fireEvent.click(screen.getByRole('button', { name: '放弃草稿并切换' }))
    expect(screen.getByText(second.title)).toBeVisible()
    await waitFor(() => expect(screen.getByRole('button', { name: '新建笔记' })).toHaveFocus())
  })

  it('preserves the selected todo and reloads its source after external writes', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await screen.findByText(detail.title)
    fireEvent.click(screen.getByRole('button', { name: '切换到待办' }))
    expect(screen.queryByRole('button', { name: '新建待办' })).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: '待办列表方式' })).not.toBeInTheDocument()
    expect(screen.getByText(second.title)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /准备演示.*演示笔记/ }))
    await waitFor(() => expect(get).toHaveBeenLastCalledWith(secondNoteId))
    const callsBeforeRefresh = get.mock.calls.length
    listTodos.mockResolvedValue({ todos: [todo, { ...otherTodo, title: 'External todo' }] })
    act(() => changeListener?.())
    await screen.findByRole('heading', { name: 'External todo' })
    await waitFor(() => expect(get).toHaveBeenCalledTimes(callsBeforeRefresh + 1))
    expect(get).toHaveBeenLastCalledWith(secondNoteId)
  })

  it.each(['return', 'select'] as const)('does not let a delayed refresh undo a newer %s action', async (action) => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    let finish!: (snapshot: MagicNotesSnapshot) => void
    list.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    act(() => changeListener?.())
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
    back()
    if (action === 'select') await openNote(second.title)
    await act(async () => finish({ notes: [detail, second], tags: [] }))
    if (action === 'select') expect(screen.getByLabelText('笔记标题')).toHaveValue(second.title)
    else {
      expect(screen.getByRole('button', { name: '切换到待办' })).toBeVisible()
      expect(screen.queryByLabelText('笔记标题')).not.toBeInTheDocument()
    }
  })

  it('keeps drafts after refresh failure and while typing during retry', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    const editor = screen.getByTestId('magic-note-editor')
    fireEvent.click(editor)
    list.mockRejectedValueOnce(new Error('refresh failed'))
    act(() => changeListener?.())
    await screen.findByText(/refresh failed/)
    let finish!: (value: MagicNoteDetail) => void
    get.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    fireEvent.change(screen.getByLabelText('笔记标题'), { target: { value: 'Typed during refresh' } })
    await act(async () => finish({ ...detail, title: 'External title' }))
    expect(screen.getByLabelText('笔记标题')).toHaveValue('Typed during refresh')
    expect(screen.getByTestId('magic-note-editor')).toBe(editor)
  })

  it('defers refresh until an active save completes and prevents leaving mid-save', async () => {
    render(<MagicNotesWorkspace onNotify={onNotify} />)
    await openNote()
    newEntry()
    let finish!: (value: Awaited<ReturnType<DesktopApi['magicNotes']['createEntry']>>) => void
    createEntry.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    fireEvent.click(screen.getByTestId('magic-note-editor'))
    fireEvent.click(screen.getByRole('button', { name: '保存记录' }))
    expect(screen.getByRole('button', { name: '返回总览' })).toBeDisabled()
    vi.useFakeTimers()
    act(() => changeListener?.())
    await act(() => vi.advanceTimersByTimeAsync(300))
    expect(list).toHaveBeenCalledOnce()
    await act(async () => finish({ ...detail, createdEntryId: entryId }))
    await act(() => vi.advanceTimersByTimeAsync(100))
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('unsubscribes and cancels queued refreshes on unmount', async () => {
    const { unmount } = render(<MagicNotesWorkspace onNotify={onNotify} />)
    await screen.findByText(detail.title)
    vi.useFakeTimers()
    act(() => changeListener?.())
    unmount()
    await act(() => vi.advanceTimersByTimeAsync(200))
    expect(unsubscribeChanges).toHaveBeenCalledOnce()
    expect(list).toHaveBeenCalledOnce()
  })
})
