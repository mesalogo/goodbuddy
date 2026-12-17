import type {
  BuiltinMcpServerId,
  RuntimeTarget
} from './capability-contracts'

import {
  knowledgeScopedDataTools,
  magicNoteScopedDataTools
} from './scoped-data-tools'
import { goodbuddyConfigTools } from './goodbuddy-config-tools'
import { builtinModelTools } from './builtin-model-tools'
import { obsidianScopedDataTools } from './obsidian-tools'
import { storyGraphTools } from './story-graph-tools'
import { computerUseToolCatalog } from './computer-use-tools'
import type { ToolLocation } from './tool-location'

export type BuiltinMcpServerSummary = {
  id: BuiltinMcpServerId
  name: string
  description: string
  tools: readonly {
    name: string
    description: string
    access: 'read' | 'write'
  }[]
  supportedAssignments: readonly RuntimeTarget[]
  access: 'read' | 'mixed'
  authorization: 'conversation-scoped'
  /** Where the server runs; see ToolLocation. */
  location: Exclude<ToolLocation, 'project'>
  requiresFeature?: 'magic-notes'
  computerCapabilityId?: 'host-browser-control'
}

export const builtinMcpServers = [
  {
    id: 'story-graph',
    name: 'Story Graph',
    description: 'Read stored work decisions, their evolution and source evidence while Supervisor is enabled.',
    tools: storyGraphTools.map(({ name, summary, access }) => ({ name, description: summary, access })),
    supportedAssignments: ['model', 'opencode', 'continue', 'deepseek-harness', 'pi'],
    access: 'read',
    authorization: 'conversation-scoped',
    location: 'anywhere'
  },
  {
    id: 'obsidian',
    name: 'Obsidian',
    description: '读取、搜索和管理本机 Obsidian 仓库中的笔记、目录、标签与附件。',
    tools: obsidianScopedDataTools.map(({ name, summary, access }) => ({
      name,
      description: summary,
      access
    })),
    supportedAssignments: ['model', 'opencode', 'continue', 'pi'],
    access: 'mixed',
    authorization: 'conversation-scoped',
    location: 'local'
  },
  {
    id: 'knowledge-base',
    name: '知识库',
    description:
      '列出并搜索当前对话明确选择的知识库，返回可核验的来源与证据引用。',
    tools: knowledgeScopedDataTools.map(({ name, summary, access }) => ({
      name,
      description: summary,
      access
    })),
    supportedAssignments: ['model', 'opencode', 'continue', 'pi'],
    access: 'read',
    authorization: 'conversation-scoped',
    location: 'anywhere'
  },
  {
    id: 'magic-notes',
    name: '笔记',
    description:
      '读取全局魔法笔记，创建、修改或删除笔记与记录。',
    tools: magicNoteScopedDataTools.map(({ name, summary, access }) => ({
      name,
      description: summary,
      access
    })),
    supportedAssignments: ['model', 'opencode', 'continue', 'pi'],
    access: 'mixed',
    authorization: 'conversation-scoped',
    location: 'anywhere',
    requiresFeature: 'magic-notes'
  },
  {
    id: 'goodbuddy-config',
    name: 'GoodBuddy 配置',
    description:
      '发现常见配置示例，读取脱敏配置，并通过计划和原生确认管理应用偏好、Skills 与 MCP。',
    tools: goodbuddyConfigTools.map(({ name, summary, access }) => ({
      name,
      description: summary,
      access
    })),
    supportedAssignments: ['model', 'opencode', 'continue', 'pi'],
    access: 'mixed',
    authorization: 'conversation-scoped',
    location: 'anywhere'
  },
  {
    id: 'builtin-browser',
    name: '内置浏览器',
    description:
      '允许已分配的 Runtime 使用 GoodBuddy 临时隔离浏览器，不会控制客户端已安装的浏览器；关闭此能力不影响你在浏览器工作栏中手动操作。',
    tools: builtinModelTools
      .filter((tool) => tool.group === 'browser')
      .map(({ name, description, access }) => ({
        name,
        description,
        access
      })),
    supportedAssignments: ['model', 'opencode', 'continue', 'pi'],
    access: 'mixed',
    authorization: 'conversation-scoped',
    location: 'local',
    computerCapabilityId: 'host-browser-control'
  },
  {
    id: 'computer-use',
    name: '电脑操作',
    description:
      '通过内置的 Cua Driver 查看并操作本机真实桌面：读取应用界面与截图，点击、输入、快捷键、窗口与菜单操作，以及浏览器自动化和操作录制。默认后台执行，不抢占你的鼠标与焦点。',
    tools: computerUseToolCatalog,
    supportedAssignments: ['model', 'opencode', 'continue', 'pi'],
    access: 'mixed',
    authorization: 'conversation-scoped',
    location: 'local'
  }
] as const satisfies readonly BuiltinMcpServerSummary[]

/**
 * Built-in servers that connect a local app. The Application Center lists them
 * under Connectors instead of the MCP tab; they remain built-in MCP servers.
 */
export const connectorBuiltinMcpServerIds: readonly BuiltinMcpServerId[] = ['obsidian']
