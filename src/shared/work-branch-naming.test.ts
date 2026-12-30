import { describe, expect, it } from 'vitest'
import type { Repo, Worktree } from './types'
import {
  pickAvailableWorkBranchName,
  previewWorkBranchNames,
  resolveWorkBaseBranch,
  resolveWorkMemberBranchName,
  shortBranchName
} from './work-branch-naming'

function worktree(overrides: Partial<Worktree>): Worktree {
  return {
    id: 'r1::/wt/x',
    repoId: 'r1',
    branch: 'master',
    path: '/wt/x',
    isMainWorktree: false,
    projectGroupId: null,
    ...overrides
  } as Worktree
}

const MAIN = worktree({ id: 'r1::/main', branch: 'refs/heads/master', isMainWorktree: true })

describe('shortBranchName', () => {
  it('strips ref and remote prefixes and never keeps a slash', () => {
    expect(shortBranchName('refs/heads/master')).toBe('master')
    expect(shortBranchName('origin/main')).toBe('main')
    expect(shortBranchName('refs/remotes/upstream/dev')).toBe('dev')
    expect(shortBranchName('release/2.0')).toBe('release-2.0')
  })
})

describe('resolveWorkBaseBranch', () => {
  it('prefers the repo setting, then the default branch, then the main checkout, then null', () => {
    expect(resolveWorkBaseBranch({ worktreeBaseRef: 'origin/dev' }, [MAIN], 'main')).toBe(
      'origin/dev'
    )
    expect(resolveWorkBaseBranch({ worktreeBaseRef: '  ' }, [MAIN], 'main')).toBe('main')
    expect(resolveWorkBaseBranch({}, [MAIN], null)).toBe('refs/heads/master')
    expect(resolveWorkBaseBranch({}, [MAIN], undefined)).toBe('refs/heads/master')
    expect(resolveWorkBaseBranch({}, [worktree({ branch: 'feature' })], null)).toBeNull()
    expect(resolveWorkBaseBranch({}, [], null)).toBeNull()
  })
  it('does not name after a feature branch the main checkout happens to be on when the trunk is known', () => {
    const onFeature = worktree({
      id: 'r1::/main',
      branch: 'bugfix/PROJ-1',
      isMainWorktree: true
    })
    expect(resolveWorkBaseBranch({}, [onFeature], 'master')).toBe('master')
  })
})

describe('pickAvailableWorkBranchName', () => {
  it('is <base>-2 when only the base itself exists', () => {
    expect(pickAvailableWorkBranchName('master', [MAIN])).toBe('master-2')
    expect(pickAvailableWorkBranchName('origin/main', [])).toBe('main-2')
    expect(pickAvailableWorkBranchName('release/2.0', [])).toBe('release-2.0-2')
  })
  it('steps past numbers other worktrees already hold, whoever owns them', () => {
    const taken = [
      MAIN,
      worktree({ id: 'a', branch: 'master-2', projectGroupId: 'other' }),
      worktree({ id: 'b', branch: 'refs/heads/master-3', projectGroupId: null })
    ]
    expect(pickAvailableWorkBranchName('master', taken)).toBe('master-4')
  })
  it('also skips a number held only by a worktree directory whose branch was renamed', () => {
    // Why: `master-2` dir now on `fix/x`; the stale `master-2` branch would make git reject the name.
    const renamed = worktree({
      id: 'r1::/ws/acme/master-2',
      path: '/ws/acme/master-2',
      branch: 'fix/x'
    })
    expect(pickAvailableWorkBranchName('master', [MAIN, renamed])).toBe('master-3')
    const windows = worktree({ id: 'w', path: 'C:\\ws\\acme\\master-2', branch: 'fix/y' })
    expect(pickAvailableWorkBranchName('master', [MAIN, windows])).toBe('master-3')
  })
  it('fills a gap left by a removed worktree', () => {
    const taken = [MAIN, worktree({ id: 'b', branch: 'master-3' })]
    expect(pickAvailableWorkBranchName('master', taken)).toBe('master-2')
  })
  it('uses work, then work-2, when the base is unknown', () => {
    expect(pickAvailableWorkBranchName(null, [])).toBe('work')
    expect(pickAvailableWorkBranchName(null, [worktree({ branch: 'work' })])).toBe('work-2')
  })
})

describe('resolveWorkMemberBranchName', () => {
  it('names off the resolved base and reports the base used', () => {
    expect(
      resolveWorkMemberBranchName({ repo: {}, repoWorktrees: [MAIN], defaultBranch: null })
    ).toEqual({ branchName: 'master-2', baseBranch: 'refs/heads/master' })
    expect(
      resolveWorkMemberBranchName({ repo: {}, repoWorktrees: [MAIN], defaultBranch: 'main' })
    ).toEqual({ branchName: 'main-2', baseBranch: 'main' })
    expect(
      resolveWorkMemberBranchName({ repo: undefined, repoWorktrees: [], defaultBranch: 'main' })
    ).toEqual({ branchName: 'work', baseBranch: null })
  })
})

describe('previewWorkBranchNames', () => {
  it('names each checked project by its own base', () => {
    const repos = [{ id: 'r1' }, { id: 'r2', worktreeBaseRef: 'origin/main' }] as Repo[]
    const worktrees = [
      worktree({ id: 'r1::/main', repoId: 'r1', branch: 'master', isMainWorktree: true }),
      worktree({ id: 'r1::/wt/master-2', repoId: 'r1', branch: 'master-2' }),
      worktree({ id: 'r2::/main', repoId: 'r2', branch: 'develop', isMainWorktree: true })
    ]
    const preview = previewWorkBranchNames({
      repos,
      worktrees,
      projectIds: ['r1', 'r2', 'r3'],
      defaultBranchByRepoId: new Map([['r1', 'master']])
    })
    expect([...preview]).toEqual([
      ['r1', 'master-3'],
      ['r2', 'main-2'],
      ['r3', 'work']
    ])
  })
})
