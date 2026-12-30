import { describe, expect, it } from 'vitest'
import { trackClaudePendingToolUse, type ClaudePendingToolUse } from './claude-pending-tool-uses'

const PANE = 'tab-1:11111111-1111-4111-8111-111111111111'

function bash(command: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { tool_name: 'Bash', tool_input: { command }, ...extra }
}

function run(events: [string, Record<string, unknown>][]): {
  inherited: (string | undefined)[]
  map: Map<string, ClaudePendingToolUse[]>
} {
  const map = new Map<string, ClaudePendingToolUse[]>()
  const inherited = events.map(([name, payload]) =>
    trackClaudePendingToolUse(map, PANE, name, payload)
  )
  return { inherited, map }
}

describe('trackClaudePendingToolUse', () => {
  it('inherits the id of the exact-input call', () => {
    const { inherited } = run([
      ['PreToolUse', bash('ls', { tool_use_id: 'a' })],
      ['PreToolUse', bash('pwd', { tool_use_id: 'b' })],
      ['PermissionRequest', bash('pwd')]
    ])
    expect(inherited.at(-1)).toBe('b')
  })

  it('inherits the only unfinished call of the tool when a hook rewrote its input', () => {
    const { inherited } = run([
      ['PreToolUse', bash('git status', { tool_use_id: 'a' })],
      ['PreToolUse', { tool_name: 'Read', tool_input: { file_path: '/x' }, tool_use_id: 'r' }],
      ['PermissionRequest', bash('rtk git status')]
    ])
    expect(inherited.at(-1)).toBe('a')
  })

  it('refuses when two unfinished calls of the tool could own a rewritten prompt', () => {
    const { inherited } = run([
      ['PreToolUse', bash('sleep 600', { tool_use_id: 'a' })],
      ['PreToolUse', bash('git status', { tool_use_id: 'b' })],
      ['PermissionRequest', bash('rtk git status')]
    ])
    expect(inherited.at(-1)).toBeUndefined()
  })

  it('refuses when the same input is pending twice', () => {
    const { inherited } = run([
      ['PreToolUse', bash('ls', { tool_use_id: 'a' })],
      ['PreToolUse', bash('ls', { tool_use_id: 'b' })],
      ['PermissionRequest', bash('ls')]
    ])
    expect(inherited.at(-1)).toBeUndefined()
  })

  it('matches agent id and type, so a lead prompt never takes a subagent call', () => {
    const { inherited } = run([
      [
        'PreToolUse',
        bash('git status', { tool_use_id: 'child', agent_id: 'agent-1', agent_type: 'general' })
      ],
      ['PermissionRequest', bash('rtk git status')],
      ['PermissionRequest', bash('rtk git status', { agent_id: 'agent-1', agent_type: 'general' })]
    ])
    expect(inherited.slice(1)).toEqual([undefined, 'child'])
  })

  it('drops finished calls and resets on turn boundaries', () => {
    const { inherited, map } = run([
      ['PreToolUse', bash('a', { tool_use_id: 'a' })],
      ['PostToolUse', bash('a', { tool_use_id: 'a' })],
      ['PermissionRequest', bash('rtk a')],
      ['PreToolUse', bash('b', { tool_use_id: 'b' })],
      ['PreToolUse', bash('c', { tool_use_id: 'c', agent_id: 'agent-1' })],
      ['SubagentStop', { agent_id: 'agent-1' }],
      ['Stop', {}]
    ])
    expect(inherited[2]).toBeUndefined()
    expect(map.has(PANE)).toBe(false)
  })

  it('keeps an explicit tool_use_id on the PermissionRequest to the caller', () => {
    const { inherited } = run([
      ['PreToolUse', bash('a', { tool_use_id: 'a' })],
      ['PermissionRequest', bash('a', { tool_use_id: 'given' })]
    ])
    expect(inherited.at(-1)).toBeUndefined()
  })
})
