import { describe, expect, it } from 'vitest'
import type { DashboardSnapshot } from '../../shared/dashboard-snapshot'
import {
  isAgentWorldCommand,
  isDashboardRevealAgentArgs,
  isDashboardSnapshot
} from './dashboard-payload-validation'

const SNAPSHOT = {
  generatedAt: 1_700_000_000_000,
  cards: [
    {
      paneKey: 'tab-1:leaf-1',
      ptyId: 'pty-1',
      agentType: 'codex',
      bucket: 'attention',
      dotState: 'waiting',
      task: 'Review the dashboard',
      lastUserMessage: 'Please review this',
      lastAgentMessage: 'I need a decision.',
      repoId: 'repo-1',
      worktreeId: 'worktree-1',
      tabId: 'tab-1',
      leafId: 'leaf-1',
      repoName: 'Orca',
      worktreeName: 'Dashboard',
      startedAt: 1_699_999_000_000,
      finishedAt: null,
      stateChangedAt: 1_699_999_500_000,
      unseen: true,
      askSummary: '{"question":"Proceed?"}'
    }
  ]
} satisfies DashboardSnapshot

describe('dashboard payload validation', () => {
  it('accepts a complete dashboard snapshot', () => {
    expect(isDashboardSnapshot(SNAPSHOT)).toBe(true)
  })

  it('accepts the optional Agent World fields and rejects bad ones', () => {
    const card = {
      ...SNAPSHOT.cards[0],
      toolName: 'Edit',
      terminalHandle: 'term_1',
      displayName: 'Mina'
    }
    expect(isDashboardSnapshot({ ...SNAPSHOT, cards: [card] })).toBe(true)
    expect(isDashboardSnapshot({ ...SNAPSHOT, cards: [{ ...card, toolName: 42 }] })).toBe(false)
  })

  it('accepts a provider session locator and rejects non-transcript paths', () => {
    const card = {
      ...SNAPSHOT.cards[0],
      sessionId: 'sess-1',
      transcriptPath: '/home/u/.claude/projects/p/sess-1.jsonl'
    }
    expect(isDashboardSnapshot({ ...SNAPSHOT, cards: [card] })).toBe(true)
    expect(
      isDashboardSnapshot({ ...SNAPSHOT, cards: [{ ...card, transcriptPath: '/etc/passwd' }] })
    ).toBe(false)
    expect(isDashboardSnapshot({ ...SNAPSHOT, cards: [{ ...card, sessionId: 7 }] })).toBe(false)
  })

  it('accepts Work extras for Agent World and rejects malformed ones', () => {
    const card = { ...SNAPSHOT.cards[0], workId: 'g1', parentPaneKey: 'tab-0:leaf-0' }
    const world = {
      works: [
        {
          id: 'g1',
          name: 'Launch',
          color: null,
          documentFolders: [{ id: 'f1', name: 'Docs' }],
          projects: [{ worktreeId: 'w1', repoId: 'r1', repoName: 'Orca', worktreeName: 'main' }]
        }
      ],
      sessionCards: [{ ...card, folderWorkspaceId: 'f1' }],
      subAgentCards: [card],
      roomSends: [{ id: 's1', workId: 'g1', roomLabel: '#dev', state: 'sent', at: 1 }]
    }
    expect(isDashboardSnapshot({ ...SNAPSHOT, cards: [card], world })).toBe(true)
    expect(isDashboardSnapshot({ ...SNAPSHOT, world: { ...world, works: [{ id: 'g1' }] } })).toBe(
      false
    )
    expect(isDashboardSnapshot({ ...SNAPSHOT, world: { ...world, roomSends: 'x' } })).toBe(false)
    expect(
      isDashboardSnapshot({ ...SNAPSHOT, world: { ...world, sessionCards: [{ paneKey: 1 }] } })
    ).toBe(false)
  })

  it('rejects malformed or unbounded snapshot fields', () => {
    expect(isDashboardSnapshot({ ...SNAPSHOT, generatedAt: Number.NaN })).toBe(false)
    expect(
      isDashboardSnapshot({
        ...SNAPSHOT,
        cards: [{ ...SNAPSHOT.cards[0], bucket: 'unexpected' }]
      })
    ).toBe(false)
    expect(
      isDashboardSnapshot({
        ...SNAPSHOT,
        cards: [{ ...SNAPSHOT.cards[0], lastAgentMessage: 'x'.repeat(8_001) }]
      })
    ).toBe(false)
  })

  it('requires complete bounded reveal routing', () => {
    expect(
      isDashboardRevealAgentArgs({
        repoId: 'repo-1',
        worktreeId: 'worktree-1',
        tabId: 'tab-1',
        leafId: null
      })
    ).toBe(true)
    expect(
      isDashboardRevealAgentArgs({ repoId: 'repo-1', worktreeId: 'worktree-1', tabId: '' })
    ).toBe(false)
  })
})

describe('isAgentWorldCommand', () => {
  const target = { worktreeId: 'wt-1', tabId: 'tab-1', leafId: 'leaf-1' }

  it('accepts the three relayed command kinds', () => {
    expect(isAgentWorldCommand({ kind: 'send-instruction', target, text: 'run the tests' })).toBe(
      true
    )
    expect(isAgentWorldCommand({ kind: 'interrupt', target })).toBe(true)
    expect(
      isAgentWorldCommand({ kind: 'start-session', worktreeId: 'wt-1', agent: 'claude' })
    ).toBe(true)
  })

  it('rejects blank or oversized text, partial targets, other agents and unknown kinds', () => {
    expect(isAgentWorldCommand({ kind: 'send-instruction', target, text: '   ' })).toBe(false)
    expect(isAgentWorldCommand({ kind: 'send-instruction', target, text: 'x'.repeat(4_001) })).toBe(
      false
    )
    expect(isAgentWorldCommand({ kind: 'interrupt', target: { worktreeId: 'wt-1' } })).toBe(false)
    expect(isAgentWorldCommand({ kind: 'start-session', worktreeId: 'wt-1', agent: 'codex' })).toBe(
      false
    )
    expect(isAgentWorldCommand({ kind: 'delete-worktree', worktreeId: 'wt-1' })).toBe(false)
    expect(isAgentWorldCommand(null)).toBe(false)
  })
})
