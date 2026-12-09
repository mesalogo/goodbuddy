import { describe, expect, it } from 'vitest'
import type { AssistantProject } from './assistant-contracts'
import {
  builtInDefaultProjectSeedDescription,
  builtInDefaultProjectSeedName,
  activityHistorySnapshotSchema,
  executionStatsInputSchema,
  conversationBranchInputSchema,
  conversationMessageSchema,
  conversationSubagentActivitySchema,
  conversationSnapshotSchema,
  expertCreateSchema,
  isUntouchedBuiltInDefaultProject,
  localConversationSaveBatchSchema,
  persistedProjectExecutionSpaceSchema,
  projectCreateSchema,
  projectExecutionSpaceSchema,
  projectUpdateSchema
} from './assistant-contracts'
import {
  agentQuestionResponseSchema,
  subagentEventSchema
} from './contracts'
import { magicNoteTagListSchema } from './magic-notes-contracts'
import {
  defaultRuntimeCustomizationSettings,
  runtimeCustomizationSettingsSchema
} from './runtime-customization-contracts'

describe('user-owned collections have no count caps', () => {
  it('accepts more than the former routing keyword, tag, and preset counts', () => {
    const keywords = Array.from({ length: 40 }, (_, index) => `keyword-${index}`)
    expect(
      expertCreateSchema.parse({
        name: 'Router',
        description: '',
        systemInstructions: 'Route',
        routingKeywords: keywords
      }).routingKeywords
    ).toHaveLength(40)

    const tags = Array.from({ length: 15 }, (_, index) => `tag-${index}`)
    expect(magicNoteTagListSchema.parse(tags)).toEqual(tags)
    expect(magicNoteTagListSchema.safeParse(['x'.repeat(25)]).success).toBe(false)

    const id = (index: number): string =>
      `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
    const presets = Array.from({ length: 13 }, (_, index) => ({
      id: id(index + 1),
      name: `Preset ${index}`,
      rules: Array.from({ length: index === 0 ? 33 : 0 }, (_, rule) => ({
        id: id(1_000 + rule),
        name: `Rule ${rule}`,
        content: 'Do it',
        enabled: true
      })),
      prompts: Array.from({ length: index === 0 ? 33 : 0 }, (_, prompt) => ({
        id: id(2_000 + prompt),
        name: `Prompt ${prompt}`,
        prompt: 'Say it'
      }))
    }))
    expect(
      runtimeCustomizationSettingsSchema.safeParse({
        ...defaultRuntimeCustomizationSettings,
        continue: { presets }
      }).success
    ).toBe(true)
  })
})

const untouchedProject: AssistantProject = {
  id: '00000000-0000-4000-8000-000000000101',
  name: builtInDefaultProjectSeedName,
  description: builtInDefaultProjectSeedDescription,
  rootPath: 'C:\\Workspace',
  executionSpace: {
    kind: 'local',
    rootPath: 'C:\\Workspace'
  },
  kind: 'user',
  builtInDefault: true,
  status: 'active',
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z'
}

it('requires exactly one execution statistics scope and rejects renderer timing inputs', () => {
  const id = untouchedProject.id
  expect(executionStatsInputSchema.parse({ conversationId: id })).toEqual({ conversationId: id })
  expect(executionStatsInputSchema.parse({ projectId: id })).toEqual({ projectId: id })
  for (const input of [{}, { conversationId: id, projectId: id }, { projectId: 'bad' }, { projectId: id, asOf: 100 }]) {
    expect(executionStatsInputSchema.safeParse(input).success).toBe(false)
  }
})

describe('agent question contracts', () => {
  it('returns recovered questions only in live snapshots, not saved headers', () => {
    const id = '00000000-0000-4000-8000-000000000901'
    const snapshot = {
      id, title: 'Recovered', updatedAt: 1, messages: [],
      activeRequest: {
        requestId: id, messageId: id,
        questions: [{
          requestId: id, type: 'question', questionId: 'native',
          questions: [{ header: 'Input', question: 'Which?', options: [], multiple: false, custom: true }]
        }]
      }
    }
    expect(conversationSnapshotSchema.parse(snapshot)).toEqual(snapshot)
    const { messages, ...header } = snapshot
    expect(localConversationSaveBatchSchema.safeParse([{ header, messages }]).success).toBe(false)
  })

  it('does not impose GoodBuddy-specific question answer limits', () => {
    const answers = Array.from({ length: 5 }, (_, questionIndex) =>
      Array.from(
        { length: 21 },
        (_, optionIndex) =>
          `${questionIndex}:${optionIndex}:${'回答内容'.repeat(600)}`
      )
    )

    expect(
      agentQuestionResponseSchema.parse({
        questionId: `question-${'id'.repeat(100)}`,
        answers
      }).answers
    ).toEqual(answers)
  })
})

describe('activity history contracts', () => {
  it('accepts more than 500 records and details longer than 4,000 characters', () => {
    const records = Array.from({ length: 501 }, (_, index) => ({
      id: `activity-${index}`,
      conversationId: 'conversation-1',
      requestId: 'request-1',
      scope: { kind: 'global' as const },
      kind: 'tool' as const,
      title: `Activity ${index}`,
      detail: index === 500 ? 'x'.repeat(4_001) : '',
      status: 'completed' as const,
      createdAt: index
    }))

    expect(
      activityHistorySnapshotSchema.parse({
        records,
        legacyHistoryMayBeIncomplete: true
      }).records
    ).toHaveLength(501)
  })
})

describe('isUntouchedBuiltInDefaultProject', () => {
  it('requires the persistent marker and exact seed text', () => {
    expect(isUntouchedBuiltInDefaultProject(untouchedProject)).toBe(true)

    const changedProjects: AssistantProject[] = [
      { ...untouchedProject, name: '默认项目 ' },
      { ...untouchedProject, description: 'GoodBuddy 默认工作区 ' },
      { ...untouchedProject, builtInDefault: false },
      { ...untouchedProject, builtInDefault: undefined }
    ]

    expect(
      changedProjects.every(
        (project) => !isUntouchedBuiltInDefaultProject(project)
      )
    ).toBe(true)
  })

  it('does not infer identity for an independently created identical project', () => {
    const independentProject = { ...untouchedProject }
    delete independentProject.builtInDefault
    expect(
      isUntouchedBuiltInDefaultProject(independentProject)
    ).toBe(false)
  })

  it('keeps identity across unrelated project setting changes', () => {
    expect(
      isUntouchedBuiltInDefaultProject({
        ...untouchedProject,
        rootPath: 'D:\\Moved',
        runtimeSelection: { provider: 'continue' },
        status: 'archived',
        updatedAt: '2026-08-01T00:00:01.000Z'
      })
    ).toBe(true)
  })

  it('does not accept the read-only marker in project inputs', () => {
    const input = {
      name: builtInDefaultProjectSeedName,
      description: builtInDefaultProjectSeedDescription,
      rootPath: 'C:\\Workspace',
      builtInDefault: true
    }
    expect(projectCreateSchema.safeParse(input).success).toBe(false)
    expect(projectUpdateSchema.safeParse(input).success).toBe(false)
  })
})

describe('project execution space contracts', () => {
  it.each(['', '   ', '\t\n'])('rejects blank creation paths but preserves updates: %j', (rootPath) => {
    const input = { name: 'Project', description: '', rootPath }
    const result = projectCreateSchema.safeParse(input)
    expect(result.success).toBe(false)
    if (!result.success) expect(result.error.issues[0]?.path).toEqual(['rootPath'])
    expect(projectUpdateSchema.parse(input).rootPath).toBe('')
  })

  it.each(['C:\\Workspace', '/home/user/project'])('accepts and trims a creation directory: %s', (rootPath) => {
    expect(projectCreateSchema.parse({
      name: 'Project', description: '', rootPath: ` ${rootPath} `
    }).rootPath).toBe(rootPath)
  })

  it('parses strict local and SSH output without normalizing paths', () => {
    expect(
      projectExecutionSpaceSchema.parse({
        kind: 'local',
        rootPath: ''
      })
    ).toEqual({ kind: 'local', rootPath: '' })
    expect(
      projectExecutionSpaceSchema.parse({
        kind: 'local',
        rootPath: '  '
      })
    ).toEqual({ kind: 'local', rootPath: '  ' })
    expect(
      projectExecutionSpaceSchema.parse({
        kind: 'ssh',
        hostId: '00000000-0000-4000-8000-000000000301',
        remoteRootPath: '/srv/goodbuddy'
      })
    ).toEqual({
      kind: 'ssh',
      hostId: '00000000-0000-4000-8000-000000000301',
      remoteRootPath: '/srv/goodbuddy'
    })

    expect(
      projectExecutionSpaceSchema.safeParse({
        kind: 'local',
        rootPath: 'C:\\Workspace',
        hostId: '00000000-0000-4000-8000-000000000301'
      }).success
    ).toBe(false)
    expect(
      projectExecutionSpaceSchema.safeParse({
        kind: 'ssh',
        hostId: 'not-a-host-id',
        remoteRootPath: '/srv/goodbuddy'
      }).success
    ).toBe(false)
    expect(
      projectExecutionSpaceSchema.safeParse({
        kind: 'ssh',
        hostId: '00000000-0000-4000-8000-000000000301',
        remoteRootPath: ' '
      }).success
    ).toBe(false)
  })

  it('persists only the SSH Host and remote path', () => {
    expect(
      persistedProjectExecutionSpaceSchema.parse({
        kind: 'ssh',
        hostId: '00000000-0000-4000-8000-000000000301',
        remoteRootPath: '/srv/goodbuddy'
      })
    ).toEqual({
      kind: 'ssh',
      hostId: '00000000-0000-4000-8000-000000000301',
      remoteRootPath: '/srv/goodbuddy'
    })
    expect(
      persistedProjectExecutionSpaceSchema.safeParse({
        kind: 'ssh',
        hostId: '00000000-0000-4000-8000-000000000301',
        remoteRootPath: '/srv/goodbuddy',
        validation: { hostRevision: 2 }
      }).success
    ).toBe(false)
  })

  it('keeps renderer project create and update inputs local-only', () => {
    const input = {
      name: '远程草稿',
      description: '',
      rootPath: '/srv/goodbuddy',
      executionSpace: {
        kind: 'ssh',
        hostId: '00000000-0000-4000-8000-000000000301',
        remoteRootPath: '/srv/goodbuddy'
      }
    }
    expect(projectCreateSchema.safeParse(input).success).toBe(false)
    expect(projectUpdateSchema.safeParse(input).success).toBe(false)
  })
})

describe('conversation activity contracts', () => {
  it('accepts complete long activity runs without a fixed item limit', () => {
    const tools = Array.from({ length: 501 }, (_, index) => ({
      callId: `call-${index + 1}`,
      name: 'read',
      state: 'completed' as const,
      summary: `Tool ${index + 1}`
    }))
    const subagents = Array.from({ length: 501 }, (_, index) => ({
      childTaskId: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      routingMode: 'native' as const,
      actor: {
        kind: 'direct-model' as const,
        label: '编程 Subagent' as const
      },
      state: 'completed' as const
    }))

    expect(
      conversationMessageSchema.parse({
        id: '00000000-0000-4000-8000-000000000999',
        role: 'assistant',
        content: '',
        blocks: tools.map((tool, index) => ({
          id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
          type: 'tool',
          tool
        })),
        createdAt: 1,
        state: 'complete',
        tools,
        subagents
      })
    ).toMatchObject({
      tools: expect.arrayContaining([
        expect.objectContaining({ callId: 'call-501' })
      ]),
      subagents: expect.arrayContaining([
        expect.objectContaining({
          childTaskId: '00000000-0000-4000-8000-000000000501'
        })
      ])
    })
  })

  it('accepts message block arrays beyond the former display bound', () => {
    const baseMessage = {
      id: '00000000-0000-4000-8000-000000000999',
      role: 'assistant' as const,
      content: '',
      createdAt: 1,
      state: 'complete' as const
    }
    expect(
      conversationMessageSchema.safeParse({
        ...baseMessage,
        blocks: Array.from({ length: 2_001 }, (_, index) => ({
          id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
          type: 'text' as const,
          content: 'x'
        }))
      }).success
    ).toBe(true)
  })
})

describe('conversation branch contracts', () => {
  it('accepts bounded branch provenance and rejects renderer extras', () => {
    const sourceConversationId =
      '00000000-0000-4000-8000-000000000201'
    expect(
      conversationBranchInputSchema.parse({
        sourceConversationId,
        title: '方案讨论 · 分支'
      })
    ).toEqual({
      sourceConversationId,
      title: '方案讨论 · 分支'
    })
    expect(
      conversationBranchInputSchema.safeParse({
        sourceConversationId,
        title: '方案讨论 · 分支',
        copyTasks: true
      }).success
    ).toBe(false)
    expect(
      conversationSnapshotSchema.safeParse({
        id: '00000000-0000-4000-8000-000000000202',
        branch: {
          sourceConversationId,
          sourceTitle: '方案讨论'
        },
        title: '方案讨论 · 分支',
        updatedAt: 1,
        messages: []
      }).success
    ).toBe(true)
  })
})

describe('conversation knowledge scope contracts', () => {
  it('persists a per-conversation knowledge library selection without a count cap', () => {
    const knowledgeLibraryIds = [
      '00000000-0000-4000-8000-000000000301',
      '00000000-0000-4000-8000-000000000302'
    ]
    expect(
      conversationSnapshotSchema.parse({
        id: '00000000-0000-4000-8000-000000000303',
        knowledgeLibraryIds,
        knowledgeRetrievalMode: 'always',
        title: '知识问答',
        updatedAt: 1,
        messages: []
      }).knowledgeLibraryIds
    ).toEqual(knowledgeLibraryIds)
    expect(
      conversationSnapshotSchema.safeParse({
        id: '00000000-0000-4000-8000-000000000303',
        knowledgeLibraryIds: Array.from(
          { length: 21 },
          (_, index) =>
            `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
        ),
        title: '知识问答',
        updatedAt: 1,
        messages: []
      }).success
    ).toBe(true)
  })
})

