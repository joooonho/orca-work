import { describe, expect, it } from 'vitest'
import type { FolderWorkspace, ProjectGroup, Worktree } from '../../../../shared/types'
import {
  buildWorkRecentInfo,
  compareWorksWithRanks,
  computeWorkRecentRanks
} from './work-recent-order'

function group(id: string, tabOrder: number, extra: Partial<ProjectGroup> = {}): ProjectGroup {
  return { id, name: id, tabOrder, parentGroupId: null, ...extra } as ProjectGroup
}
function wt(id: string, projectGroupId: string | null, lastActivityAt: number): Worktree {
  return { id, repoId: 'r', projectGroupId, lastActivityAt, isArchived: false } as Worktree
}

function order(groups: ProjectGroup[], worktrees: Worktree[], live: string[] = []): string[] {
  const ranks = computeWorkRecentRanks(
    groups,
    buildWorkRecentInfo(groups, worktrees, [], new Set(live))
  )
  return [...groups].sort((a, b) => compareWorksWithRanks(a, b, ranks)).map((g) => g.id)
}

describe('work recent order', () => {
  const groups = [group('a', 0), group('b', 1), group('c', 2), group('d', 3)]

  it('orders by latest member activity, inactive Works last in manual order', () => {
    expect(order(groups, [wt('w1', 'b', 100), wt('w2', 'c', 300), wt('w3', 'c', 50)])).toEqual([
      'c',
      'b',
      'a',
      'd'
    ])
  })

  it('puts Works with a live agent in the top tier regardless of recency', () => {
    expect(
      order(groups, [wt('w1', 'b', 100), wt('w2', 'c', 300), wt('w4', 'd', 10)], ['w4'])
    ).toEqual(['d', 'c', 'b', 'a'])
  })

  it('breaks activity ties by manual rank', () => {
    expect(order(groups, [wt('w1', 'c', 100), wt('w2', 'b', 100)])).toEqual(['b', 'c', 'a', 'd'])
  })

  it('ignores archived worktrees and counts folder workspaces and child Works', () => {
    const tree = [group('p', 0), group('child', 0, { parentGroupId: 'p' }), group('q', 1)]
    const archived = { ...wt('x', 'q', 999), isArchived: true }
    const folder = { projectGroupId: 'q', lastActivityAt: 50, isArchived: false } as FolderWorkspace
    const info = buildWorkRecentInfo(tree, [archived, wt('c1', 'child', 80)], [folder], new Set())
    expect(info.get('p')?.lastActivityAt).toBe(80)
    expect(info.get('q')?.lastActivityAt).toBe(50)
  })

  it('lifts a folder-only Work above stale Works by its folder activity', () => {
    const folder = {
      id: 'fw',
      projectGroupId: 'd',
      lastActivityAt: 500,
      isArchived: false
    } as FolderWorkspace
    const ranks = computeWorkRecentRanks(
      groups,
      buildWorkRecentInfo(groups, [wt('w1', 'b', 100)], [folder], new Set())
    )
    expect([...groups].sort((a, b) => compareWorksWithRanks(a, b, ranks)).map((g) => g.id)).toEqual(
      ['d', 'b', 'a', 'c']
    )
  })

  it('puts a folder-only Work in the live tier when its folder terminal runs an agent', () => {
    const folder = {
      id: 'fw',
      projectGroupId: 'd',
      lastActivityAt: 0,
      isArchived: false
    } as FolderWorkspace
    const info = buildWorkRecentInfo(groups, [wt('w1', 'b', 100)], [folder], new Set(['folder:fw']))
    expect(info.get('d')?.hasLiveAgent).toBe(true)
    const ranks = computeWorkRecentRanks(groups, info)
    expect([...groups].sort((a, b) => compareWorksWithRanks(a, b, ranks))[0]?.id).toBe('d')
  })

  it('falls back to manual order without ranks and appends unranked Works', () => {
    expect(
      groups
        .toReversed()
        .sort((a, b) => compareWorksWithRanks(a, b, null))
        .map((g) => g.id)
    ).toEqual(['a', 'b', 'c', 'd'])
    const ranks = new Map([['c', 0]])
    expect([...groups].sort((a, b) => compareWorksWithRanks(a, b, ranks)).map((g) => g.id)).toEqual(
      ['c', 'a', 'b', 'd']
    )
  })
})
