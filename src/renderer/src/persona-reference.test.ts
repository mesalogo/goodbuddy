import { describe, expect, it, vi } from 'vitest'
import type { PersonaCatalog, SharedPersona } from '../../shared/sharing-personas'
import {
  formatExternalReferences,
  formatPersonaFooter,
  personaMessage,
  personaPrompt,
  personaRetryDraft,
  referencedMessagePresentation,
  referenceToken,
  type ExternalDocumentReference
} from './external-references'
import { createPersonaReferenceStore, filterPersonaReferences } from './persona-reference-store'

const persona: ExternalDocumentReference = { provider: 'persona', id: 'persona-1', title: '法务助手' }
const document: ExternalDocumentReference = { provider: 'wecom', id: 'd1', title: '周报' }

describe('persona message footer', () => {
  it('round-trips exactly and keeps @name inline in the body', () => {
    const result = personaPrompt(`${referenceToken(persona)} 合同第 3 条怎么改？`, [persona], false)
    expect(result).toEqual({
      prompt: '@法务助手 合同第 3 条怎么改？\n\n由数字分身直接回答（用户用 @ 选择；不经过 Runtime）：\n1. 分身「法务助手」 personaId: persona-1',
      question: '合同第 3 条怎么改？'
    })
    const prompt = (result as { prompt: string }).prompt
    expect(personaMessage(prompt)).toEqual({
      body: '@法务助手 合同第 3 条怎么改？', persona: { id: 'persona-1', name: '法务助手' }, question: '合同第 3 条怎么改？'
    })
    expect(referencedMessagePresentation(prompt)).toEqual({
      body: '@法务助手 合同第 3 条怎么改？', references: [], persona: { id: 'persona-1', name: '法务助手' }
    })
  })

  it('cleans footer characters from the name and still parses the result', () => {
    const footer = formatPersonaFooter({ id: 'p2', name: '「助手」\n二号' })
    expect(footer).toContain('分身「助手 二号」 personaId: p2')
    expect(personaMessage(`问题\n\n${footer}`)?.persona).toEqual({ id: 'p2', name: '助手 二号' })
  })

  it.each([
    '普通消息提到由数字分身直接回答',
    `问题\n\n${formatPersonaFooter({ id: 'p', name: '分身' })}\n用户补充`,
    `问题\n\n${formatPersonaFooter({ id: 'p', name: '分身' }).replace('1. 分身', '2. 分身')}`
  ])('treats ordinary text, appended prose and altered footers as ordinary text', content => {
    expect(personaMessage(content)).toBeUndefined()
    expect(referencedMessagePresentation(content)).toEqual({ body: content, references: [] })
  })

  it('leaves document footers to the document parser', () => {
    const content = `总结\n\n${formatExternalReferences([document])}`
    expect(personaMessage(content)).toBeUndefined()
    expect(referencedMessagePresentation(content).references).toHaveLength(1)
  })
})

describe('persona send rules', () => {
  it('ignores drafts without a persona reference', () => {
    expect(personaPrompt(`看 ${referenceToken(document)}`, [document, persona], false)).toBeUndefined()
  })

  it('blocks documents, attachments, empty and oversized questions', () => {
    const token = referenceToken(persona)
    expect(personaPrompt(`${token} 问题 ${referenceToken(document)}`, [persona, document], false)).toEqual({ error: 'mixed' })
    expect(personaPrompt(`${token} 问题`, [persona], true)).toEqual({ error: 'mixed' })
    expect(personaPrompt(`${token}   `, [persona], false)).toEqual({ error: 'empty' })
    expect(personaPrompt(`${token} ${'问'.repeat(8001)}`, [persona], false)).toEqual({ error: 'tooLong' })
    expect(personaPrompt(`${token} ${'问'.repeat(8000)}`, [persona], false)).toMatchObject({ question: '问'.repeat(8000) })
  })

  it('restores the persona reference for retry', () => {
    const prompt = (personaPrompt(`请问 ${referenceToken(persona)} 怎么办`, [persona], false) as { prompt: string }).prompt
    expect(personaRetryDraft(prompt)).toEqual({ draft: `请问 ${referenceToken(persona)} 怎么办`, reference: persona })
    expect(personaRetryDraft('普通问题')).toBeUndefined()
  })
})

const sharedPersona = (patch: Partial<SharedPersona>): SharedPersona => ({
  id: 'p', revision: 1, ownerId: 'o', origin: 'device', execution: 'server', name: '分身', description: '',
  modelId: 'm', skillVersionIds: [], knowledgeBaseIds: [], sourceIds: [], status: 'published', createdAt: '', updatedAt: '', ...patch
})
const catalog = (personas: SharedPersona[]): PersonaCatalog => ({
  personas, canCreate: false, models: [], skills: [], knowledgeBases: [], sources: [], subjects: { members: [], groups: [] }
})

describe('persona reference store', () => {
  it('loads when the first menu subscribes, lists only published personas and ignores late responses', async () => {
    const resolvers: ((value: PersonaCatalog) => void)[] = []
    const load = vi.fn(() => new Promise<PersonaCatalog>(resolve => { resolvers.push(resolve) }))
    const store = createPersonaReferenceStore(load)
    expect(load).not.toHaveBeenCalled()
    const first = store.subscribe(() => undefined)
    first()
    const second = store.subscribe(() => undefined)
    expect(load).toHaveBeenCalledTimes(2)
    resolvers[1]!(catalog([
      sharedPersona({ id: 'a', name: '法务助手', description: '合同审阅' }),
      sharedPersona({ id: 'b', name: '暂停分身', status: 'paused' })
    ]))
    await Promise.resolve()
    resolvers[0]!(catalog([sharedPersona({ id: 'late', name: '过期' })]))
    await Promise.resolve()
    expect(store.getState()).toEqual({ state: 'done', items: [{ provider: 'persona', id: 'a', title: '法务助手', description: '合同审阅' }] })
    second()
  })

  it('reports failures and filters by name or description, at most eight', async () => {
    const store = createPersonaReferenceStore(vi.fn(async () => { throw new Error('请先注册此设备。') }))
    store.subscribe(() => undefined)
    await vi.waitFor(() => expect(store.getState()).toEqual({ state: 'failed', message: '请先注册此设备。' }))
    const items = Array.from({ length: 10 }, (_, index): ExternalDocumentReference =>
      ({ provider: 'persona', id: `p${index}`, title: `Agent ${index}`, ...(index === 3 ? { description: '合同审阅' } : {}) }))
    expect(filterPersonaReferences(items, '')).toHaveLength(8)
    expect(filterPersonaReferences(items, 'agent 9').map(item => item.id)).toEqual(['p9'])
    expect(filterPersonaReferences(items, '合同').map(item => item.id)).toEqual(['p3'])
  })
})
