import type { FolderWorkspace } from '../../shared/types'
import type { RuntimeTerminalShow, RuntimeWorktreeRecord } from '../../shared/runtime-types'
import { parsePaneKey } from '../../shared/stable-pane-id'
import {
  resolveCallerIdentity,
  type CallerIdentity,
  type CallerIdentitySource,
  type CallerSessionLink
} from '../caller-identity'
import type { CommandHandler } from '../dispatch'
import { getOptionalStringFlag } from '../flags'
import { printResult } from '../format'
import type { RuntimeClient, RuntimeRpcSuccess } from '../runtime-client'

export type TerminalWhoami = {
  handle: string | null
  paneKey: string | null
  worktreeId: string | null
  workId: string | null
  /**
   * env: this process's ORCA_* vars; claude-session-link: under a Claude Code daemon, the env of the
   * claude that handed the session over; claude-session: re-derived from the session cwd; explicit: --terminal.
   */
  source: CallerIdentitySource | 'explicit'
  claudeSession: { pid: number; sessionId: string; cwd: string } | null
  sessionLink: CallerSessionLink | null
  /** The identity the env claimed when it was rejected (inherited from another terminal). */
  rejectedEnv: { terminalHandle: string | null; paneKey: string | null } | null
}

async function describeExplicitTerminal(
  client: RuntimeClient,
  handle: string
): Promise<CallerIdentity> {
  const shown = await client.call<{ terminal: RuntimeTerminalShow }>('terminal.show', {
    terminal: handle
  })
  const terminal = shown.result.terminal
  const paneKey = `${terminal.tabId}:${terminal.leafId}`
  return {
    source: 'env',
    terminalHandle: terminal.handle,
    paneKey: parsePaneKey(paneKey) ? paneKey : null,
    tabId: terminal.tabId,
    worktreeId: terminal.worktreeId,
    workspaceId: null,
    projectGroupId: null,
    claudeSession: null,
    sessionLink: null,
    rejectedEnv: null
  }
}

/** The Work of the identity's own workspace — never the cwd's, which may be another worktree. */
async function resolveIdentityWorkId(
  client: RuntimeClient,
  identity: CallerIdentity
): Promise<string | null> {
  if (identity.projectGroupId) {
    return identity.projectGroupId
  }
  const worktreeId = identity.worktreeId
  if (!worktreeId) {
    return null
  }
  try {
    if (worktreeId.startsWith('folder:')) {
      const folderId = worktreeId.slice('folder:'.length)
      const folders = await client.call<{ folderWorkspaces: FolderWorkspace[] }>(
        'folderWorkspace.list'
      )
      return (
        folders.result.folderWorkspaces.find((folder) => folder.id === folderId)?.projectGroupId ??
        null
      )
    }
    const shown = await client.call<{ worktree: RuntimeWorktreeRecord }>('worktree.show', {
      worktree: `id:${worktreeId}`
    })
    return shown.result.worktree.projectGroupId ?? null
  } catch {
    // Why: whoami reports identity; a stale worktree id just means no known Work.
    return null
  }
}

export function formatTerminalWhoami(result: TerminalWhoami): string {
  const lines = [
    `handle: ${result.handle ?? '(none)'}`,
    `paneKey: ${result.paneKey ?? '(none)'}`,
    `worktreeId: ${result.worktreeId ?? '(none)'}`,
    `workId: ${result.workId ?? '(none)'}`,
    `source: ${result.source}`
  ]
  if (result.claudeSession) {
    lines.push(
      `claudeSession: ${result.claudeSession.sessionId} (pid ${result.claudeSession.pid}, cwd ${result.claudeSession.cwd})`
    )
  }
  if (result.sessionLink) {
    lines.push(
      `sessionLink: daemon job ${result.sessionLink.jobId} (pid ${result.sessionLink.hostedPid}) handed off by pid ${result.sessionLink.handoffPid}`
    )
  }
  if (result.rejectedEnv?.terminalHandle) {
    lines.push(`ignored inherited ORCA_TERMINAL_HANDLE: ${result.rejectedEnv.terminalHandle}`)
  }
  return lines.join('\n')
}

export const terminalWhoamiHandler: CommandHandler = async ({ flags, client, json }) => {
  const explicit = getOptionalStringFlag(flags, 'terminal')
  const identity = explicit
    ? await describeExplicitTerminal(client, explicit)
    : await resolveCallerIdentity(client, { explicitFlagHint: '--terminal <handle>' })
  const whoami: TerminalWhoami = {
    handle: identity.terminalHandle,
    paneKey: identity.paneKey,
    worktreeId: identity.worktreeId,
    workId: await resolveIdentityWorkId(client, identity),
    source: explicit ? 'explicit' : identity.source,
    claudeSession: identity.claudeSession,
    sessionLink: identity.sessionLink,
    rejectedEnv: identity.rejectedEnv
  }
  const response: RuntimeRpcSuccess<TerminalWhoami> = {
    id: 'local',
    ok: true,
    result: whoami,
    _meta: { runtimeId: 'local' }
  }
  printResult(response, json, formatTerminalWhoami)
}
