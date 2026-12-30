import { describe, expect, it } from 'vitest'
import type { SleepingAgentSessionRecord } from '../../../shared/agent-session-resume'
import { getHibernatedAgentGraphPanes } from './hibernated-agent-graph-panes'

function record(
  paneKey: string,
  overrides: Partial<SleepingAgentSessionRecord>
): SleepingAgentSessionRecord {
  return {
    paneKey,
    worktreeId: 'wt-1',
    agent: 'claude',
    providerSession: { key: 'session_id', id: `session-${paneKey}` },
    prompt: '',
    state: 'done',
    capturedAt: 1,
    updatedAt: 1,
    origin: 'worktree-sleep',
    ...overrides
  }
}

describe('getHibernatedAgentGraphPanes', () => {
  it('publishes only completed-agent hibernation records, which wake in the same pane', () => {
    expect(
      getHibernatedAgentGraphPanes({
        'tab:a': record('tab:a', {}),
        // A live checkpoint of a working agent is not asleep.
        'tab:b': record('tab:b', { origin: 'live', state: 'working' }),
        // Manual worktree sleep reopens agents in new tabs, so its handles cannot carry over.
        'tab:c': record('tab:c', { state: 'working' }),
        'tab:d': record('tab:d', { origin: 'quit' }),
        'tab:e': undefined
      })
    ).toEqual([{ paneKey: 'tab:a', worktreeId: 'wt-1', agent: 'claude' }])
  })
})
