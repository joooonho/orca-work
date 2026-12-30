import { describe, expect, it, vi } from 'vitest'
import type { Repo, Worktree } from '../../../../shared/types'
import {
  attachProjectsToWork,
  detachProjectFromWork,
  selectWorkMemberProjectIds,
  type WorkMembershipDependencies
} from './work-member-worktrees'

const GROUP = { id: 'g1', name: 'A' }
const REPOS = [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }] as Repo[]

function worktree(overrides: Partial<Worktree>): Worktree {
  return {
    id: 'r1::/wt/x',
    repoId: 'r1',
    branch: 'refs/heads/work-a',
    path: '/wt/x',
    isMainWorktree: false,
    projectGroupId: null,
    ...overrides
  } as Worktree
}

function dependencies(
  overrides: Partial<WorkMembershipDependencies> = {}
): WorkMembershipDependencies {
  return {
    repos: REPOS,
    worktrees: [],
    defaultBranchByRepoId: new Map(),
    createWorktree: vi.fn(async (projectId: string, branch: string) =>
      worktree({
        id: `${projectId}::/wt/${branch}`,
        repoId: projectId,
        branch
      })
    ),
    bindWorktreeToWork: vi.fn(async () => {}),
    ...overrides
  }
}

describe('attachProjectsToWork', () => {
  it("creates one worktree per project, named off that repo's own base, and binds it", async () => {
    const progress: string[] = []
    const deps = dependencies({
      worktrees: [
        worktree({
          id: 'r1::/main',
          repoId: 'r1',
          branch: 'master',
          isMainWorktree: true
        }),
        worktree({
          id: 'r2::/main',
          repoId: 'r2',
          branch: 'refs/heads/main',
          isMainWorktree: true
        })
      ],
      onProjectProgress: (id, status) => progress.push(`${id}:${status}`)
    })
    const outcome = await attachProjectsToWork({
      group: GROUP,
      projectIds: ['r1', 'r2'],
      dependencies: deps
    })
    expect(deps.createWorktree).toHaveBeenCalledWith('r1', 'master-2', 'master')
    expect(deps.createWorktree).toHaveBeenCalledWith('r2', 'main-2', 'refs/heads/main')
    expect(deps.bindWorktreeToWork).toHaveBeenCalledWith('r1::/wt/master-2', 'g1')
    expect(outcome.attachedProjectIds).toEqual(['r1', 'r2'])
    expect(outcome.failedProjects).toEqual([])
    expect(progress).toEqual([
      'r1:creating',
      'r1:binding',
      'r1:done',
      'r2:creating',
      'r2:binding',
      'r2:done'
    ])
  })

  it('leaves the base to the runtime when the repo has no known base', async () => {
    const deps = dependencies()
    await attachProjectsToWork({
      group: GROUP,
      projectIds: ['r1'],
      dependencies: deps
    })
    expect(deps.createWorktree).toHaveBeenCalledWith('r1', 'work', null)
  })

  it("names off the repo's default branch even when its main checkout sits on a feature branch", async () => {
    const deps = dependencies({
      worktrees: [worktree({ id: 'r1::/main', branch: 'bugfix/PROJ-1', isMainWorktree: true })],
      defaultBranchByRepoId: new Map([['r1', 'master']])
    })
    await attachProjectsToWork({ group: GROUP, projectIds: ['r1'], dependencies: deps })
    expect(deps.createWorktree).toHaveBeenCalledWith('r1', 'master-2', 'master')
  })

  it('never adopts an existing worktree, ours or not; it creates the next number', async () => {
    const deps = dependencies({
      worktrees: [
        worktree({ id: 'r1::/main', branch: 'master', isMainWorktree: true }),
        worktree({ id: 'r1::/wt/x', branch: 'master-2', projectGroupId: null }),
        worktree({ id: 'r1::/wt/y', branch: 'master-3', projectGroupId: 'other' })
      ]
    })
    const outcome = await attachProjectsToWork({
      group: GROUP,
      projectIds: ['r1'],
      dependencies: deps
    })
    expect(deps.createWorktree).toHaveBeenCalledWith('r1', 'master-4', 'master')
    expect(deps.bindWorktreeToWork).toHaveBeenCalledWith('r1::/wt/master-4', 'g1')
    expect(outcome.attachedProjectIds).toEqual(['r1'])
    expect(outcome.failedProjects).toEqual([])
  })

  it('records create and bind failures per project and keeps going', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const deps = dependencies({
      createWorktree: vi.fn(async (projectId: string, branch: string) => {
        if (projectId === 'r1') {
          throw new Error('git failed')
        }
        return worktree({ id: `${projectId}::/wt`, repoId: projectId, branch })
      }),
      bindWorktreeToWork: vi.fn(async (worktreeId: string) => {
        if (worktreeId === 'r2::/wt') {
          throw new Error('rpc failed')
        }
      })
    })
    const outcome = await attachProjectsToWork({
      group: GROUP,
      projectIds: ['r1', 'r2', 'r3'],
      dependencies: deps
    })
    expect(outcome.failedProjects).toEqual([
      { projectId: 'r1', reason: 'worktree_create_failed' },
      { projectId: 'r2', reason: 'bind_failed' }
    ])
    expect(outcome.attachedProjectIds).toEqual(['r3'])
  })
})

describe('detachProjectFromWork', () => {
  it('detaches every member worktree of the project and keeps them', async () => {
    const deps = dependencies({
      worktrees: [
        worktree({ id: 'r1::/a', projectGroupId: 'g1' }),
        worktree({ id: 'r1::/b', projectGroupId: 'g1' }),
        worktree({ id: 'r1::/c', projectGroupId: 'other' }),
        worktree({ id: 'r2::/d', repoId: 'r2', projectGroupId: 'g1' })
      ]
    })
    expect(
      await detachProjectFromWork({
        groupId: 'g1',
        projectId: 'r1',
        dependencies: deps
      })
    ).toBe(true)
    expect(deps.bindWorktreeToWork).toHaveBeenCalledTimes(2)
    expect(deps.bindWorktreeToWork).toHaveBeenCalledWith('r1::/a', null)
    expect(deps.bindWorktreeToWork).toHaveBeenCalledWith('r1::/b', null)
  })
})

describe('membership selectors', () => {
  const members = [
    worktree({ id: 'r1::/a', branch: 'work-a', projectGroupId: 'g1' }),
    worktree({
      id: 'r1::/b',
      branch: 'refs/heads/work-a',
      projectGroupId: 'g1'
    }),
    worktree({
      id: 'r2::/c',
      repoId: 'r2',
      branch: 'work-a-hotfix',
      projectGroupId: 'g1'
    }),
    worktree({
      id: 'r3::/d',
      repoId: 'r3',
      branch: 'work-a',
      projectGroupId: 'g2'
    })
  ]
  it('collects member project ids', () => {
    expect([...selectWorkMemberProjectIds(members, 'g1')].sort()).toEqual(['r1', 'r2'])
  })
})
