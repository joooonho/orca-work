import { beforeEach, describe, expect, it } from 'vitest'
import {
  createHookListenerState,
  normalizeHookPayload,
  type HookListenerState
} from './agent-hook-listener'
import { countClaudeBackgroundWorkTasks } from './claude-background-tasks'
import { normalizeAgentStatusPayload } from './agent-status-types'
import { makePaneKey } from './stable-pane-id'

const PANE_KEY = makePaneKey('tab-1', '11111111-1111-4111-8111-111111111111')

// Shape Claude 2.1.325 writes into Stop/SubagentStop `background_tasks` (type names from its task registry).
const SHELL_TASK = { id: 'b1', type: 'shell', status: 'running', command: 'pnpm test' }
const MONITOR_TASK = { id: 'm1', type: 'monitor', status: 'pending' }

describe('countClaudeBackgroundWorkTasks', () => {
  it('counts running and pending non-agent tasks only', () => {
    expect(
      countClaudeBackgroundWorkTasks({
        background_tasks: [
          SHELL_TASK,
          MONITOR_TASK,
          { id: 'w1', type: 'workflow', status: 'running' },
          { id: 'a1', type: 'subagent', status: 'running' },
          { id: 't1', type: 'teammate', status: 'running' },
          { id: 'b2', type: 'shell', status: 'completed' },
          'garbage',
          null
        ]
      })
    ).toBe(3)
  })

  it('distinguishes an empty list from a missing field', () => {
    expect(countClaudeBackgroundWorkTasks({ background_tasks: [] })).toBe(0)
    expect(countClaudeBackgroundWorkTasks({})).toBeUndefined()
  })
})

describe('backgroundTaskCount through the Claude hook pipeline', () => {
  let state: HookListenerState

  beforeEach(() => {
    state = createHookListenerState()
  })

  const claudeEvent = (payload: Record<string, unknown>): ReturnType<typeof normalizeHookPayload> =>
    normalizeHookPayload(state, 'claude', { paneKey: PANE_KEY, payload }, 'production')

  it('reports the count on a done Stop and drops it on the next turn', () => {
    claudeEvent({ hook_event_name: 'UserPromptSubmit', prompt: 'run the suite in background' })
    const stop = claudeEvent({ hook_event_name: 'Stop', background_tasks: [SHELL_TASK] })
    expect(stop?.payload.state).toBe('done')
    expect(stop?.payload.backgroundTaskCount).toBe(1)

    const nextTurn = claudeEvent({ hook_event_name: 'UserPromptSubmit', prompt: 'check it' })
    expect(nextTurn?.payload.backgroundTaskCount).toBeUndefined()
    const finalStop = claudeEvent({ hook_event_name: 'Stop', background_tasks: [] })
    expect(finalStop?.payload.backgroundTaskCount).toBeUndefined()
  })

  it('keeps the count across child-driven refreshes and updates it from SubagentStop', () => {
    claudeEvent({ hook_event_name: 'UserPromptSubmit', prompt: 'go' })
    claudeEvent({ hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'general' })
    claudeEvent({
      hook_event_name: 'Stop',
      background_tasks: [SHELL_TASK, { id: 'a1', type: 'subagent', status: 'running' }]
    })
    const childDone = claudeEvent({
      hook_event_name: 'SubagentStop',
      agent_id: 'a1',
      background_tasks: [SHELL_TASK, MONITOR_TASK]
    })
    expect(childDone?.payload.state).toBe('done')
    expect(childDone?.payload.backgroundTaskCount).toBe(2)
  })

  it('treats an older Claude Stop without the field as no known background work', () => {
    claudeEvent({ hook_event_name: 'UserPromptSubmit', prompt: 'go' })
    const stop = claudeEvent({ hook_event_name: 'Stop' })
    expect(stop?.payload.backgroundTaskCount).toBeUndefined()
  })

  it('normalizes the count to done-only positive integers', () => {
    expect(
      normalizeAgentStatusPayload({ state: 'done', backgroundTaskCount: 2 })?.backgroundTaskCount
    ).toBe(2)
    expect(
      normalizeAgentStatusPayload({ state: 'working', backgroundTaskCount: 2 })?.backgroundTaskCount
    ).toBeUndefined()
    expect(
      normalizeAgentStatusPayload({ state: 'done', backgroundTaskCount: 1.5 })?.backgroundTaskCount
    ).toBeUndefined()
  })
})
