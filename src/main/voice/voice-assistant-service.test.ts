import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssistantProject, ConversationSnapshot } from '../../shared/assistant-contracts'
import type { AgentEvent } from '../../shared/contracts'
import { CONVERSATION_NOT_FOUND_CODE } from '../../shared/error-codes'
import { VoiceAssistantService, type ConversationStatus, type VoiceAssistantHost } from './voice-assistant-service'

const id = (value: number): string => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`
const salesProject = id(1)
const quote = id(11)
const report = id(12)
const channelChat = id(13)

describe('VoiceAssistantService', () => {
  let directory: string
  let projects: AssistantProject[]
  let conversations: Map<string, ConversationSnapshot>
  let status: Map<string, ConversationStatus>
  let host: { [Key in keyof VoiceAssistantHost]: ReturnType<typeof vi.fn<VoiceAssistantHost[Key]>> }
  let service: VoiceAssistantService

  const project = (projectId: string, name: string, extra: object = {}): AssistantProject =>
    ({ id: projectId, name, status: 'active', ...extra }) as unknown as AssistantProject
  const conversation = (conversationId: string, title: string, extra: object = {}): ConversationSnapshot =>
    ({ id: conversationId, title, projectId: salesProject, updatedAt: Number(conversationId.slice(-2)), messages: [], ...extra }) as unknown as ConversationSnapshot

  const storage = {
    listProjects: vi.fn(async (archived?: boolean) => projects.filter((item) => archived || item.status === 'active')),
    createProject: vi.fn(async (input: { name: string }) => {
      const created = project(id(90 + projects.length), input.name)
      projects.push(created)
      return created
    }),
    setProjectArchived: vi.fn(async (projectId: string, archived: boolean) => {
      projects = projects.map((item) => item.id === projectId ? { ...item, status: archived ? 'archived' : 'active' } : item)
    }),
    getConversation: vi.fn(async (conversationId: string) => {
      const found = conversations.get(conversationId)
      if (!found) throw Object.assign(new Error('对话不存在'), { code: CONVERSATION_NOT_FOUND_CODE })
      return found
    }),
    saveLocalConversations: vi.fn(async (saved: { header: { id: string; title: string } }[]) => {
      for (const { header } of saved) conversations.set(header.id, conversation(header.id, header.title, header))
    }),
    searchConversations: vi.fn(async (query: string) =>
      [...conversations.values()].filter(({ title }) => title.includes(query)).map((item) => item.id)),
    listConversationSummaries: vi.fn(async () => [...conversations.values()])
  }
  const createService = (): VoiceAssistantService => {
    const created = new VoiceAssistantService(join(directory, 'voice-assistant.json'), join(directory, 'workspace'), storage as never)
    created.bind(host)
    return created
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    directory = await mkdtemp(join(tmpdir(), 'goodbuddy-voice-assistant-'))
    projects = [project(salesProject, '销售'), project(id(2), '企业微信', { channel: 'wecom' })]
    conversations = new Map([
      [quote, conversation(quote, '报价')],
      [report, conversation(report, '周报')],
      [channelChat, conversation(channelChat, '通道对话', { remote: { channel: 'wecom' } })]
    ])
    status = new Map()
    host = {
      send: vi.fn(),
      statusOf: vi.fn((conversationId) => status.get(conversationId) ?? 'idle'),
      enqueue: vi.fn(async () => `item-${host.enqueue.mock.calls.length}`),
      stop: vi.fn(() => true),
      conversationsChanged: vi.fn(),
      announce: vi.fn()
    }
    service = createService()
  })

  afterEach(() => rm(directory, { recursive: true, force: true }))

  it('creates its conversation once and finds it again after a restart', async () => {
    expect(await service.getProject()).toBeUndefined()
    const [first, second] = await Promise.all([service.prepare(), service.prepare()])
    expect(second).toEqual(first)
    expect(storage.createProject).toHaveBeenCalledOnce()
    expect((await stat(join(directory, 'workspace'))).isDirectory()).toBe(true)
    expect(await service.isAssistantConversation(first.conversationId)).toBe(true)
    expect(await service.isAssistantConversation(quote)).toBe(false)

    service = createService()
    await storage.setProjectArchived(first.project.id, true)
    expect((await service.prepare()).conversationId).toBe(first.conversationId)
    expect((await service.getProject())?.status).toBe('active')

    conversations.delete(first.conversationId)
    const recreated = await service.prepare()
    expect(recreated.conversationId).not.toBe(first.conversationId)
    expect(recreated.project.id).toBe(first.project.id)
    expect(JSON.parse(await readFile(join(directory, 'voice-assistant.json'), 'utf8')))
      .toEqual({ projectId: first.project.id, conversationId: recreated.conversationId })
  })

  it('starts over when its state file is unreadable', async () => {
    await writeFile(join(directory, 'voice-assistant.json'), '{broken')
    expect(await service.getProject()).toBeUndefined()
    await expect(service.prepare()).resolves.toMatchObject({ project: { name: '语音助手' } })
  })

  it('finds and reads other conversations, newest first and shortened', async () => {
    const { conversationId: own } = await service.prepare()
    status.set(quote, 'running')
    const all = await service.callTool('goodbuddy_app_conversation_search', {}) as { conversations: { id: string }[] }
    expect(all.conversations.map((item) => item.id)).toEqual([channelChat, report, quote])
    await expect(service.callTool('goodbuddy_app_conversation_search', { limit: 1 })).resolves.toMatchObject({
      total: 3, conversations: [{ id: channelChat }]
    })
    await expect(service.callTool('goodbuddy_app_conversation_search', { query: '报价' })).resolves.toMatchObject({
      total: 1, conversations: [{ id: quote, project: '销售', status: 'running' }]
    })
    await expect(service.callTool('goodbuddy_app_conversation_search', { status: 'waiting' })).resolves.toMatchObject({ total: 0 })

    conversations.set(quote, conversation(quote, '报价', { messages: [
      { role: 'user', content: '旧消息', createdAt: 1 },
      { role: 'user', content: `开头${'问'.repeat(3_000)}`, createdAt: 2 },
      { role: 'assistant', content: `${'答'.repeat(3_000)}结论`, createdAt: 3 }
    ] }))
    const read = await service.callTool('goodbuddy_app_conversation_read', { conversation_id: quote, messages: 2 }) as {
      total_messages: number; messages: { content: string }[]
    }
    expect(read.total_messages).toBe(3)
    expect(read.messages).toHaveLength(2)
    expect(read.messages[0]!.content).toMatch(/^开头.*…$/u)
    expect(read.messages[1]!.content).toMatch(/^….*结论$/u)
    await expect(service.callTool('goodbuddy_app_conversation_read', { conversation_id: own })).rejects.toThrow('语音助手自己的对话')
  })

  it('sends work, or queues it behind the running reply', async () => {
    await expect(service.callTool('goodbuddy_app_conversation_send', { conversation_id: quote, message: '改短第三节' }))
      .resolves.toMatchObject({ title: '报价', state: 'started' })
    expect(host.enqueue).toHaveBeenCalledWith(quote, '改短第三节')
    expect(host.send).toHaveBeenLastCalledWith({ type: 'action', action: 'sent', conversationId: quote, title: '报价' })
    status.set(quote, 'running')
    await expect(service.callTool('goodbuddy_app_conversation_send', { conversation_id: quote, message: '再加一节' }))
      .resolves.toMatchObject({ state: 'queued' })
    expect(host.send).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'queued' }))
  })

  it('never writes to or stops itself, message channels or missing conversations', async () => {
    const { conversationId: own } = await service.prepare()
    for (const [target, reason] of [[own, '语音助手自己的对话'], [channelChat, '消息通道'], [id(99), '对话不存在']] as const) {
      await expect(service.callTool('goodbuddy_app_conversation_send', { conversation_id: target, message: '你好' })).rejects.toThrow(reason)
      await expect(service.callTool('goodbuddy_app_conversation_stop', { conversation_id: target })).rejects.toThrow(reason)
    }
    expect(host.enqueue).not.toHaveBeenCalled()
    expect(host.stop).not.toHaveBeenCalled()
  })

  it('stops a running conversation and says when there was nothing to stop', async () => {
    await expect(service.callTool('goodbuddy_app_conversation_stop', { conversation_id: quote })).resolves.toEqual({ stopped: true, title: '报价' })
    expect(host.stop).toHaveBeenCalledWith(quote)
    host.stop.mockReturnValue(false)
    await expect(service.callTool('goodbuddy_app_conversation_stop', { conversation_id: quote })).rejects.toThrow('没有正在执行的任务')
  })

  it('creates a conversation in a named project or the one on screen', async () => {
    projects.push(project(id(3), '销售归档'), project(id(4), '研发'))
    await service.prepare()
    await expect(service.callTool('goodbuddy_app_conversation_create', { title: '新报价', project: '销售', message: '写一份报价' }))
      .resolves.toMatchObject({ project: '销售', title: '新报价', state: 'started' })
    expect(host.send).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'created', title: '新报价' }))
    await expect(service.callTool('goodbuddy_app_conversation_create', { title: '缺陷', project: '研' })).resolves.toMatchObject({ project: '研发' })
    expect(host.enqueue).toHaveBeenCalledOnce()

    await expect(service.callTool('goodbuddy_app_conversation_create', { title: '新对话', project: '售' })).rejects.toThrow('有多个匹配的项目')
    await expect(service.callTool('goodbuddy_app_conversation_create', { title: '新对话', project: '语音助手' })).rejects.toThrow('没有找到该项目')
    await expect(service.callTool('goodbuddy_app_conversation_create', { title: '新对话', project: '企业微信' })).rejects.toThrow('没有找到该项目')
    await expect(service.callTool('goodbuddy_app_conversation_create', { title: '新对话' })).rejects.toThrow('请指定项目')
    service.setScreen({ page: 'chat', conversationId: quote })
    await expect(service.callTool('goodbuddy_app_conversation_create', { title: '新对话' })).resolves.toMatchObject({ project: '销售' })
  })

  it('reports whether the window really opened the target', async () => {
    const answer = (error?: string): void => {
      host.send.mockImplementationOnce((command) => {
        if (command.type === 'open') service.onCommandResult({ id: command.id, error })
      })
    }
    answer()
    await expect(service.callTool('goodbuddy_app_open', { conversation_id: quote })).resolves.toEqual({ opened: true })
    expect(host.send).toHaveBeenLastCalledWith(expect.objectContaining({ target: { kind: 'conversation', conversationId: quote } }))
    answer('该页面未启用')
    await expect(service.callTool('goodbuddy_app_open', { page: 'knowledge' })).rejects.toThrow('该页面未启用')
    await expect(service.callTool('goodbuddy_app_open', {})).rejects.toThrow('只指定对话或页面中的一个')
    await expect(service.callTool('goodbuddy_app_open', { conversation_id: quote, page: 'chat' })).rejects.toThrow('只指定对话或页面中的一个')
    await expect(service.callTool('goodbuddy_app_open', { conversation_id: id(99) })).rejects.toThrow('对话不存在')

    vi.useFakeTimers()
    try {
      const unanswered = expect(service.callTool('goodbuddy_app_open', { page: 'chat' })).rejects.toThrow('界面没有响应')
      await vi.advanceTimersByTimeAsync(10_000)
      await unanswered
    } finally {
      vi.useRealTimers()
    }
  })

  it('describes the screen for "this"', async () => {
    const { conversationId: own } = await service.prepare()
    expect(await service.screenNote()).toBe('')
    service.setScreen({ page: 'knowledge' })
    expect(await service.screenNote()).toContain('the knowledge page')
    service.setScreen({ page: 'chat', conversationId: quote })
    expect(await service.screenNote()).toContain(JSON.stringify({ id: quote, title: '报价' }))
    service.setScreen({ page: 'chat', conversationId: own })
    expect(await service.screenNote()).toContain('your own conversation')
    service.setScreen({ page: 'chat', conversationId: id(99) })
    expect(await service.screenNote()).toContain('the chat page')
  })

  describe('used by another conversation', () => {
    const caller = { conversationId: report, projectId: salesProject }

    it('leaves out the caller and the assistant, and refuses to act on them', async () => {
      const { conversationId: own } = await service.prepare()
      const found = await service.callTool('goodbuddy_app_conversation_search', {}, caller) as { conversations: { id: string }[] }
      expect(found.conversations.map((item) => item.id)).toEqual([channelChat, quote])
      for (const [target, reason] of [[report, '这是当前对话'], [own, '语音助手自己的对话']] as const) {
        await expect(service.callTool('goodbuddy_app_conversation_read', { conversation_id: target }, caller)).rejects.toThrow(reason)
        await expect(service.callTool('goodbuddy_app_conversation_send', { conversation_id: target, message: '你好' }, caller)).rejects.toThrow(reason)
        await expect(service.callTool('goodbuddy_app_conversation_stop', { conversation_id: target }, caller)).rejects.toThrow(reason)
      }
      expect(host.enqueue).not.toHaveBeenCalled()
      expect(host.stop).not.toHaveBeenCalled()
    })

    it('creates in its own project, not in the one on screen', async () => {
      projects.push(project(id(3), '研发'))
      service.setScreen({ page: 'chat', conversationId: quote })
      await expect(service.callTool('goodbuddy_app_conversation_create', { title: '缺陷' }, { conversationId: report, projectId: id(3) }))
        .resolves.toMatchObject({ project: '研发' })
      await expect(service.callTool('goodbuddy_app_conversation_create', { title: '缺陷' }, { conversationId: report }))
        .rejects.toThrow('请指定项目')
    })

    it('hands out work without telling the voice assistant, and marks it until it starts', async () => {
      await service.prepare()
      await service.callTool('goodbuddy_app_conversation_send', { conversation_id: quote, message: '改短' }, caller)
      expect(service.isDispatched('item-1')).toBe(true)
      service.onQueueItemFailed('item-1', '模型不可用')
      expect(service.isDispatched('item-1')).toBe(true)
      expect(service.claimRun('item-1')).toBeUndefined()
      expect(service.isDispatched('item-1')).toBe(false)
      expect(service.isDispatched(undefined)).toBe(false)
      expect(host.announce).not.toHaveBeenCalled()
      expect(host.send).not.toHaveBeenCalled()
    })
  })

  describe('results of handed-out work', () => {
    let own: string
    beforeEach(async () => {
      own = (await service.prepare()).conversationId
      await service.callTool('goodbuddy_app_conversation_send', { conversation_id: quote, message: '改短' })
    })
    const event = (value: object): AgentEvent => value as AgentEvent

    it('tells the end of the reply once, and questions at once', () => {
      expect(service.claimRun('typed')).toBeUndefined()
      expect(service.claimRun(undefined)).toBeUndefined()
      const run = service.claimRun('item-1')!
      expect(service.claimRun('item-1')).toBeUndefined()
      run.onEvent(event({ type: 'text', delta: '先看文件' }))
      run.onEvent(event({ type: 'tool' }))
      run.onEvent(event({ type: 'question', questionId: 'q' }))
      expect(host.announce).toHaveBeenLastCalledWith(own, {
        summary: '“报价”需要你回答问题，请到该对话中处理', detail: expect.stringContaining('You cannot answer it')
      })
      run.onEvent(event({ type: 'text', delta: '改好了' }))
      run.onEnded({ cancelled: false })
      expect(host.announce).toHaveBeenLastCalledWith(own, {
        summary: '“报价”已完成', detail: expect.stringContaining(JSON.stringify('改好了'))
      })
      expect(host.announce.mock.lastCall![1].detail).not.toContain('先看文件')
    })

    it('does not tell about runs the user stopped', () => {
      service.claimRun('item-1')!.onEnded({ cancelled: true, error: '用户取消了请求' })
      expect(host.announce).not.toHaveBeenCalled()
    })

    it('tells why a run failed or did not start, and still reports a retry', () => {
      service.onQueueItemFailed('item-1', '模型不可用')
      expect(host.announce).toHaveBeenLastCalledWith(own, {
        summary: '“报价”没有开始执行', detail: expect.stringContaining('模型不可用')
      })
      service.claimRun('item-1')!.onEnded({ cancelled: false, error: '连接中断' })
      expect(host.announce).toHaveBeenLastCalledWith(own, {
        summary: '“报价”执行失败', detail: expect.stringContaining('连接中断')
      })
    })

    it('forgets removed items and cleared data', async () => {
      service.onQueueItemRemoved('item-1')
      expect(service.claimRun('item-1')).toBeUndefined()
      await service.callTool('goodbuddy_app_conversation_send', { conversation_id: quote, message: '改短' })
      service.reset()
      expect(service.claimRun('item-2')).toBeUndefined()
    })
  })
})
