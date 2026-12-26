import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SharingPersonas } from './SharingPersonas'
import type { PersonaCatalog, PersonaDraft, SharingPersonasApi } from '../../shared/sharing-personas'
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('publishes optional-knowledge configuration, chats and withdraws using the returned revision', async () => {
  const catalog: PersonaCatalog = { personas: [], canCreate: true, models: [{ id: 'model', alias: 'Test' }], skills: [], knowledgeBases: [], sources: [], subjects: { members: [], groups: [] } }
  const api: SharingPersonasApi = {
    getPersonas: vi.fn(async () => structuredClone(catalog)),
    savePersona: vi.fn(async (draft: PersonaDraft) => { const persona = { ...draft, id: 'persona', revision: 1, ownerId: 'device:desktop', sourceDeviceId: 'desktop', sourceDeviceName: 'Desktop', origin: 'device' as const, execution: 'server' as const, canManage: true, canEdit: true, createdAt: 'today', updatedAt: 'today' }; catalog.personas = [persona]; return persona }),
    transitionPersona: vi.fn(async input => { const persona = catalog.personas[0]!; persona.status = 'revoked'; persona.revision = input.revision + 1; return persona }),
    chatPersona: vi.fn(async () => ({ answer: 'Hosted answer', model: 'Test', aiGenerated: true as const, sources: [], skills: [{ versionId: 's', name: 'Tone', version: '1.0.0' }], citations: [{ index: 1, knowledgeBaseId: 'k', knowledgeBase: 'Wiki', document: 'guide.md', snippet: 'Quoted text' }], knowledge: [{ id: 'k', name: 'Wiki', status: 'used' as const }, { id: 'd', name: 'Laws', status: 'failed' as const, reason: '响应超时' }] })),
    cancelPersonaChat: vi.fn(async () => undefined),
    pickPersonaKnowledge: vi.fn(async () => []),
    uploadPersonaKnowledge: vi.fn(async () => { throw new Error('unused') })
  }
  vi.stubGlobal('goodbuddy', { sharing: api })
  render(<SharingPersonas serverUrl="http://192.168.0.23:8088" deviceId="desktop" notify={vi.fn()} />)
  await waitFor(() => expect(screen.getByRole('button', { name: '创建共享分身' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: '创建共享分身' }))
  fireEvent.change(screen.getByLabelText('分身名称'), { target: { value: 'Helper' } })
  fireEvent.change(screen.getByLabelText('角色与回答规则'), { target: { value: 'Be helpful' } })
  fireEvent.change(screen.getByLabelText('服务器执行模型'), { target: { value: 'model' } })
  fireEvent.change(screen.getByLabelText('发布状态'), { target: { value: 'published' } })
  fireEvent.click(screen.getByRole('button', { name: '检查并保存' }))
  expect(screen.getByText('确认要保存到服务器的内容')).toBeInTheDocument()
  expect(api.savePersona).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '确认并保存' }))
  await screen.findByRole('button', { name: '与分身对话' })
  expect(api.savePersona).toHaveBeenCalledWith(expect.objectContaining({ name: 'Helper', sourceIds: [], status: 'published' }))
  fireEvent.click(screen.getByRole('button', { name: '与分身对话' }))
  fireEvent.change(screen.getByLabelText('向分身提问'), { target: { value: 'Hello' } })
  fireEvent.click(screen.getByRole('button', { name: '发送问题' }))
  await screen.findByText('Hosted answer')
  expect(screen.getByText('本次加载 Skill：Tone · 1.0.0')).toBeInTheDocument()
  expect(screen.getByText('[S1] Wiki · guide.md')).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('知识库「Laws」检索失败：响应超时')
  fireEvent.click(screen.getByRole('button', { name: '撤回共享' }))
  fireEvent.click(screen.getByRole('button', { name: '确认撤回分身' }))
  await waitFor(() => expect(api.transitionPersona).toHaveBeenCalledWith({ id: 'persona', revision: 1, action: 'revoke' }))
  await waitFor(() => expect(screen.getByRole('button', { name: '与分身对话' })).toBeDisabled())
})

