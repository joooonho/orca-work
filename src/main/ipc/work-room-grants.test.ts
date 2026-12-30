import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn(), removeHandler: vi.fn() } }))

import { listWorkGrantTerminals } from './work-room-grants'

const terminal = (handle: string, worktreeId: string, title: string | null = null) => ({
  handle,
  worktreeId,
  worktreePath: `/p/${worktreeId}`,
  title
})

describe('listWorkGrantTerminals (36)', () => {
  it("offers the terminals of the Work's 문서함 and member worktrees, agents first", async () => {
    const store = {
      getFolderWorkspaces: () =>
        [
          { id: 'f1', projectGroupId: 'w1', name: '문서함', isArchived: false },
          { id: 'f2', projectGroupId: 'w1', name: '옛 문서함', isArchived: true },
          { id: 'f3', projectGroupId: 'w2', name: '남의 문서함', isArchived: false }
        ] as never,
      getAllWorktreeMeta: () =>
        ({
          'repo::/a': { projectGroupId: 'w1', displayName: 'repo-a' },
          'repo::/b': { projectGroupId: 'w2', displayName: 'repo-b' }
        }) as never
    }
    const runtime = {
      listTerminals: vi.fn(async () => ({
        terminals: [
          terminal('term_shell', 'repo::/a', 'zsh'),
          terminal('term_pm', 'folder:f1', 'PM'),
          terminal('term_old', 'folder:f2'),
          terminal('term_other', 'repo::/b')
        ]
      })),
      getAgentStatusForHandle: (handle: string) => (handle === 'term_pm' ? 'idle' : null)
    }

    const view = await listWorkGrantTerminals(store, runtime as never, 'w1')

    expect(view.terminals).toEqual([
      { handle: 'term_pm', title: 'PM', workspaceLabel: '문서함', agent: true },
      { handle: 'term_shell', title: 'zsh', workspaceLabel: 'repo-a', agent: false }
    ])
  })
})
