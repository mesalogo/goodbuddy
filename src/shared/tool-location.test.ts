import { describe, expect, it } from 'vitest'
import { builtinMcpServers } from './builtin-mcp-servers'
import { builtinModelToolGroups } from './builtin-model-tools'
import { customMcpServerLocation } from './tool-location'

describe('tool locations', () => {
  it('marks desktop-bound built-ins as local and data or cloud built-ins as anywhere', () => {
    expect(Object.fromEntries(builtinMcpServers.map((server) => [server.id, server.location]))).toEqual({
      'story-graph': 'anywhere',
      obsidian: 'local',
      'knowledge-base': 'anywhere',
      'magic-notes': 'anywhere',
      'goodbuddy-config': 'anywhere',
      'goodbuddy-app': 'anywhere',
      'builtin-browser': 'local',
      'computer-use': 'local'
    })
  })

  it('runs workspace and process tools on the project host', () => {
    expect(Object.fromEntries(builtinModelToolGroups.map((group) => [group.id, group.location]))).toEqual({
      filesystem: 'project',
      web: 'anywhere',
      programming: 'project'
    })
  })

  it('classifies custom servers by transport and loopback address', () => {
    expect(customMcpServerLocation({ transport: 'stdio' })).toBe('local')
    for (const url of [
      'http://localhost:3000/mcp',
      'http://LOCALHOST/mcp',
      'http://app.localhost/mcp',
      'http://127.0.0.1:8080/mcp',
      'http://127.12.0.3/sse',
      'http://[::1]:9000/mcp',
      'http://0.0.0.0:9000/mcp',
      'not a url'
    ]) {
      expect(customMcpServerLocation({ transport: 'http', url })).toBe('local')
    }
    for (const url of ['https://mcp.example.com/mcp', 'http://10.0.0.5/mcp', 'https://127.example.com/mcp']) {
      expect(customMcpServerLocation({ transport: 'sse', url })).toBe('anywhere')
    }
  })
})
