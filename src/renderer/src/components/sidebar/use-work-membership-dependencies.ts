import { useCallback, useMemo, useState } from 'react'
import { useAppStore } from '@/store'
import { ensureWorktreeHasInitialTerminal } from '@/lib/worktree-activation'
import { buildWorkAgentStartup } from './work-agent-startup'
import type { Repo, Worktree } from '../../../../shared/types'
import type { WorkMembershipDependencies, WorkProjectProgress } from './work-member-worktrees'

/**
 * Binds the store's worktree actions to the Work membership loop and keeps the
 * per-project progress the create/edit panes render. Shared so both panes make
 * worktrees the same way.
 */
export function useWorkMembershipDependencies(
  repos: readonly Repo[],
  worktrees: readonly Worktree[],
  defaultBranchByRepoId: ReadonlyMap<string, string | null>
): {
  membership: WorkMembershipDependencies
  progressByProjectId: ReadonlyMap<string, WorkProjectProgress>
  resetProgress: () => void
} {
  const createWorktree = useAppStore((s) => s.createWorktree)
  const updateWorktreeMeta = useAppStore((s) => s.updateWorktreeMeta)
  const settings = useAppStore((s) => s.settings)
  const [progressByProjectId, setProgress] = useState<ReadonlyMap<string, WorkProjectProgress>>(
    () => new Map()
  )

  const resetProgress = useCallback(() => setProgress(new Map()), [])

  const membership = useMemo<WorkMembershipDependencies>(
    () => ({
      repos,
      worktrees,
      defaultBranchByRepoId,
      createWorktree: async (projectId, branchName, baseBranch) => {
        // Why: the base is the one the name was built from; when unknown the runtime picks.
        // The override skips the user's branch prefix — a Work branch is the Work's, not the person's.
        // Why: the Work is a set of sessions, not directories — each member starts the
        // default agent so the user (or the PM) can dispatch to it right away.
        const agentStartup = buildWorkAgentStartup(settings)
        const result = await createWorktree(
          projectId,
          branchName,
          baseBranch ?? undefined,
          'inherit',
          undefined,
          'sidebar',
          undefined,
          undefined,
          undefined,
          undefined,
          agentStartup?.agent,
          undefined,
          branchName,
          undefined,
          undefined,
          undefined,
          agentStartup?.startup
        )
        // Why: createWorktree only records the startup; a terminal must be seeded to run it.
        // Background (no activation) — the user lands in the Work's folder, not in a member.
        if (agentStartup && result.startupTerminal?.spawned !== true) {
          ensureWorktreeHasInitialTerminal(
            useAppStore.getState(),
            result.worktree.id,
            agentStartup.startup,
            result.setup,
            undefined,
            result.defaultTabs,
            { activateCreatedTabs: false }
          )
        }
        return result.worktree
      },
      bindWorktreeToWork: async (worktreeId, groupId) => {
        await updateWorktreeMeta(worktreeId, { projectGroupId: groupId })
      },
      onProjectProgress: (projectId, status) => {
        setProgress((current) => new Map(current).set(projectId, status))
      }
    }),
    [createWorktree, defaultBranchByRepoId, repos, settings, updateWorktreeMeta, worktrees]
  )

  return { membership, progressByProjectId, resetProgress }
}
