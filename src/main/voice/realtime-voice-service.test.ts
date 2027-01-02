import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentEvent } from '../../shared/contracts'
import type { RealtimeVoiceEvent, RealtimeVoiceSettings } from '../../shared/realtime-voice-contracts'
import { RealtimeVoiceService, type RealtimeVoiceHost } from './realtime-voice-service'
import type { VoiceGatewayEvent, VoiceGatewayHandlers } from './voice-gateway-client'

const gatewayMocks = vi.hoisted(() => ({ connect: vi.fn() }))
vi.mock('./voice-gateway-client', () => ({ connectVoiceGateway: gatewayMocks.connect }))

const sessionId = '00000000-0000-4000-8000-000000000001'
const conversationId = '00000000-0000-4000-8000-000000000002'
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

describe('RealtimeVoiceService', () => {
  let handlers: VoiceGatewayHandlers
  let events: RealtimeVoiceEvent[]
  let queue: string[]
  const gateway = { model: 'MiniCPM-o', voices: ['默认女声', '男声'], transcribeEarly: vi.fn(), setTurnEndSilence: vi.fn(), sendAudio: vi.fn(), speak: vi.fn(), cancel: vi.fn(), close: vi.fn() }
  let host: { [Key in keyof RealtimeVoiceHost]: ReturnType<typeof vi.fn<RealtimeVoiceHost[Key]>> }
  let service: RealtimeVoiceService
  let settings: RealtimeVoiceSettings

  beforeEach(async () => {
    vi.clearAllMocks()
    events = []
    queue = []
    gatewayMocks.connect.mockImplementation(async (_url: string, received: VoiceGatewayHandlers) => {
      handlers = received
      return gateway
    })
    host = {
      send: vi.fn((event) => void events.push(event)),
      isExecuting: vi.fn(() => false),
      createConversation: vi.fn(async () => conversationId),
      canUseVoiceTools: vi.fn(async () => false),
      executeVoiceTool: vi.fn(async () => ({})),
      enqueue: vi.fn(async () => {
        queue.push(`item-${host.enqueue.mock.calls.length}`)
        return queue.at(-1)!
      }),
      removeQueueItem: vi.fn(async (id) => {
        const index = queue.indexOf(id)
        if (index >= 0) queue.splice(index, 1)
        return index >= 0
      }),
      testRuntime: vi.fn(async () => ({ ok: true, detail: 'ok' }))
    }
    settings = { provider: 'minicpm-o-4.5', providers: { 'minicpm-o-4.5': { gatewayUrl: 'ws://voice.test', voice: '' }, 'minicpm-o-5.5': { realtimeUrl: '', voice: '', useNativeAgent: true } }, speakReplies: true, bargeIn: true, earlyTranscription: true, turnEndSilenceMs: 1000 }
    service = new RealtimeVoiceService({ get: async () => settings } as never)
    service.bind(host)
    await service.start({ sessionId, conversationId })
  })

  const hear = async (turn: number, text: string): Promise<void> => {
    handlers.onEvent({ type: 'speech-start', turn })
    handlers.onEvent({ type: 'speech-end', turn })
    handlers.onEvent({ type: 'transcript', turn, text, audioMs: 1, computeMs: 1 })
    await settle()
  }
  /** What agentRun does once it took the queue item over. */
  const run = (itemId: string, messageId: string, abort = vi.fn()) => {
    queue = queue.filter((id) => id !== itemId)
    const voiceRun = service.claimRun(itemId, messageId, abort)!
    return { abort, voiceRun, say: (delta: string) => voiceRun.onEvent({ type: 'text', delta } as AgentEvent) }
  }
  const spoken = (): string[] => gateway.speak.mock.calls.map(([, text]) => text as string)
  const phase = (): string | undefined =>
    events.flatMap((event) => event.type === 'phase' ? [event.phase] : []).at(-1)
  const play = (id: number): void => {
    handlers.onEvent({ type: 'audio', id, data: new Uint8Array(2) } satisfies VoiceGatewayEvent)
    handlers.onEvent({ type: 'speak-done', id, cancelled: false })
    service.reportPlayed(sessionId, id)
  }

  it('starts a new paragraph of the shown answer after a tool call', async () => {
    await hear(1, '修好了吗')
    const { voiceRun, say } = run('item-1', 'answer-1')
    say('我看一下。')
    voiceRun.onEvent({ type: 'tool' } as AgentEvent)
    say('修好了。')
    expect(events.map((event) => event.type === 'answer' ? event.delta : '').join('')).toBe('我看一下。\n\n修好了。')
    expect(spoken()).toEqual(['我看一下。', '修好了。'])
  })

  it('sends speech to the Agent and reads the answer aloud', async () => {
    expect(phase()).toBe('listening')
    await hear(1, '修好了吗')
    expect(host.enqueue).toHaveBeenCalledWith(conversationId, '修好了吗')
    expect(service.instructionFor('item-1')).toContain('live voice conversation')
    expect(service.instructionFor('typed')).toBeUndefined()
    expect(phase()).toBe('thinking')

    const { voiceRun, say } = run('item-1', 'answer-1')
    say('修好了。')
    expect(spoken()).toEqual(['修好了。'])
    expect(events.filter(({ type }) => type === 'turn' || type === 'answer')).toEqual([
      { type: 'turn', sessionId, prompt: '修好了吗' },
      { type: 'answer', sessionId, delta: '修好了。' }
    ])
    voiceRun.onEnded({ cancelled: false })
    handlers.onEvent({ type: 'audio', id: 1, data: new Uint8Array(2) })
    expect(phase()).toBe('speaking')
    handlers.onEvent({ type: 'speak-done', id: 1, cancelled: false })
    expect(events.at(-1)).toMatchObject({ type: 'utterance-end', utteranceId: 1 })
    service.reportPlayed(sessionId, 1)
    expect(phase()).toBe('listening')
  })

  it('stops the answer on interruption and keeps only the heard part in history', async () => {
    await hear(1, '介绍一下')
    const { abort, say } = run('item-1', 'answer-1')
    say(`${'第一句很长'.repeat(12)}。`)
    say(`${'第二句很长'.repeat(12)}。`)
    play(1)
    handlers.onEvent({ type: 'speech-start', turn: 2 })
    expect(gateway.cancel).toHaveBeenCalledOnce()
    expect(events).toContainEqual({ type: 'flush', sessionId })
    expect(abort).not.toHaveBeenCalled()
    handlers.onEvent({ type: 'speech-end', turn: 2 })
    handlers.onEvent({ type: 'transcript', turn: 2, text: '等一下', audioMs: 1, computeMs: 1 })
    await settle()
    expect(abort).toHaveBeenCalledOnce()
    expect(host.enqueue).toHaveBeenLastCalledWith(conversationId, '等一下')
    const prompt = service.promptFor('item-2', '等一下')
    expect(prompt).toContain('第一句很长')
    expect(prompt).not.toContain('第二句很长')
    expect(prompt.endsWith('\n\n等一下')).toBe(true)
    expect(service.promptFor('typed', '等一下')).toBe('等一下')

    const request = service.withHeardHistory({
      history: [{ role: 'user', content: '介绍一下' }, { role: 'assistant', content: '全文' }],
      historyMessageIds: ['question-1', 'answer-1']
    })
    expect(request.history![0]!.content).toBe('介绍一下')
    expect(request.history![1]!.content).toContain('第一句很长')
    expect(request.history![1]!.content).not.toContain('第二句很长')
  })

  it('knows which sentences of one utterance were heard', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1_000)
    await hear(1, '介绍一下')
    const { say } = run('item-1', 'answer-1')
    say('第一句话在这里。第二句话在这里。第三句话在这里。')
    expect(spoken()).toEqual(['第一句话在这里。 第二句话在这里。 第三句话在这里。'])
    // 260 empty packets are 5.2 s for 26 characters, and playback starts 300 ms late.
    handlers.onEvent({ type: 'audio', id: 1, data: new Uint8Array(520) })
    handlers.onEvent({ type: 'speak-done', id: 1, cancelled: false })
    now.mockReturnValue(1_300 + 3_500)
    await hear(2, '')
    expect(spoken().at(-1)).toBe('第三句话在这里。')
    await hear(3, '停一下')
    now.mockRestore()
    expect(service.promptFor('item-2', '停一下')).toContain('第二句话在这里。')
    expect(service.promptFor('item-2', '停一下')).not.toContain('第三句话')
  })

  it('does not claim silence when the first sentence was cut off', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1_000)
    await hear(1, '介绍一下')
    run('item-1', 'answer-1').say('第一句话在这里。')
    handlers.onEvent({ type: 'audio', id: 1, data: new Uint8Array(200) })
    now.mockReturnValue(1_300 + 1_000)
    await hear(2, '停一下')
    now.mockRestore()
    const prompt = service.promptFor('item-2', '停一下')
    expect(prompt).toContain('at most part of its first sentence')
    expect(prompt).not.toContain('第一句话')
  })

  it('stops the answer from the screen and keeps listening', async () => {
    await hear(1, '介绍一下')
    const { abort, say, voiceRun } = run('item-1', 'answer-1')
    say('第一句。')
    service.interrupt(sessionId)
    expect(gateway.cancel).toHaveBeenCalledOnce()
    expect(events).toContainEqual({ type: 'flush', sessionId })
    expect(abort).toHaveBeenCalledOnce()
    voiceRun.onEnded({ cancelled: true })
    expect(phase()).toBe('listening')

    await hear(2, '换个话题')
    service.interrupt(sessionId)
    await settle()
    expect(queue).toEqual([])
    expect(phase()).toBe('listening')
  })

  it('resumes the unheard sentence when a noise contained no words', async () => {
    await hear(1, '你好')
    const { abort, say } = run('item-1', 'answer-1')
    say('你好呀。')
    await hear(2, '')
    expect(spoken()).toEqual(['你好呀。', '你好呀。'])
    expect(abort).not.toHaveBeenCalled()
    expect(host.enqueue).toHaveBeenCalledOnce()
  })

  it('joins speech that follows before the Agent took the first part', async () => {
    await hear(1, '先看日志')
    await hear(2, '再看配置')
    expect(host.enqueue).toHaveBeenLastCalledWith(conversationId, '先看日志\n再看配置')
    expect(queue).toEqual(['item-2'])
  })

  it('stops a run that was just taking the item when more speech arrived', async () => {
    await hear(1, '先看日志')
    queue = []
    await hear(2, '再看配置')
    expect(host.enqueue).toHaveBeenLastCalledWith(conversationId, '再看配置')
    expect(run('item-1', 'answer-1').abort).toHaveBeenCalledOnce()
  })

  it('never answers a pending question from speech', async () => {
    await hear(1, '删除旧文件')
    const { voiceRun } = run('item-1', 'answer-1')
    voiceRun.onEvent({ type: 'question', questionId: 'q' } as AgentEvent)
    expect(phase()).toBe('waiting-answer')
    await hear(2, '确认')
    expect(host.enqueue).toHaveBeenCalledOnce()
    expect(events.filter((event) => event.type === 'notice')).toHaveLength(2)
    service.onQuestionAnswered('q')
    expect(phase()).toBe('thinking')
  })

  it('drops an item that returned to the queue without a run', async () => {
    await hear(1, '你好')
    await service.onQueueItemReleased('item-1')
    expect(queue).toEqual([])
    expect(phase()).toBe('listening')
    expect(events).toContainEqual({
      type: 'notice', sessionId, notice: { kind: 'error', message: '这句话没有发送成功，请再说一次' }
    })
  })

  it('keeps the runtime of the first turn', async () => {
    await hear(1, '第一句')
    const first = { provider: 'opencode' } as const
    expect(service.pinRuntimeSelection('item-1', first)).toBe(first)
    run('item-1', 'answer-1').voiceRun.onEnded({ cancelled: false })
    await hear(2, '第二句')
    expect(service.pinRuntimeSelection('item-2', { provider: 'continue' })).toBe(first)
  })

  it('stops the run only when the user ends the conversation', async () => {
    await hear(1, '第一句')
    const kept = run('item-1', 'answer-1')
    service.end(undefined, 'hidden', false)
    expect(kept.abort).not.toHaveBeenCalled()
    expect(events.at(-1)).toMatchObject({ type: 'ended', reason: 'hidden' })

    await service.start({ sessionId, conversationId })
    await hear(1, '第二句')
    const stopped = run('item-2', 'answer-2')
    service.end(sessionId, 'user', true)
    expect(stopped.abort).toHaveBeenCalledOnce()
  })

  it('reports a lost gateway and allows only one conversation', async () => {
    await expect(service.start({ sessionId, conversationId })).rejects.toThrow('已有进行中的实时对话')
    handlers.onLost('与语音服务的连接已断开')
    expect(events.at(-1)).toEqual({ type: 'ended', sessionId, reason: 'failed', message: '与语音服务的连接已断开' })
    host.isExecuting.mockReturnValue(true)
    await expect(service.start({ sessionId, conversationId })).rejects.toThrow('当前对话正在执行')
  })

  const restart = async ({ voice = '', ...changes }: Partial<RealtimeVoiceSettings> & { voice?: string }): Promise<void> => {
    service.end(sessionId, 'user', true)
    settings = { ...settings, ...changes, providers: { 'minicpm-o-4.5': { gatewayUrl: 'ws://voice.test', voice }, 'minicpm-o-5.5': { realtimeUrl: '', voice: '', useNativeAgent: true } } }
    await service.start({ sessionId, conversationId })
  }

  it('shows answers as text only when reading aloud is off', async () => {
    await restart({ speakReplies: false, voice: '已删除的音色' })
    await hear(1, '介绍一下')
    expect(service.instructionFor('item-1')).not.toContain('read aloud')
    const { abort, say } = run('item-1', 'answer-1')
    say('第一句。第二句。')
    expect(spoken()).toEqual([])
    expect(phase()).toBe('thinking')
    await hear(2, '换个话题')
    expect(abort).toHaveBeenCalledOnce()
    expect(service.promptFor('item-2', '换个话题')).toBe('换个话题')
    const request = { history: [{ role: 'assistant', content: '第一句。' }], historyMessageIds: ['answer-1'] }
    expect(service.withHeardHistory(request)).toBe(request)

    const second = run('item-2', 'answer-2')
    second.say('好的。')
    second.voiceRun.onEnded({ cancelled: false })
    expect(phase()).toBe('listening')
    expect(events.some((event) => event.type === 'notice')).toBe(false)
  })

  it('reads with the chosen voice and refuses one the gateway does not have', async () => {
    await restart({ voice: '男声' })
    await hear(1, '你好')
    run('item-1', 'answer-1').say('你好呀。')
    expect(gateway.speak).toHaveBeenLastCalledWith(1, '你好呀。', '男声')
    await expect(restart({ voice: '旧音色' })).rejects.toThrow('没有音色“旧音色”')
    // The two earlier sessions, and the connection of the refused one.
    expect(gateway.close).toHaveBeenCalledTimes(3)
    await restart({ voice: '' })
  })

  it('tests the connection only when the address runs the selected model', async () => {
    service.end(sessionId, 'user', true)
    expect(await service.test()).toEqual([
      { id: 'connect', ok: false, detail: '此地址运行的是 MiniCPM-o，不是所选的 MiniCPM-o 4.5' }
    ])
    expect(gateway.speak).not.toHaveBeenCalled()
  })

  it('refuses the unverified MiniCPM-o 5.5 full-duplex mode', async () => {
    service.end(sessionId, 'user', true)
    settings = { ...settings, provider: 'minicpm-o-5.5', providers: {
      'minicpm-o-4.5': { gatewayUrl: 'ws://voice.test', voice: '' },
      'minicpm-o-5.5': { realtimeUrl: 'ws://realtime.test', voice: '', useNativeAgent: false }
    } }
    await expect(service.start({ sessionId, conversationId })).rejects.toThrow('外部 Agent 语音输入输出尚未通过')
    expect(gatewayMocks.connect).toHaveBeenCalledOnce()
  })

  it('asks the gateway to transcribe early unless that is off', async () => {
    expect(gateway.transcribeEarly).toHaveBeenCalledOnce()
    await restart({ earlyTranscription: false })
    expect(gateway.transcribeEarly).toHaveBeenCalledOnce()
  })

  it('tells the gateway how long a pause ends a turn', async () => {
    expect(gateway.setTurnEndSilence).toHaveBeenLastCalledWith(1000)
    await restart({ turnEndSilenceMs: 2500 })
    expect(gateway.setTurnEndSilence).toHaveBeenLastCalledWith(2500)
  })

  it('ignores the microphone while reading aloud when barge-in is off', async () => {
    await restart({ bargeIn: false })
    const loud = new Uint8Array([1, 2])
    const silent = new Uint8Array(2)
    await hear(1, '你好')
    run('item-1', 'answer-1').say('你好呀。')
    service.sendAudio(sessionId, loud)
    expect(gateway.sendAudio).toHaveBeenLastCalledWith(loud)
    handlers.onEvent({ type: 'audio', id: 1, data: new Uint8Array(2) })
    service.sendAudio(sessionId, loud)
    expect(gateway.sendAudio).toHaveBeenLastCalledWith(silent)
    handlers.onEvent({ type: 'speak-done', id: 1, cancelled: false })
    service.reportPlayed(sessionId, 1)
    service.sendAudio(sessionId, loud)
    expect(gateway.sendAudio).toHaveBeenLastCalledWith(loud)
  })

  describe('task notices', () => {
    const notice = (name: string) => ({ summary: `“${name}”已完成`, detail: `Conversation ${name} finished.` })

    it('waits until the answer was heard, then tells all of them together', async () => {
      await hear(1, '介绍一下')
      const { voiceRun, say } = run('item-1', 'answer-1')
      say('第一句。')
      service.announce(conversationId, notice('报价'))
      service.announce(conversationId, notice('周报'))
      service.announce('other', notice('其他'))
      voiceRun.onEnded({ cancelled: false })
      await settle()
      expect(host.enqueue).toHaveBeenCalledOnce()
      play(1)
      await settle()
      expect(host.enqueue).toHaveBeenCalledTimes(2)
      expect(host.enqueue).toHaveBeenLastCalledWith(conversationId, '任务通知：“报价”已完成\n任务通知：“周报”已完成')
      const prompt = service.promptFor('item-2', '任务通知')
      expect(prompt).toContain('not from the user')
      expect(prompt).toContain('Conversation 报价 finished.\n\nConversation 周报 finished.')
      expect(service.instructionFor('item-2')).toContain('read aloud')
      expect(service.instructionFor('item-2')).not.toContain('transcript')

      const told = run('item-2', 'answer-2')
      told.say('都完成了。')
      told.voiceRun.onEnded({ cancelled: false })
      play(2)
      await settle()
      expect(host.enqueue).toHaveBeenCalledTimes(2)
      expect(phase()).toBe('listening')
    })

    it('waits while the user speaks', async () => {
      handlers.onEvent({ type: 'speech-start', turn: 1 })
      service.announce(conversationId, notice('报价'))
      await settle()
      expect(host.enqueue).not.toHaveBeenCalled()
      handlers.onEvent({ type: 'speech-end', turn: 1 })
      handlers.onEvent({ type: 'transcript', turn: 1, text: '', audioMs: 1, computeMs: 1 })
      await settle()
      expect(host.enqueue).toHaveBeenCalledOnce()
    })

    it('tells them later when the user speaks before the Agent took them', async () => {
      service.announce(conversationId, notice('报价'))
      await settle()
      await hear(1, '先说别的')
      expect(host.enqueue).toHaveBeenLastCalledWith(conversationId, '先说别的')
      expect(queue).toEqual(['item-2'])
      run('item-2', 'answer-2').voiceRun.onEnded({ cancelled: false })
      await settle()
      expect(host.enqueue).toHaveBeenLastCalledWith(conversationId, '任务通知：“报价”已完成')
    })

    it('says so when they could not be told, and drops them after the conversation', async () => {
      service.announce(conversationId, notice('报价'))
      await settle()
      await service.onQueueItemReleased('item-1', '模型不可用')
      expect(events).toContainEqual({
        type: 'notice', sessionId,
        notice: { kind: 'error', message: '任务结果没有播报成功，请在对应的对话中查看：模型不可用' }
      })
      service.end(sessionId, 'user', true)
      service.announce(conversationId, notice('周报'))
      await settle()
      expect(host.enqueue).toHaveBeenCalledOnce()
    })
  })

  it('explains an answer that has nothing to read aloud', async () => {
    await hear(1, '写个函数')
    const { voiceRun, say } = run('item-1', 'answer-1')
    say('```ts\nfoo()\n```\n')
    voiceRun.onEnded({ cancelled: false })
    expect(events).toContainEqual({ type: 'notice', sessionId, notice: { kind: 'nothing-to-speak' } })
  })
})
