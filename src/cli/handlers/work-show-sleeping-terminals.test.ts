import { describe, expect, it, vi } from 'vitest'
import type { RuntimeTerminalSummary } from '../../shared/runtime-types'
import { formatTerminalList } from '../terminal-format'
import {
  formatWorkSleepingTerminals,
  listWorkSleepingTerminals
} from './work-show-sleeping-terminals'

function terminal(overrides: Partial<RuntimeTerminalSummary>): RuntimeTerminalSummary {
  return {
    handle: 'term_awake',
    ptyId: 'pty-1',
    worktreeId: 'repo::/wt-a',
    worktreePath: '/wt-a',
    branch: 'main',
    tabId: 'tab-1',
    leafId: 'leaf-1',
    title: 'Claude',
    connected: true,
    writable: true,
    lastOutputAt: null,
    preview: '',
    ...overrides
  }
}

describe('sleeping terminals in CLI output (35)', () => {
  it('labels a sleeping terminal instead of calling it disconnected', () => {
    const output = formatTerminalList({
      terminals: [
        terminal({}),
        terminal({ handle: 'term_sleeper', sleeping: true, connected: false, ptyId: null })
      ],
      totalCount: 2,
      truncated: false
    })
    expect(output).toContain('term_awake  Claude  connected')
    expect(output).toContain('term_sleeper  Claude  sleeping (agent hibernated')
    expect(output).not.toContain('term_sleeper  Claude  disconnected')
  })

  it("lists only the Work's sleeping members, including its document folders", async () => {
    const call = vi.fn().mockResolvedValue({
      result: {
        terminals: [
          terminal({ handle: 'term_awake' }),
          terminal({ handle: 'term_member', sleeping: true }),
          terminal({ handle: 'term_pm', sleeping: true, worktreeId: 'folder:docs-1' }),
          terminal({ handle: 'term_other', sleeping: true, worktreeId: 'repo::/elsewhere' })
        ],
        totalCount: 4,
        truncated: false
      }
    })

    const sleeping = await listWorkSleepingTerminals(
      { call },
      { worktreeIds: ['repo::/wt-a'], documentFolderIds: ['docs-1'] }
    )

    expect(sleeping.map((entry) => entry.handle)).toEqual(['term_member', 'term_pm'])
    expect(formatWorkSleepingTerminals(sleeping)[0]).toContain(
      'Sleeping agents (hibernated, not dead'
    )
  })

  it('never fails work show when the terminal graph is unavailable', async () => {
    const call = vi.fn().mockRejectedValue(new Error('runtime_unavailable'))
    await expect(
      listWorkSleepingTerminals({ call }, { worktreeIds: ['x'], documentFolderIds: [] })
    ).resolves.toEqual([])
    expect(formatWorkSleepingTerminals([])).toEqual([])
  })
})
