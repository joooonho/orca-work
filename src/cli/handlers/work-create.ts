import { isAbsolute, resolve } from 'node:path'
import { isFolderRepo } from '../../shared/repo-kind'
import type {
  RuntimeWorktreeCreateResult,
  RuntimeWorktreeListResult,
  RuntimeWorktreeRecord
} from '../../shared/runtime-types'
import type { Repo } from '../../shared/types'
import { resolveWorkMemberBranchName } from '../../shared/work-branch-naming'
import type { WorkCreateRequest, WorkCreateResult } from '../../shared/work-create-types'
import { isWorkStatus, WORK_STATUS_IDS } from '../../shared/work-status'
import type { CommandHandler } from '../dispatch'
import { getOptionalStringFlag, getRepeatedStringFlag, getRequiredStringFlag } from '../flags'
import { printResult } from '../format'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'

// Why: naming must see every worktree of the repo, past `worktree.list`'s default cap of 200.
const REPO_WORKTREE_LIST_LIMIT = 5000

export type WorkCreateProjectResult = {
  projectId: string
  displayName: string
  branch: string
  ok: boolean
  /** Set once the worktree exists, even when binding it to the Work then failed. */
  worktreeId?: string
  path?: string
  reason?: 'worktree_create_failed' | 'bind_failed'
  error?: string
}

export type WorkCreateCliResult = WorkCreateResult & { projects: WorkCreateProjectResult[] }

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** `~` is left for the runtime host to expand; a relative path means the caller's cwd. */
function resolveCliPath(value: string, cwd: string, remote: boolean): string {
  const trimmed = value.trim()
  if (remote || trimmed.startsWith('~') || isAbsolute(trimmed)) {
    return trimmed
  }
  return resolve(cwd, trimmed)
}

async function resolveProjects(client: RuntimeClient, selectors: string[]): Promise<Repo[]> {
  const repos: Repo[] = []
  for (const selector of selectors) {
    let repo: Repo
    try {
      repo = (await client.call<{ repo: Repo }>('repo.show', { repo: selector })).result.repo
    } catch (error) {
      if (
        error instanceof RuntimeClientError &&
        (error.code === 'repo_not_found' || error.code === 'selector_ambiguous')
      ) {
        throw new RuntimeClientError(
          error.code,
          `--project ${selector} does not name exactly one project (${error.code}). Run \`orca repo list --json\`.`
        )
      }
      throw error
    }
    if (isFolderRepo(repo)) {
      throw new RuntimeClientError(
        'invalid_argument',
        `--project ${selector} is a folder project; a Work's members are git worktrees.`
      )
    }
    if (!repos.some((entry) => entry.id === repo.id)) {
      repos.push(repo)
    }
  }
  return repos
}

