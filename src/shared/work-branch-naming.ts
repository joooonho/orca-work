import type { Repo, Worktree } from './types'

/**
 * A Work's member worktrees are named `<base branch>-<n>` per repo (`master-2`,
 * `main-3`) — the same shape Orca gives any extra worktree off a branch, so the
 * sidebar reads uniformly. Which Work owns one is `Worktree.projectGroupId`, not
 * the name. The base is resolved here so the form preview matches what gets created,
 * and `orca work create` names members the way the screen does.
 */

const FALLBACK_BASE = 'work'

/** `refs/heads/master` → `master`, `origin/main` → `main`; any remaining `/` becomes `-` (git refuses `master/x` next to `master`). */
export function shortBranchName(ref: string): string {
  return ref
    .trim()
    .replace(/^refs\/heads\//, '')
    .replace(/^refs\/remotes\/[^/]+\//, '')
    .replace(/^origin\//, '')
    .replace(/\//g, '-')
}

/**
 * The repo's configured base, else its default branch (`origin/HEAD` — asked of
 * the main process, since the renderer cannot run git), else the branch its main
 * checkout is on, else unknown. The main-checkout fallback is last on purpose: it
 * is whatever the user happens to have checked out, not the repo's trunk.
 */
export function resolveWorkBaseBranch(
  repo: Pick<Repo, 'worktreeBaseRef'>,
  repoWorktrees: readonly Worktree[],
  defaultBranch: string | null | undefined
): string | null {
  const configured = repo.worktreeBaseRef?.trim()
  if (configured) {
    return configured
  }
  const trunk = defaultBranch?.trim()
  if (trunk) {
    return trunk
  }
  const main = repoWorktrees.find((worktree) => worktree.isMainWorktree)
  const branch = main?.branch?.trim()
  return branch ? branch : null
}

export function normalizeWorkBranchName(branch: string): string {
  return branch.replace(/^refs\/heads\//, '')
}

/** Last path segment; Orca names a worktree's directory after its branch, so it outlives a branch rename. */
function worktreeDirectoryName(path: string | undefined): string {
  const segments = (path ?? '').split(/[\\/]/).filter(Boolean)
  return segments.at(-1) ?? ''
}

/**
 * `<base>-<n>` with the smallest `n ≥ 2` no worktree of this repo already uses —
 * as its branch or as its directory name; the bare base is skipped because the
 * main checkout holds it. An unknown base yields `work`, `work-2`, …
 *
 * Why directories too: a worktree created as `master-2` keeps that directory after
 * its branch is renamed, and the stale `master-2` branch stays behind; naming a new
 * one `master-2` then collides in git and the retry policy yields `master-2-2`.
 */
export function pickAvailableWorkBranchName(
  baseBranch: string | null,
  repoWorktrees: readonly Worktree[]
): string {
  const prefix = baseBranch ? shortBranchName(baseBranch) || FALLBACK_BASE : FALLBACK_BASE
  const taken = new Set<string>()
  for (const worktree of repoWorktrees) {
    taken.add(normalizeWorkBranchName(worktree.branch))
    taken.add(worktreeDirectoryName(worktree.path))
  }
  if (!baseBranch && !taken.has(prefix)) {
    return prefix
  }
  for (let suffix = 2; ; suffix += 1) {
    const name = `${prefix}-${suffix}`
    if (!taken.has(name)) {
      return name
    }
  }
}

/** The branch a project's member worktree gets, and the base it is created from. */
export function resolveWorkMemberBranchName(args: {
  repo: Pick<Repo, 'worktreeBaseRef'> | undefined
  repoWorktrees: readonly Worktree[]
  defaultBranch: string | null | undefined
}): { branchName: string; baseBranch: string | null } {
  const baseBranch = args.repo
    ? resolveWorkBaseBranch(args.repo, args.repoWorktrees, args.defaultBranch)
    : null
  return {
    branchName: pickAvailableWorkBranchName(baseBranch, args.repoWorktrees),
    baseBranch
  }
}

/** Preview names for the checked projects, keyed by project id; what the form shows beside each row. */
export function previewWorkBranchNames(args: {
  repos: readonly Repo[]
  worktrees: readonly Worktree[]
  projectIds: Iterable<string>
  defaultBranchByRepoId: ReadonlyMap<string, string | null>
}): Map<string, string> {
  const preview = new Map<string, string>()
  for (const projectId of args.projectIds) {
    const repo = args.repos.find((candidate) => candidate.id === projectId)
    const repoWorktrees = args.worktrees.filter((worktree) => worktree.repoId === projectId)
    preview.set(
      projectId,
      resolveWorkMemberBranchName({
        repo,
        repoWorktrees,
        defaultBranch: args.defaultBranchByRepoId.get(projectId)
      }).branchName
    )
  }
  return preview
}
