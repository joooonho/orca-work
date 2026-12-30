import { describe, expect, it } from 'vitest'
import { getRenderRowKey, getWorktreeDragGroups, getWorktreeDragIndexes } from './WorktreeList'
import { getWorktreeDragUnitGroups } from './worktree-drag-units'
import { estimateRenderRowSize } from './worktree-list-virtual-rows'
import { HIDDEN_PROJECTS_ROW_KEY } from './worktree-list-groups'
import type { Repo, Worktree } from '../../../../shared/types'
import type { Row } from './worktree-list-groups'

const repo: Repo = {
  id: 'repo-1',
  path: '/repo',
  displayName: 'orca',
  badgeColor: '#000',
  addedAt: 1
}

const makeHeaderRow = (key: string): Extract<Row, { type: 'header' }> => ({
  type: 'header',
  key,
  label: key,
  count: 0,
  tone: 'text-foreground'
})

const makeWorktree = (id: string): Worktree => ({
  id,
  repoId: repo.id,
  path: `/repo/${id}`,
  head: 'abc123',
  branch: `refs/heads/${id}`,
  isBare: false,
  isMainWorktree: false,
  displayName: id,
  comment: '',
  linkedIssue: null,
  linkedPR: null,
  linkedLinearIssue: null,
  linkedGitLabMR: null,
  linkedGitLabIssue: null,
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  lastActivityAt: 0
})

const makeWorktreeRow = (id: string): Extract<Row, { type: 'item' }> => ({
  type: 'item',
  rowKey: `all:${id}`,
  sectionKey: 'all',
  worktree: makeWorktree(id),
  repo,
  depth: 0,
  groupDepth: 0,
  lineageTrail: [],
  isLastLineageChild: false,
  lineageChildCount: 0
})

const makeHiddenProjectsRow = (): Extract<Row, { type: 'hidden-projects' }> => ({
  type: 'hidden-projects',
  key: HIDDEN_PROJECTS_ROW_KEY,
  repos: [repo],
  expanded: false
})

describe('hidden projects counter row', () => {
  it('keeps the counter row out of worktree drag groups', () => {
    const rows = [makeHeaderRow('repo:repo-1'), makeWorktreeRow('main'), makeHiddenProjectsRow()]

    expect(getWorktreeDragGroups(rows)).toEqual([{ key: 'repo:repo-1', worktreeIds: ['main'] }])
  })

  it('keeps the counter row out of worktree drag unit groups', () => {
    const rows = [makeHeaderRow('repo:repo-1'), makeWorktreeRow('main'), makeHiddenProjectsRow()]

    expect(getWorktreeDragUnitGroups(rows)).toEqual([
      {
        key: 'repo:repo-1',
        worktreeIds: ['main'],
        units: [{ worktreeId: 'main', worktreeIds: ['main'] }]
      }
    ])
  })

  it('keeps the counter row out of the drag index maps', () => {
    const rows = [makeHeaderRow('repo:repo-1'), makeWorktreeRow('main'), makeHiddenProjectsRow()]
    const { groupKeyByRowKey, groupIndexByRowKey } = getWorktreeDragIndexes(rows)

    expect(groupKeyByRowKey.get('all:main')).toBe('all')
    expect(groupIndexByRowKey.get('all:main')).toBe(0)
    expect(groupKeyByRowKey.has(HIDDEN_PROJECTS_ROW_KEY)).toBe(false)
  })

  it('gives the counter row its own stable render key', () => {
    expect(getRenderRowKey(makeHiddenProjectsRow())).toBe(HIDDEN_PROJECTS_ROW_KEY)
  })

  it('measures the counter row at its own height, not a worktree card height', () => {
    const rows = [makeHeaderRow('repo:repo-1'), makeWorktreeRow('main'), makeHiddenProjectsRow()]

    expect(estimateRenderRowSize(rows, 2, 0, null)).toBe(28)
  })
})
