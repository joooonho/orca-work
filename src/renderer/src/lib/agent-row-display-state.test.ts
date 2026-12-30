import { describe, expect, it } from 'vitest'
import type { DashboardAgentRow } from '@/components/dashboard/useDashboardData'
import { summarizeAgents } from '@/components/sidebar/worktree-card-agent-summary'
import type { AgentStatusEntry } from '../../../shared/agent-status-types'
import { getAgentRowDotState, getAgentRowStatusNotice } from './agent-row-display-state'

function row(
  entry: Partial<AgentStatusEntry>,
  overrides: Partial<DashboardAgentRow> = {}
): DashboardAgentRow {
  return {
    paneKey: 'tab-1:11111111-1111-4111-8111-111111111111',
    entry: {
      state: 'done',
      prompt: 'run the suite',
      updatedAt: 1,
      stateStartedAt: 1,
      paneKey: 'tab-1:11111111-1111-4111-8111-111111111111',
      stateHistory: [],
      agentType: 'claude',
      ...entry
    },
    tab: { id: 'tab-1' } as DashboardAgentRow['tab'],
    agentType: 'claude',
    rowSource: 'live',
    state: entry.state ?? 'done',
    startedAt: 1,
    ...overrides
  }
}

describe('background tasks after a done turn (53)', () => {
  it('shows a done turn that left a Monitor running as still running, not done', () => {
    const agent = row({ backgroundTaskCount: 1 })
    expect(getAgentRowDotState(agent)).toBe('background')
    expect(getAgentRowStatusNotice(agent)).toBe('1 background task running')
  })

  it('keeps plain done rows and rows whose pane is gone as done', () => {
    expect(getAgentRowDotState(row({}))).toBe('done')
    expect(getAgentRowStatusNotice(row({}))).toBeNull()
    expect(getAgentRowDotState(row({ backgroundTaskCount: 2 }, { rowSource: 'retained' }))).toBe(
      'done'
    )
  })

  it('names the background state in the worktree summary', () => {
    expect(summarizeAgents([row({ backgroundTaskCount: 3 }), row({})], '2 agents')).toBe(
      '2 agents: 1 running in background, 1 done'
    )
    expect(getAgentRowStatusNotice(row({ backgroundTaskCount: 3 }))).toBe(
      '3 background tasks running'
    )
  })
})
