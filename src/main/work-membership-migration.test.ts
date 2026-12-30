import { describe, expect, it } from 'vitest'
import type { ProjectGroup, Repo, WorktreeMeta } from '../shared/types'
import { migrateWorkMembershipToWorktrees } from './work-membership-migration'

const WORK = { id: 'work-1', parentPath: null } as ProjectGroup
const FOLDER_GROUP = { id: 'scan-1', parentPath: '/monorepo' } as ProjectGroup

function repo(overrides: Partial<Repo>): Repo {
  return { id: 'r1', path: '/src/r1', kind: 'git', projectGroupId: null, ...overrides } as Repo
}

function defaultMeta(): WorktreeMeta {
  return {
    displayName: '',
    comment: '',
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 0
  }
}

describe('migrateWorkMembershipToWorktrees', () => {
  it('binds the main checkout to the Work and releases the repo FK', () => {
    const state = {
      repos: [repo({ projectGroupId: WORK.id })],
      projectGroups: [WORK],
      worktreeMeta: {} as Record<string, WorktreeMeta>
    }
    expect(migrateWorkMembershipToWorktrees(state, defaultMeta)).toBe(true)
    expect(state.worktreeMeta['r1::/src/r1']?.projectGroupId).toBe(WORK.id)
    expect(state.repos[0].projectGroupId).toBeNull()
    expect(
      (state as { workMembershipMigratedToWorktrees?: boolean }).workMembershipMigratedToWorktrees
    ).toBe(true)
  })

  it('keeps existing main-checkout meta and only adds the membership', () => {
    const existing = { ...defaultMeta(), displayName: 'kept', instanceId: 'i-1' }
    const state = {
      repos: [repo({ projectGroupId: WORK.id })],
      projectGroups: [WORK],
      worktreeMeta: { 'r1::/src/r1': existing }
    }
    migrateWorkMembershipToWorktrees(state, defaultMeta)
    expect(state.worktreeMeta['r1::/src/r1']).toMatchObject({
      displayName: 'kept',
      instanceId: 'i-1',
      projectGroupId: WORK.id
    })
  })

  it('leaves folder-scan groups on the repo FK', () => {
    const state = {
      repos: [repo({ projectGroupId: FOLDER_GROUP.id })],
      projectGroups: [FOLDER_GROUP],
      worktreeMeta: {} as Record<string, WorktreeMeta>
    }
    migrateWorkMembershipToWorktrees(state, defaultMeta)
    expect(state.repos[0].projectGroupId).toBe(FOLDER_GROUP.id)
    expect(Object.keys(state.worktreeMeta)).toEqual([])
  })

  it('drops folder projects from the Work instead of inventing a worktree', () => {
    const state = {
      repos: [repo({ kind: 'folder', projectGroupId: WORK.id })],
      projectGroups: [WORK],
      worktreeMeta: {} as Record<string, WorktreeMeta>
    }
    migrateWorkMembershipToWorktrees(state, defaultMeta)
    expect(state.repos[0].projectGroupId).toBeNull()
    expect(Object.keys(state.worktreeMeta)).toEqual([])
  })

  it('runs once', () => {
    const state = {
      repos: [repo({ projectGroupId: WORK.id })],
      projectGroups: [WORK],
      worktreeMeta: {} as Record<string, WorktreeMeta>,
      workMembershipMigratedToWorktrees: true
    }
    expect(migrateWorkMembershipToWorktrees(state, defaultMeta)).toBe(false)
    expect(state.repos[0].projectGroupId).toBe(WORK.id)
  })
})
