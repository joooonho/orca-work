import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FolderWorkspace } from '../../../../shared/types'
import { OrchestrationDb } from '../../orchestration/db'
import { OrcaRuntimeService } from '../../orca-runtime'
import { ORCHESTRATION_METHODS } from './orchestration'
import { collectDispatchWorkWarnings, type TerminalWorkLookup } from './orchestration-work-mismatch'

// 2026-11-17: the openapi PM (term_24f692e6) appeared as coordinator and creator
// of a task dispatched to the PROJ-1234 messenger worker.
const TERMINAL_WORKTREES: Record<string, string> = {
  term_24f692e6: 'folder:2731b047',
  term_30f91497: 'folder:19d369e5',
  term_messenger: 'repo-messenger::/w/PROJ-1234-pc-messenger-otp',
  term_loose: 'repo-x::/w/loose'
}
const WORKTREE_WORKS: Record<string, string | null> = {
  'repo-messenger::/w/PROJ-1234-pc-messenger-otp': 'group-1234',
  'repo-x::/w/loose': null
}
const FOLDERS = [
  { id: '2731b047', projectGroupId: 'group-openapi' },
  { id: '19d369e5', projectGroupId: 'group-1234' }
] as FolderWorkspace[]

const lookup: TerminalWorkLookup = {
  showTerminal: async (handle) => {
    const worktreeId = TERMINAL_WORKTREES[handle]
    if (!worktreeId) {
      throw new Error('terminal_not_found')
    }
    return { worktreeId }
  },
  showManagedWorktree: async (selector) => ({
    projectGroupId: WORKTREE_WORKS[selector.replace(/^id:/, '')] ?? null
  }),
  listFolderWorkspaces: () => FOLDERS
}

describe('collectDispatchWorkWarnings', () => {
  it('warns when the coordinator and creator sit in another Work', async () => {
    const warnings = await collectDispatchWorkWarnings(lookup, {
      to: 'term_messenger',
      from: 'term_24f692e6',
      creator: 'term_24f692e6'
    })
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(/term_24f692e6 belongs to Work group-openapi.*group-1234/)
  })

  it('reports the creator separately when only it is foreign', async () => {
    const warnings = await collectDispatchWorkWarnings(lookup, {
      to: 'term_messenger',
      from: 'term_30f91497',
      creator: 'term_24f692e6'
    })
    expect(warnings).toEqual([expect.stringMatching(/^Task creator term_24f692e6/)])
  })

  it('stays quiet within one Work', async () => {
    await expect(
      collectDispatchWorkWarnings(lookup, {
        to: 'term_messenger',
        from: 'term_30f91497',
        creator: 'term_30f91497'
      })
    ).resolves.toEqual([])
  })

  it('warns when the receiving worktree belongs to no Work', async () => {
    const warnings = await collectDispatchWorkWarnings(lookup, {
      to: 'term_loose',
      from: 'term_30f91497'
    })
    expect(warnings[0]).toContain('belongs to no Work')
  })

  it('skips senders outside any Work and unknown terminals', async () => {
    await expect(
      collectDispatchWorkWarnings(lookup, { to: 'term_messenger', from: 'term_loose' })
    ).resolves.toEqual([])
    await expect(
      collectDispatchWorkWarnings(lookup, { to: 'term_gone', from: 'term_24f692e6' })
    ).resolves.toEqual([])
  })
})

describe('orchestration.dispatch Work mismatch', () => {
  let db: OrchestrationDb | null = null

  afterEach(() => {
    db?.close()
    db = null
  })

  it('returns warnings[] but still dispatches', async () => {
    db = new OrchestrationDb(':memory:')
    const runtime = new OrcaRuntimeService()
    runtime.setOrchestrationDb(db)
    vi.spyOn(runtime, 'showTerminal').mockImplementation(
      async (handle) => (await lookup.showTerminal(handle)) as never
    )
    vi.spyOn(runtime, 'showManagedWorktree').mockImplementation(
      async (selector) => (await lookup.showManagedWorktree(selector)) as never
    )
    vi.spyOn(runtime, 'listFolderWorkspaces').mockImplementation(() => FOLDERS)
    const task = db.createTask({ spec: 'do it', createdByTerminalHandle: 'term_24f692e6' })
    const method = ORCHESTRATION_METHODS.find((entry) => entry.name === 'orchestration.dispatch')
    const params = method?.params?.parse({
      task: task.id,
      to: 'term_messenger',
      from: 'term_24f692e6'
    })
    const result = (await method?.handler(params, { runtime })) as {
      dispatch: { status: string }
      warnings?: string[]
    }
    expect(result.dispatch.status).toBe('dispatched')
    expect(result.warnings).toHaveLength(1)
  })
})
