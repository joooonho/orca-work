import { describe, expect, it } from 'vitest'
import {
  buildRows,
  type PendingCreationRef,
  type Row,
  type WorkProjectFolding
} from './worktree-list-groups'
import { getWorkQuietProjectsRowKey } from './work-quiet-projects'
import { getRepoHeaderSectionEndByRepoId } from './worktree-header-section-boundaries'
import { estimateRenderRowSize } from './worktree-list-virtual-rows'
import type { ProjectGroup, Repo, Worktree } from '../../../../shared/types'

const work: ProjectGroup = {
  id: 'work-1',
  name: 'Lab',
  parentPath: null,
  parentGroupId: null,
  createdFrom: 'manual',
  tabOrder: 0,
  isCollapsed: false,
  color: null,
  createdAt: 1,
  updatedAt: 1
}

const otherWork: ProjectGroup = { ...work, id: 'work-2', name: 'Shop', tabOrder: 1 }

const makeRepo = (index: number): Repo => ({
  id: `repo-${index}`,
  path: `/tmp/repo-${index}`,
  displayName: `repo-${index}`,
  badgeColor: '#000000',
  addedAt: index
})

const makeMember = (
  repo: Repo,
  name: string,
  lastActivityAt = 0,
  projectGroupId = work.id
): Worktree => ({
  id: `${repo.id}::/wt/${name}`,
  repoId: repo.id,
  path: `/wt/${repo.id}/${name}`,
  branch: `refs/heads/${name}`,
  head: 'abc123',
  isBare: false,
  isMainWorktree: false,
  linkedIssue: null,
  linkedPR: null,
  linkedLinearIssue: null,
  isArchived: false,
  comment: '',
  isUnread: false,
  isPinned: false,
  displayName: name,
  sortOrder: 0,
  lastActivityAt,
  projectGroupId
})

function buildWorkRows(args: {
  repos: Repo[]
  worktrees: Worktree[]
  collapsedGroups?: Set<string>
  folding?: WorkProjectFolding | null
  works?: ProjectGroup[]
  pendingCreations?: PendingCreationRef[]
}): Row[] {
  return buildRows(
    'work',
    args.worktrees,
    new Map(args.repos.map((repo) => [repo.id, repo])),
    null,
    args.collapsedGroups ?? new Set(),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    false,
    undefined,
    args.works ?? [work],
    new Set(),
    new Map(),
    new Map(),
    args.pendingCreations ?? [],
    undefined,
    [],
    undefined,
    undefined,
    undefined,
    null,
    args.folding === undefined ? { forcedVisibleWorktreeIds: new Set() } : args.folding
  )
}

const describeRow = (row: Row): string =>
  row.type === 'header'
    ? `header:${row.key}`
    : row.type === 'item'
      ? `${row.standaloneProject ? 'standalone' : 'item'}:${row.worktree.repoId}`
      : row.type === 'hidden-projects'
        ? `fold:${row.repos.length}`
        : row.type

// Six one-worktree projects; repo-5 is the most recently active, repo-0 the least.
const repos = Array.from({ length: 6 }, (_, index) => makeRepo(index))
const members = repos.map((repo, index) => makeMember(repo, 'main', index * 10))

