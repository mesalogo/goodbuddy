import type {
  BuiltinMcpServerId,
  RuntimeTarget
} from './capability-contracts'

import {
  knowledgeScopedDataTools,
  magicNoteScopedDataTools
} from './scoped-data-tools'
import { goodbuddyConfigTools } from './goodbuddy-config-tools'
import { appTools } from './app-tools'
import { builtinModelTools } from './builtin-model-tools'
import { obsidianScopedDataTools } from './obsidian-tools'
import { storyGraphTools } from './story-graph-tools'
import { computerUseToolCatalog } from './computer-use-tools'
import type { ToolLocation } from './tool-location'

export type BuiltinMcpServerSummary = {
  /** Its name and description are in the `integrations` locale under `mcp.servers`. */
  id: BuiltinMcpServerId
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
    tools: storyGraphTools.map(({ name, summary, access }) => ({ name, description: summary, access })),
    supportedAssignments: ['model', 'opencode', 'continue', 'deepseek-harness', 'pi'],
    access: 'read',
    authorization: 'conversation-scoped',
    location: 'anywhere'
  },
  {
    id: 'obsidian',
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
    // The voice assistant always has these tools; the switch and assignments cover other conversations.
    id: 'goodbuddy-app',
    tools: appTools.map(({ name, summary, access }) => ({ name, description: summary, access })),
    supportedAssignments: ['model', 'opencode', 'continue', 'pi'],
    access: 'mixed',
    authorization: 'conversation-scoped',
    location: 'anywhere'
  },
  {
    id: 'builtin-browser',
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
