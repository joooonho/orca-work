export const WORKTREE_CREATE_MAX_SUFFIX_ATTEMPTS = 100

export function getWorktreeCreateCandidate(value: string, suffix: number): string {
  return suffix === 1 ? value : `${value}-${suffix}`
}

export function getBranchNameOverrideCandidate(
  branchNameOverride: string | undefined,
  suffix: number,
  exactBranchName = false
): string | undefined {
  if (!branchNameOverride) {
    return undefined
  }
  // Why: an exact branch keeps its name while only the worktree folder takes a suffix.
  return exactBranchName
    ? branchNameOverride
    : getWorktreeCreateCandidate(branchNameOverride, suffix)
}

/** Why an exact branch name cannot be created; the caller asked for that name and no other. */
export function exactBranchNameTaken(
  branchName: string,
  takenBy: 'local' | 'remote' | { pullRequest: number }
): Error {
  const where =
    takenBy === 'local'
      ? 'already exists locally'
      : takenBy === 'remote'
        ? 'already exists on a remote'
        : `is already used by GitHub PR #${takenBy.pullRequest}`
  return new Error(
    `Branch "${branchName}" ${where}. An exact branch name is never reused or renamed; pick another branch name.`
  )
}