describe('Work project compaction', () => {
  it('draws a one-worktree project as a single standalone card', () => {
    const rows = buildWorkRows({ repos: [repos[0]], worktrees: [members[0]] })

    expect(rows.map(describeRow)).toEqual([`header:project-group:${work.id}`, 'standalone:repo-0'])
    expect(rows[1]).toMatchObject({
      sectionKey: `work:${work.id}/repo:repo-0`,
      groupDepth: 1
    })
  })

  it('keeps the project header when the project has several worktrees', () => {
    const second = makeMember(repos[0], 'second')
    const rows = buildWorkRows({ repos: [repos[0]], worktrees: [members[0], second] })

    expect(rows.map(describeRow)).toEqual([
      `header:project-group:${work.id}`,
      `header:work:${work.id}/repo:repo-0`,
      'item:repo-0',
      'item:repo-0'
    ])
  })

  it('ignores a stale collapsed key on a project that no longer has a header', () => {
    const rows = buildWorkRows({
      repos: [repos[0]],
      worktrees: [members[0]],
      collapsedGroups: new Set([`work:${work.id}/repo:repo-0`])
    })

    expect(rows.map(describeRow)).toEqual([`header:project-group:${work.id}`, 'standalone:repo-0'])
  })

  it('folds the least recently active projects behind one row', () => {
    const rows = buildWorkRows({ repos, worktrees: members })

    expect(rows.map(describeRow)).toEqual([
      `header:project-group:${work.id}`,
      'standalone:repo-3',
      'standalone:repo-4',
      'standalone:repo-5',
      'fold:3'
    ])
    expect(rows[4]).toMatchObject({
      key: getWorkQuietProjectsRowKey(work.id),
      quietWorkGroupId: work.id,
      groupDepth: 1,
      expanded: false
    })
  })

  it('lists the folded projects after the row once it is expanded', () => {
    const rows = buildWorkRows({
      repos,
      worktrees: members,
      collapsedGroups: new Set([getWorkQuietProjectsRowKey(work.id)])
    })

    expect(rows.map(describeRow)).toEqual([
      `header:project-group:${work.id}`,
      'standalone:repo-3',
      'standalone:repo-4',
      'standalone:repo-5',
      'fold:3',
      'standalone:repo-0',
      'standalone:repo-1',
      'standalone:repo-2'
    ])
  })

  it('never folds the project of a forced worktree', () => {
    const rows = buildWorkRows({
      repos,
      worktrees: members,
      folding: { forcedVisibleWorktreeIds: new Set([members[0].id]) }
    })

    expect(rows.map(describeRow)).toEqual([
      `header:project-group:${work.id}`,
      'standalone:repo-0',
      'standalone:repo-3',
      'standalone:repo-4',
      'standalone:repo-5',
      'fold:2'
    ])
  })

  it('keeps every project when folding is turned off', () => {
    const rows = buildWorkRows({ repos, worktrees: members, folding: null })

    expect(rows.some((row) => row.type === 'hidden-projects')).toBe(false)
    expect(rows.filter((row) => row.type === 'item')).toHaveLength(6)
  })

  it('gives every project a header once one project has several worktrees', () => {
    const second = makeMember(repos[1], 'second')
    const rows = buildWorkRows({
      repos: repos.slice(0, 3),
      worktrees: [members[0], members[1], second, members[2]],
      folding: null
    })

    expect(rows.map(describeRow)).toEqual([
      `header:project-group:${work.id}`,
      `header:work:${work.id}/repo:repo-0`,
      'item:repo-0',
      `header:work:${work.id}/repo:repo-1`,
      'item:repo-1',
      'item:repo-1',
      `header:work:${work.id}/repo:repo-2`,
      'item:repo-2'
    ])
  })

  it('keeps headers on visible projects when only a folded project has several worktrees', () => {
    // repo-0 is the least recently active, so it folds.
    const second = makeMember(repos[0], 'second')
    const rows = buildWorkRows({ repos, worktrees: [...members, second] })

    expect(rows.map(describeRow)).toEqual([
      `header:project-group:${work.id}`,
      `header:work:${work.id}/repo:repo-3`,
      'item:repo-3',
      `header:work:${work.id}/repo:repo-4`,
      'item:repo-4',
      `header:work:${work.id}/repo:repo-5`,
      'item:repo-5',
      'fold:3'
    ])

    // The last header's drag section stops before the fold row.
    const sectionEnd = getRepoHeaderSectionEndByRepoId({
      rows,
      firstHeaderIndex: 0,
      sidebarRepoHeaderIdsByBucket: new Map([['bucket', ['repo-5']]]),
      repoHeaderBucketByRepoId: new Map([['repo-5', 'bucket']])
    }).get('repo-5')
    const foldStart = [0, 1, 2, 3, 4, 5, 6].reduce(
      (offset, index) => offset + estimateRenderRowSize(rows, index, 0, null),
      0
    )
    expect(sectionEnd).toBe(foldStart)

    // Keyboard navigation builds rows without folding; it must see the same headers.
    const unfolded = buildWorkRows({ repos, worktrees: [...members, second], folding: null })
    expect(unfolded.filter((row) => row.type === 'header')).toHaveLength(7)
    expect(unfolded.some((row) => row.type === 'item' && row.standaloneProject)).toBe(false)
  })

  it('gives every project a header while a create is in flight for the Work', () => {
    const rows = buildWorkRows({
      repos: repos.slice(0, 2),
      worktrees: members.slice(0, 2),
      folding: null,
      pendingCreations: [{ creationId: 'c1', repoId: repos[0].id, workGroupId: work.id }]
    })

    expect(rows.map(describeRow)).toEqual([
      `header:project-group:${work.id}`,
      `header:work:${work.id}/repo:repo-0`,
      'pending-creation',
      'item:repo-0',
      `header:work:${work.id}/repo:repo-1`,
      'item:repo-1'
    ])
  })

  it('decides headers separately for each Work', () => {
    const shopRepos = [makeRepo(10), makeRepo(11)]
    const rows = buildWorkRows({
      repos: [...repos.slice(0, 2), ...shopRepos],
      worktrees: [
        members[0],
        members[1],
        makeMember(shopRepos[0], 'main', 0, otherWork.id),
        makeMember(shopRepos[0], 'second', 0, otherWork.id),
        makeMember(shopRepos[1], 'main', 0, otherWork.id)
      ],
      works: [work, otherWork],
      folding: null
    })

    expect(rows.map(describeRow)).toEqual([
      `header:project-group:${work.id}`,
      'standalone:repo-0',
      'standalone:repo-1',
      `header:project-group:${otherWork.id}`,
      `header:work:${otherWork.id}/repo:repo-10`,
      'item:repo-10',
      'item:repo-10',
      `header:work:${otherWork.id}/repo:repo-11`,
      'item:repo-11'
    ])
  })

  it('ends a repo section at the next project header in the same Work', () => {
    const second = makeMember(repos[0], 'second')
    const rows = buildWorkRows({
      repos: repos.slice(0, 2),
      worktrees: [members[0], second, members[1]],
      folding: null
    })
    expect(rows.map(describeRow)).toEqual([
      `header:project-group:${work.id}`,
      `header:work:${work.id}/repo:repo-0`,
      'item:repo-0',
      'item:repo-0',
      `header:work:${work.id}/repo:repo-1`,
      'item:repo-1'
    ])

    const sectionEnd = getRepoHeaderSectionEndByRepoId({
      rows,
      firstHeaderIndex: 0,
      sidebarRepoHeaderIdsByBucket: new Map([['bucket', ['repo-0', 'repo-1']]]),
      repoHeaderBucketByRepoId: new Map([
        ['repo-0', 'bucket'],
        ['repo-1', 'bucket']
      ])
    }).get('repo-0')
    const nextHeaderStart = [0, 1, 2, 3].reduce(
      (offset, index) => offset + estimateRenderRowSize(rows, index, 0, null),
      0
    )

    expect(sectionEnd).toBe(nextHeaderStart)
  })
})