it('uploads picked local files once, sets answer-only access and previews everything stored on the server', async () => {
  const catalog: PersonaCatalog = { personas: [], canCreate: true, models: [{ id: 'model', alias: 'Test' }], skills: [{ versionId: 'skill-1', name: 'Support style', version: '1.0.0' }, { versionId: 'skill-2', name: 'Glossary', version: '2.0.0' }], knowledgeBases: [{ id: 'wiki', name: 'Product wiki', provider: 'dify' }],
    sources: [{ id: 'mine', name: 'My handbook', kind: 'knowledge', owned: true }, { id: 'shared', name: 'Team FAQ', kind: 'knowledge', owned: false }], subjects: { members: [{ id: 'alice', name: 'Alice' }], groups: [] } }
  let uploads = 0, saves = 0
  const api: SharingPersonasApi = {
    getPersonas: vi.fn(async () => structuredClone(catalog)),
    savePersona: vi.fn(async (draft: PersonaDraft) => { if (++saves === 1) throw new Error('Sharing HTTP 503'); return { ...draft, id: 'p', revision: 1, ownerId: 'm', origin: 'device' as const, execution: 'server' as const, status: draft.status, createdAt: 'now', updatedAt: 'now' } }),
    transitionPersona: vi.fn(),
    chatPersona: vi.fn(),
    cancelPersonaChat: vi.fn(async () => undefined),
    pickPersonaKnowledge: vi.fn(async () => [{ token: '00000000-0000-4000-8000-000000000001', name: 'price.xlsx', size: 4096 }, { token: '00000000-0000-4000-8000-000000000002', name: 'huge.pdf', size: 20 * 1024 * 1024 }]),
    uploadPersonaKnowledge: vi.fn(async () => { uploads++; return { id: 'uploaded', name: 'price', kind: 'knowledge', owned: true } })
  }
  vi.stubGlobal('goodbuddy', { sharing: api })
  const notify = vi.fn()
  render(<SharingPersonas serverUrl="http://192.168.0.23:8088" deviceId="desktop" notify={notify} />)
  await waitFor(() => expect(screen.getByRole('button', { name: '创建共享分身' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: '创建共享分身' }))
  fireEvent.change(screen.getByLabelText('分身名称'), { target: { value: 'Helper' } })
  fireEvent.change(screen.getByLabelText('角色与回答规则'), { target: { value: 'Answer prices.' } })
  fireEvent.change(screen.getByLabelText('服务器执行模型'), { target: { value: 'model' } })
  // Selection order, not list order, decides priority.
  const skills = screen.getByLabelText(/说明型 Skill/) as HTMLSelectElement
  skills.options[1]!.selected = true; fireEvent.change(skills)
  skills.options[0]!.selected = true; fireEvent.change(skills)
  const bases = screen.getByLabelText(/外部知识库/) as HTMLSelectElement
  bases.options[0]!.selected = true; fireEvent.change(bases)
  const sources = screen.getByLabelText('可选站点知识') as HTMLSelectElement
  for (const option of Array.from(sources.options)) option.selected = true
  fireEvent.change(sources)
  // Only the publisher's own material offers a persona access choice.
  fireEvent.change(screen.getByLabelText('分身使用者对「My handbook」'), { target: { value: 'answer' } })
  expect(screen.queryByLabelText('分身使用者对「Team FAQ」')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '添加本地文件' }))
  await screen.findByText(/price\.xlsx/)
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error', message: expect.stringContaining('huge.pdf') }))
  expect(screen.getByLabelText('分身使用者对「price.xlsx」')).toHaveValue('answer')
  const members = screen.getByLabelText('允许使用的成员') as HTMLSelectElement
  members.options[0]!.selected = true; fireEvent.change(members)
  fireEvent.click(screen.getByRole('button', { name: '检查并保存' }))
  expect(api.uploadPersonaKnowledge).not.toHaveBeenCalled()
  expect(screen.getByText('Answer prices.')).toBeInTheDocument()
  expect(screen.getAllByRole('listitem').map(item => item.textContent).slice(0, 3)).toEqual(['Glossary · 2.0.0', 'Support style · 1.0.0', 'Product wiki'])
  expect(screen.getByText('My handbook · 仅用于分身回答')).toBeInTheDocument()
  expect(screen.getByText('Team FAQ · 需自有资料权限')).toBeInTheDocument()
  expect(screen.getByText('price.xlsx · 仅用于分身回答')).toBeInTheDocument()
  expect(screen.getByText('Alice')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '确认并保存' }))
  await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error', message: expect.stringContaining('503') })))
  // The retry saves again without uploading the file a second time.
  fireEvent.click(screen.getByRole('button', { name: '确认并保存' }))
  await waitFor(() => expect(api.savePersona).toHaveBeenCalledTimes(2))
  expect(uploads).toBe(1)
  expect(api.savePersona).toHaveBeenLastCalledWith(expect.objectContaining({ skillVersionIds: ['skill-2', 'skill-1'], knowledgeBaseIds: ['wiki'], sourceIds: ['mine', 'shared', 'uploaded'], sourceAccess: { mine: 'answer', uploaded: 'answer' }, memberIds: ['alice'] }))
})
