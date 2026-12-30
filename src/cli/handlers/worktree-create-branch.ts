import type { RuntimeWorktreeCreateResult } from '../../shared/runtime-types'
import { getOptionalStringFlag, getRequiredStringFlag } from '../flags'
import { RuntimeClientError } from '../runtime-client'

export type WorktreeCreateBranchRequest = {
  name: string
  branchNameOverride?: string
  exactBranchName?: true
}

/** `--branch` is the git branch, kept as given; `--name` (default: the branch) still names the folder. */
export function getWorktreeCreateBranchRequest(
  flags: Map<string, string | boolean>
): WorktreeCreateBranchRequest {
  if (!flags.has('branch')) {
    return { name: getRequiredStringFlag(flags, 'name') }
  }
  const branch = getRequiredStringFlag(flags, 'branch')
  return {
    name: getOptionalStringFlag(flags, 'name') ?? branch,
    branchNameOverride: branch,
    exactBranchName: true
  }
}

/** Runtimes from before `exactBranchName` ignore it and may suffix the branch; say so instead of hiding it. */
export function assertCreatedBranchMatches(
  request: WorktreeCreateBranchRequest,
  result: RuntimeWorktreeCreateResult
): void {
  if (!request.exactBranchName) {
    return
  }
  const { worktree } = result
  const created = worktree.branch.replace(/^refs\/heads\//, '')
  if (created === request.branchNameOverride) {
    return
  }
  throw new RuntimeClientError(
    'branch_name_mismatch',
    `Orca created branch "${created}" instead of "${request.branchNameOverride}" at ${worktree.path} (id:${worktree.id}); this Orca runtime predates --branch. Do not retry: rename the branch with \`git branch -m\` in that worktree, or remove it with \`orca worktree rm --worktree id:${worktree.id}\`.`
  )
}