describe('conversation persistence contracts', () => {
  it('preserves complete tool details without persistence length limits', () => {
    const input = 'input'.repeat(10_000)
    const output = 'output'.repeat(20_000)
    const error = 'error'.repeat(10_000)
    const batch = [
      {
        header: {
          id: '00000000-0000-4000-8000-000000000301',
          title: '远程工具会话',
          updatedAt: 1
        },
        messages: [
          {
            id: '00000000-0000-4000-8000-000000000302',
            role: 'assistant',
            content: '',
            createdAt: 1,
            state: 'complete',
            tools: [
              {
                callId: 'remote-tool-call',
                name: '远程工具',
                state: 'completed',
                summary: '完整远程工具结果',
                input,
                output,
                error
              }
            ]
          }
        ]
      }
    ]

    expect(localConversationSaveBatchSchema.parse(batch)).toEqual(batch)
  })

  it('accepts persisted native OpenCode subagent activity', () => {
    const batch = [
      {
        header: {
          id: '00000000-0000-4000-8000-000000000311',
          title: 'OpenCode 子 Agent',
          updatedAt: 1
        },
        messages: [
          {
            id: '00000000-0000-4000-8000-000000000312',
            role: 'assistant',
            content: '',
            createdAt: 1,
            state: 'complete',
            blocks: [
              {
                id: '00000000-0000-4000-8000-000000000315',
                type: 'subagent',
                childTaskId:
                  '00000000-0000-4000-8000-000000000313'
              }
            ],
            subagents: [
              {
                childTaskId:
                  '00000000-0000-4000-8000-000000000313',
                expertId:
                  '00000000-0000-4000-8000-000000000314',
                expertName: 'explorer',
                routingMode: 'native',
                runtimeCallId: 'call-task-1',
                state: 'completed',
                reason: 'Review application architecture',
                output: 'Architecture review complete.'
              }
            ]
          }
        ]
      }
    ]

    expect(localConversationSaveBatchSchema.parse(batch)).toEqual(batch)
  })

  it('accepts a persona reply snapshot and rejects empty or oversized persona fields', () => {
    const message = {
      id: '00000000-0000-4000-8000-000000000330', role: 'assistant', content: '分身回答', createdAt: 1,
      state: 'complete', expert: { kind: 'persona', id: 'persona-1', name: '法务助手' }
    }
    expect(conversationMessageSchema.parse(message)).toEqual(message)
    for (const expert of [
      { kind: 'persona', id: '', name: '法务助手' },
      { kind: 'persona', id: 'p'.repeat(129), name: '法务助手' },
      { kind: 'persona', id: 'persona-1', name: 'n'.repeat(121) },
      { kind: 'persona', id: 'persona-1', name: '法务助手', selection: {} }
    ]) {
      expect(conversationMessageSchema.safeParse({ ...message, expert }).success).toBe(false)
    }
  })

  it('keeps legacy expert activities', () => {
    const legacy = {
      childTaskId: '00000000-0000-4000-8000-000000000321',
      expertId: '00000000-0000-4000-8000-000000000322',
      expertName: '代码专家',
      routingMode: 'manual',
      state: 'completed'
    }
    expect(conversationSubagentActivitySchema.parse(legacy))
      .toEqual(legacy)
  })

  it('stores a direct-model child run in the existing child task slot', () => {
    const directModel = {
      childTaskId: '00000000-0000-4000-8000-000000000325',
      actor: {
        kind: 'direct-model',
        label: '编程 Subagent'
      },
      routingMode: 'native',
      state: 'completed',
      reason: '修复并验证聚焦变更',
      output: '验证通过'
    }

    expect(
      conversationSubagentActivitySchema.parse(directModel)
    ).toEqual(directModel)
    expect(
      conversationSubagentActivitySchema.safeParse({
        ...directModel,
        childRunId: directModel.childTaskId
      }).success
    ).toBe(false)
    expect(
      subagentEventSchema.parse({
        requestId: '00000000-0000-4000-8000-000000000326',
        type: 'subagent',
        ...directModel
      })
    ).toEqual({
      requestId: '00000000-0000-4000-8000-000000000326',
      type: 'subagent',
      ...directModel
    })
  })
})
