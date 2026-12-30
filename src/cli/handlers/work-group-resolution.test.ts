import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeClient } from '../runtime-client'
import {
  resolveWorkGroupId,
  WORK_GROUP_ID_ENV,
  WORK_WORKTREE_ID_ENV
} from './work-group-resolution'

describe('resolveWorkGroupId', () => {
  const savedEnv: Record<string, string | undefined> = {}

  beforeEach(() => {
    savedEnv[WORK_GROUP_ID_ENV] = process.env[WORK_GROUP_ID_ENV]
    savedEnv[WORK_WORKTREE_ID_ENV] = process.env[WORK_WORKTREE_ID_ENV]
    delete process.env[WORK_GROUP_ID_ENV]
    delete process.env[WORK_WORKTREE_ID_ENV]
  })

  afterEach(() => {
    for (const key of [WORK_GROUP_ID_ENV, WORK_WORKTREE_ID_ENV]) {
      if (savedEnv[key] === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = savedEnv[key]
      }
    }
  })

  type WorktreeStub = { id: string; path: string; projectGroupId: string | null }

  function makeClient(worktrees: WorktreeStub[]): RuntimeClient {
    const call = vi.fn(async (method: string, params?: { worktree?: string }) => {
      if (method === 'worktree.list') {
        return { result: { worktrees } }
      }
      if (method === 'worktree.show') {
        const id = params?.worktree?.replace(/^id:/, '')
        const worktree = worktrees.find((entry) => entry.id === id)
        if (!worktree) {
          throw new Error(`selector_not_found: ${params?.worktree}`)
        }
        return { result: { worktree } }
      }
      throw new Error(`unexpected method ${method}`)
    })
    return { call, isRemote: false } as unknown as RuntimeClient
  }

  const flags = (): Map<string, string | boolean> => new Map()

  it('prefers --group over every environment fallback', async () => {
    process.env[WORK_GROUP_ID_ENV] = 'g-env'
    const client = makeClient([])
    await expect(
      resolveWorkGroupId(new Map([['group', 'g-flag']]), '/elsewhere', client)
    ).resolves.toBe('g-flag')
  })

  it('prefers the document-folder env over worktree context', async () => {
    process.env[WORK_GROUP_ID_ENV] = 'g-env'
    process.env[WORK_WORKTREE_ID_ENV] = 'r1::/wt/a'
    const client = makeClient([{ id: 'r1::/wt/a', path: '/wt/a', projectGroupId: 'g-member' }])
    await expect(resolveWorkGroupId(flags(), '/elsewhere', client)).resolves.toBe('g-env')
  })

  it('resolves the Work from ORCA_WORKTREE_ID membership', async () => {
    process.env[WORK_WORKTREE_ID_ENV] = 'r1::/wt/a'
    const client = makeClient([{ id: 'r1::/wt/a', path: '/wt/a', projectGroupId: 'g-member' }])
    await expect(resolveWorkGroupId(flags(), '/elsewhere', client)).resolves.toBe('g-member')
  })

  it('falls back to the worktree enclosing cwd when the env id is stale', async () => {
    process.env[WORK_WORKTREE_ID_ENV] = 'r1::/wt/deleted'
    const client = makeClient([{ id: 'r1::/wt/b', path: '/wt/b', projectGroupId: 'g-cwd' }])
    await expect(resolveWorkGroupId(flags(), '/wt/b/src/deep', client)).resolves.toBe('g-cwd')
  })

  it('resolves the Work from the worktree enclosing cwd with no env at all', async () => {
    const client = makeClient([
      { id: 'r1::/wt/outer', path: '/wt', projectGroupId: 'g-outer' },
      { id: 'r1::/wt/inner', path: '/wt/inner', projectGroupId: 'g-inner' }
    ])
    // Why: the deepest enclosing worktree wins, matching `--worktree active` semantics.
    await expect(resolveWorkGroupId(flags(), '/wt/inner/src', client)).resolves.toBe('g-inner')
  })

  it('throws invalid_argument when the enclosing worktree is not a Work member', async () => {
    const client = makeClient([{ id: 'r1::/wt/loose', path: '/wt/loose', projectGroupId: null }])
    await expect(resolveWorkGroupId(flags(), '/wt/loose', client)).rejects.toMatchObject({
      code: 'invalid_argument'
    })
  })

  it('throws invalid_argument outside any worktree with no flags or env', async () => {
    const client = makeClient([])
    await expect(resolveWorkGroupId(flags(), '/elsewhere', client)).rejects.toMatchObject({
      code: 'invalid_argument'
    })
  })
})
