import type { RuntimeWorktreeRecord } from '../../shared/runtime-types'
import { resolveCallerIdentity, type CallerIdentity } from '../caller-identity'
import { getOptionalStringFlag } from '../flags'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { resolveCurrentWorktreeSelector } from '../selectors'

export const WORK_GROUP_ID_ENV = 'ORCA_PROJECT_GROUP_ID'
/** Set on every Orca worktree terminal; its worktree's live membership names the Work. */
export const WORK_WORKTREE_ID_ENV = 'ORCA_WORKTREE_ID'

/**
 * Which Work a command targets: `--group`, then the document-folder terminal's
 * ORCA_PROJECT_GROUP_ID, then the membership of the worktree the session runs
 * in (ORCA_WORKTREE_ID, else the worktree enclosing cwd). The worktree paths
 * read membership live, so a re-bound worktree never names a stale Work and a
 * member-worktree session needs no per-session setup. Under a Claude Code
 * daemon the env is replaced by the session hand-off identity, else the session cwd.
 */
export async function resolveWorkGroupId(
  flags: Map<string, string | boolean>,
  cwd: string,
  client: RuntimeClient
): Promise<string> {
  const explicit = getOptionalStringFlag(flags, 'group')
  if (explicit) {
    return explicit
  }
  const identity = await resolveCallerIdentity(client, { explicitFlagHint: '--group <groupId>' })
  if (identity.projectGroupId) {
    return identity.projectGroupId
  }
  const fromWorktree = await resolveWorkGroupIdFromWorktreeContext(cwd, client, identity)
  if (fromWorktree) {
    return fromWorktree
  }
  throw new RuntimeClientError(
    'invalid_argument',
    `Pass --group <groupId>, or run inside a Work document-folder terminal (${WORK_GROUP_ID_ENV}) or a Work member worktree.`
  )
}

/** The Work of the worktree this session runs in, or null when there is none. */
export async function resolveWorkGroupIdFromWorktreeContext(
  cwd: string,
  client: RuntimeClient,
  knownIdentity?: CallerIdentity
): Promise<string | null> {
  const membershipOf = async (selector: string): Promise<string | null> => {
    const shown = await client.call<{ worktree: RuntimeWorktreeRecord }>('worktree.show', {
      worktree: selector
    })
    return shown.result.worktree.projectGroupId ?? null
  }
  const identity = knownIdentity ?? (await resolveCallerIdentity(client))
  const worktreeId = identity.worktreeId
  if (worktreeId) {
    try {
      const groupId = await membershipOf(`id:${worktreeId}`)
      if (groupId) {
        return groupId
      }
    } catch {
      // Why: a stale env id (recreated worktree, different runtime) must not block the cwd fallback.
    }
  }
  if (identity.source !== 'env') {
    // Why: a PM's shell often sits in a worker's worktree; the session's own workspace already decided.
    return null
  }
  try {
    return await membershipOf(await resolveCurrentWorktreeSelector(cwd, client))
  } catch {
    // Why: cwd outside any managed worktree (or a remote runtime, where cwd is
    // client-side) just means there is no worktree context here.
    return null
  }
}
