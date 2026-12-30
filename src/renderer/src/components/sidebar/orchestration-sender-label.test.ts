import { describe, expect, it } from 'vitest'
import { selectOrchestrationSenderLabel } from './orchestration-sender-label'

const PM_PANE = 'tab-pm:11111111-1111-4111-8111-111111111111'

describe('selectOrchestrationSenderLabel (53)', () => {
  const tabsByWorktree = {
    'folder:pm': [{ id: 'tab-pm', customTitle: 'PM', title: '✳ Claude Code' }]
  } as never

  it('names a sender whose status row has no handle by its tab title via the runtime handle map', () => {
    // Why: the PM tab predates the restart, so its replayed status row never got a terminal handle.
    const state = {
      tabsByWorktree,
      agentStatusByPaneKey: {
        [PM_PANE]: { paneKey: PM_PANE, state: 'done', prompt: '', stateHistory: [] }
      },
      runtimePaneKeyByTerminalHandle: { 'term_428cd17e-pm': PM_PANE }
    } as never
    expect(selectOrchestrationSenderLabel(state, 'term_428cd17e-pm')).toBe('PM')
  })

  it('still falls back to a status row that carries the handle', () => {
    const state = {
      tabsByWorktree,
      agentStatusByPaneKey: {
        [PM_PANE]: {
          paneKey: PM_PANE,
          terminalHandle: 'term_pm',
          state: 'done',
          prompt: '',
          stateHistory: []
        }
      },
      runtimePaneKeyByTerminalHandle: {}
    } as never
    expect(selectOrchestrationSenderLabel(state, 'term_pm')).toBe('PM')
    expect(selectOrchestrationSenderLabel(state, 'term_unknown')).toBeNull()
  })
})