async function defaultBranchOf(client: RuntimeClient, repo: Repo): Promise<string | null> {
  try {
    const { result } = await client.call<{ defaultBaseRef: string | null }>('repo.baseRefDefault', {
      repo: `id:${repo.id}`
    })
    // Why: the screen asks for the branch name, which main derives by stripping `origin/`.
    return result.defaultBaseRef?.replace(/^origin\//, '') ?? null
  } catch {
    return null
  }
}

/** The screen's member step (`attachProjectsToWork`): a fresh `<base>-<n>` worktree, then bind it. */
async function addMemberWorktree(
  client: RuntimeClient,
  groupId: string,
  repo: Repo
): Promise<WorkCreateProjectResult> {
  const project = { projectId: repo.id, displayName: repo.displayName }
  let branch = ''
  let worktree: RuntimeWorktreeRecord
  try {
    const [listed, defaultBranch] = await Promise.all([
      client.call<RuntimeWorktreeListResult>('worktree.list', {
        repo: `id:${repo.id}`,
        limit: REPO_WORKTREE_LIST_LIMIT
      }),
      defaultBranchOf(client, repo)
    ])
    const named = resolveWorkMemberBranchName({
      repo,
      repoWorktrees: listed.result.worktrees,
      defaultBranch
    })
    branch = named.branchName
    const created = await client.call<RuntimeWorktreeCreateResult>('worktree.create', {
      repo: `id:${repo.id}`,
      name: branch,
      ...(named.baseBranch ? { baseBranch: named.baseBranch } : {}),
      // Why: as on the screen, a Work branch is the Work's, so the user's branch prefix is skipped.
      branchNameOverride: branch
    })
    worktree = created.result.worktree
  } catch (error) {
    return {
      ...project,
      branch,
      ok: false,
      reason: 'worktree_create_failed',
      error: errorMessage(error)
    }
  }
  const made = { ...project, branch, worktreeId: worktree.id, path: worktree.path }
  try {
    await client.call('worktree.set', { worktree: `id:${worktree.id}`, projectGroupId: groupId })
  } catch (error) {
    return { ...made, ok: false, reason: 'bind_failed', error: errorMessage(error) }
  }
  return { ...made, ok: true }
}

const PM_GUIDE_LABELS = {
  written: 'written (CLAUDE.md)',
  exists: 'kept the CLAUDE.md already there',
  skipped: 'skipped (--no-pm-guide)'
} as const

function folderOrigin(result: WorkCreateResult): string {
  if (result.folderFromRule) {
    return result.renamed ? 'folder rule; the name was taken, so " (n)" was added' : 'folder rule'
  }
  return result.folderCreated ? 'created' : 'existing folder'
}

export function formatWorkCreate(result: WorkCreateCliResult): string {
  const { group } = result
  const lines = [`Created Work ${group.name} (${group.id})`]
  lines.push(`Document folder: ${result.folderPath} (${folderOrigin(result)})`)
  lines.push(`PM guide: ${PM_GUIDE_LABELS[result.pmGuide]}`)
  if (group.status) {
    lines.push(`Status: ${group.status}`)
  }
  if (group.startDate || group.dueDate) {
    lines.push(`Schedule: ${group.startDate ?? '…'} → ${group.dueDate ?? '…'}`)
  }
  if (result.projects.length > 0) {
    lines.push(`Projects (${result.projects.length}):`)
    for (const project of result.projects) {
      lines.push(
        project.ok
          ? `  - ${project.displayName}: ${project.branch}  ${project.path}  id:${project.worktreeId}`
          : `  - ${project.displayName}: FAILED ${project.reason} (${project.branch || 'no branch'}): ${project.error}`
      )
    }
  }
  lines.push(`Next: orca work show --group ${group.id}`)
  return lines.join('\n')
}

export const workCreateCommand: CommandHandler = async ({ flags, client, cwd, json }) => {
  const status = getOptionalStringFlag(flags, 'status')
  if (status !== undefined && !isWorkStatus(status)) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Unknown status "${status}". Use one of: ${WORK_STATUS_IDS.join(', ')}.`
    )
  }
  const remote = client.isRemote
  const folder = getOptionalStringFlag(flags, 'folder')
  const request: WorkCreateRequest = {
    name: getRequiredStringFlag(flags, 'name'),
    ...(folder ? { folderPath: resolveCliPath(folder, cwd, remote) } : {}),
    referenceFolderPaths: getRepeatedStringFlag(flags, 'reference').map((path) =>
      resolveCliPath(path, cwd, remote)
    ),
    startDate: getOptionalStringFlag(flags, 'start'),
    dueDate: getOptionalStringFlag(flags, 'due'),
    color: getOptionalStringFlag(flags, 'color'),
    ...(status ? { status } : {}),
    pmGuide: flags.get('no-pm-guide') !== true
  }
  // Why first: a mistyped --project must fail before a Work exists, not after.
  const repos = await resolveProjects(client, getRepeatedStringFlag(flags, 'project'))
  const created = await client.call<WorkCreateResult>('work.create', request)
  const projects: WorkCreateProjectResult[] = []
  // Why here, not in work.create: a big repo's worktree can outlive the socket's 30 s idle limit (24 §3-2).
  for (const repo of repos) {
    projects.push(await addMemberWorktree(client, created.result.group.id, repo))
  }
  printResult({ ...created, result: { ...created.result, projects } }, json, formatWorkCreate)
}
