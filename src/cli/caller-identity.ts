import type { FolderWorkspace } from '../shared/types'
import type {
  RuntimeTerminalListResult,
  RuntimeTerminalShow,
  RuntimeWorktreeListResult
} from '../shared/runtime-types'
import { isPathInsideOrEqual } from '../shared/cross-platform-path'
import { parsePaneKey } from '../shared/stable-pane-id'
import {
  resolveClaudeSessionLink,
  type ClaudeSessionLinkSource
} from '../shared/claude-session-link'
import {
  inspectCallerEnvTrust,
  realCallerProcessProbe,
  type CallerProcessProbe,
  type ClaudeSessionRecord
} from './caller-process-ancestry'
import { RuntimeClientError, type RuntimeClient } from './runtime-client'

export const UNTRUSTED_CALLER_IDENTITY = 'untrusted_caller_identity'

/**
 * Where the caller identity came from: its own env; under a Claude Code daemon,
 * the env of the claude that handed the session over (`claude-session-link`);
 * or, failing that, the Claude Code session's cwd (`claude-session`).
 */
export type CallerIdentitySource = 'env' | 'claude-session-link' | 'claude-session'

/** The daemon hand-off a `claude-session-link` identity was read through. */
export type CallerSessionLink = {
  hostedPid: number
  sessionId: string
  jobId: string
  handoffPid: number
}

export type CallerIdentity = {
  source: CallerIdentitySource
  terminalHandle: string | null
  paneKey: string | null
  tabId: string | null
  worktreeId: string | null
  /** `folder:<id>` or `worktree:<id>`, as ORCA_WORKSPACE_ID carries it. */
  workspaceId: string | null
  /** Only document-folder terminals carry a Work id directly (ORCA_PROJECT_GROUP_ID). */
  projectGroupId: string | null
  /** The Claude Code session the identity was derived from (claude-session* only). */
  claudeSession: ClaudeSessionRecord | null
  /** The hand-off followed for a claude-session-link identity. */
  sessionLink: CallerSessionLink | null
  /** What the rejected env claimed, so diagnostics can show the inherited identity. */
  rejectedEnv: { terminalHandle: string | null; paneKey: string | null } | null
}

export type CallerIdentityOptions = {
  env?: NodeJS.ProcessEnv
  probe?: CallerProcessProbe
  /** The flag that names the identity explicitly, quoted in the failure message. */
  explicitFlagHint?: string
  /** A full remedy sentence for commands with no explicit identity flag. */
  remedy?: string
}

function envValue(env: NodeJS.ProcessEnv, name: string): string | null {
  const value = env[name]?.trim()
  return value ? value : null
}

/** The ORCA_* identity exactly as this process's env states it. */
export function readEnvCallerIdentity(env: NodeJS.ProcessEnv = process.env): CallerIdentity {
  return {
    source: 'env',
    terminalHandle: envValue(env, 'ORCA_TERMINAL_HANDLE'),
    paneKey: envValue(env, 'ORCA_PANE_KEY'),
    tabId: envValue(env, 'ORCA_TAB_ID'),
    worktreeId: envValue(env, 'ORCA_WORKTREE_ID'),
    workspaceId: envValue(env, 'ORCA_WORKSPACE_ID'),
    projectGroupId: envValue(env, 'ORCA_PROJECT_GROUP_ID'),
    claudeSession: null,
    sessionLink: null,
    rejectedEnv: null
  }
}

function hasAnyIdentity(identity: CallerIdentity): boolean {
  return Boolean(
    identity.terminalHandle ||
    identity.paneKey ||
    identity.tabId ||
    identity.worktreeId ||
    identity.workspaceId ||
    identity.projectGroupId
  )
}

/**
 * Synchronous variant for call sites that only attach optional context: the env
 * identity when it can be believed, otherwise an empty identity (never a guess).
 */
export function readTrustedEnvCallerIdentity(
  options: Pick<CallerIdentityOptions, 'env' | 'probe'> = {}
): CallerIdentity {
  const envIdentity = readEnvCallerIdentity(options.env)
  if (!hasAnyIdentity(envIdentity)) {
    return envIdentity
  }
  const trust = inspectCallerEnvTrust(options.probe ?? realCallerProcessProbe)
  if (trust.trusted) {
    return envIdentity
  }
  return {
    ...readEnvCallerIdentity({}),
    rejectedEnv: { terminalHandle: envIdentity.terminalHandle, paneKey: envIdentity.paneKey }
  }
}

const sessionResolutionCache = new WeakMap<object, Promise<CallerIdentity>>()

/**
 * Who is calling: the env's ORCA_* identity, unless the caller runs under a
 * Claude Code daemon (whose env belongs to the terminal that started it). Then
 * the identity comes from the claude that handed the session to the daemon, or
 * else is re-derived from the Claude session's cwd; resolution fails with
 * `untrusted_caller_identity` rather than guess.
 */
export async function resolveCallerIdentity(
  client: RuntimeClient,
  options: CallerIdentityOptions = {}
): Promise<CallerIdentity> {
  const envIdentity = readEnvCallerIdentity(options.env)
  if (!hasAnyIdentity(envIdentity)) {
    return envIdentity
  }
  const probe = options.probe ?? realCallerProcessProbe
  const trust = inspectCallerEnvTrust(probe)
  if (trust.trusted) {
    return envIdentity
  }
  const rejectedEnv = { terminalHandle: envIdentity.terminalHandle, paneKey: envIdentity.paneKey }
  const fail = (reason: string): never => {
    throw untrustedCallerIdentityError(reason, trust.daemonProcess.pid, rejectedEnv, options)
  }
  const session = trust.claudeSession
  if (!session) {
    return fail('No Claude Code session file names the session this command runs in.')
  }
  // Why: resolution costs several RPCs; one CLI invocation may ask for identity more than once.
  const cacheKey = client as object
  const cached = sessionResolutionCache.get(cacheKey)
  if (cached) {
    return await cached
  }
  const pending = resolveDaemonHostedIdentity(
    client,
    session,
    probe.sessionLinkSource,
    rejectedEnv,
    fail
  )
  sessionResolutionCache.set(cacheKey, pending)
  try {
    return await pending
  } catch (err) {
    sessionResolutionCache.delete(cacheKey)
    throw err
  }
}

async function resolveDaemonHostedIdentity(
  client: RuntimeClient,
  session: ClaudeSessionRecord,
  linkSource: ClaudeSessionLinkSource | undefined,
  rejectedEnv: CallerIdentity['rejectedEnv'],
  fail: (reason: string) => never
): Promise<CallerIdentity> {
  if (linkSource) {
    const link = await resolveClaudeSessionLink(linkSource, { pid: session.pid })
    if (link.ok) {
      return {
        source: 'claude-session-link',
        ...link.identity,
        claudeSession: session,
        sessionLink: {
          hostedPid: link.hostedPid,
          sessionId: link.sessionId,
          jobId: link.jobId,
          handoffPid: link.handoffPid
        },
        rejectedEnv
      }
    }
  }
  return await resolveIdentityFromClaudeSession(client, session, rejectedEnv, fail)
}

type WorkspaceCandidate = {
  worktreeId: string
  workspaceId: string
  path: string
  projectGroupId: string | null
}

async function listFolderWorkspaces(client: RuntimeClient): Promise<FolderWorkspace[]> {
  try {
    const response = await client.call<{ folderWorkspaces: FolderWorkspace[] }>(
      'folderWorkspace.list'
    )
    return response.result.folderWorkspaces ?? []
  } catch {
    // Why: older runtimes have no folder workspaces; git worktrees still resolve.
    return []
  }
}

async function findSessionWorkspace(
  client: RuntimeClient,
  cwd: string,
  fail: (reason: string) => never
): Promise<WorkspaceCandidate> {
  const [folders, worktrees] = await Promise.all([
    listFolderWorkspaces(client),
    client.call<RuntimeWorktreeListResult>('worktree.list', { limit: 10_000 })
  ])
  const candidates: WorkspaceCandidate[] = [
    ...folders.map((folder) => ({
      worktreeId: `folder:${folder.id}`,
      workspaceId: `folder:${folder.id}`,
      path: folder.folderPath,
      projectGroupId: folder.projectGroupId ?? null
    })),
    ...worktrees.result.worktrees.map((worktree) => ({
      worktreeId: worktree.id,
      workspaceId: `worktree:${worktree.id}`,
      path: worktree.path,
      projectGroupId: null
    }))
  ].filter((candidate) => candidate.path && isPathInsideOrEqual(candidate.path, cwd))
  if (candidates.length === 0) {
    return fail(`No Orca worktree or document folder contains the session directory ${cwd}.`)
  }
  // Why: a document folder nested in a git checkout is the narrower, intended workspace.
  const longest = Math.max(...candidates.map((candidate) => candidate.path.length))
  const nearest = candidates.filter((candidate) => candidate.path.length === longest)
  const distinct = new Set(nearest.map((candidate) => candidate.worktreeId))
  if (distinct.size !== 1) {
    return fail(
      `More than one Orca workspace owns the session directory ${cwd}: ${[...distinct].join(', ')}.`
    )
  }
  return nearest[0]
}

async function resolveIdentityFromClaudeSession(
  client: RuntimeClient,
  session: ClaudeSessionRecord,
  rejectedEnv: CallerIdentity['rejectedEnv'],
  fail: (reason: string) => never
): Promise<CallerIdentity> {
  if (client.isRemote) {
    return fail('The runtime is remote, so the local session directory cannot be matched.')
  }
  const workspace = await findSessionWorkspace(client, session.cwd, fail)
  const listed = await client.call<RuntimeTerminalListResult>('terminal.list', { limit: 10_000 })
  const terminals = listed.result.terminals.filter(
    (terminal) => terminal.worktreeId === workspace.worktreeId && terminal.sleeping !== true
  )
  const running = await Promise.all(
    terminals.map(async (terminal) => {
      const response = await client.call<{ isRunningAgent: boolean }>('terminal.isRunningAgent', {
        terminal: terminal.handle
      })
      return response.result.isRunningAgent ? terminal.handle : null
    })
  )
  const agentHandles = running.filter((handle): handle is string => handle !== null)
  if (agentHandles.length !== 1) {
    return fail(
      agentHandles.length === 0
        ? `No terminal running an agent was found in ${workspace.worktreeId}.`
        : `${agentHandles.length} terminals run an agent in ${workspace.worktreeId} (${agentHandles.join(', ')}); refusing to guess.`
    )
  }
  const shown = await client.call<{ terminal: RuntimeTerminalShow }>('terminal.show', {
    terminal: agentHandles[0]
  })
  const terminal = shown.result.terminal
  const candidatePaneKey = `${terminal.tabId}:${terminal.leafId}`
  const paneKey = parsePaneKey(candidatePaneKey) ? candidatePaneKey : null
  return {
    source: 'claude-session',
    terminalHandle: terminal.handle,
    paneKey,
    tabId: paneKey ? terminal.tabId : null,
    worktreeId: workspace.worktreeId,
    workspaceId: workspace.workspaceId,
    projectGroupId: workspace.projectGroupId,
    claudeSession: session,
    sessionLink: null,
    rejectedEnv
  }
}

function untrustedCallerIdentityError(
  reason: string,
  daemonPid: number,
  rejectedEnv: CallerIdentity['rejectedEnv'],
  options: Pick<CallerIdentityOptions, 'explicitFlagHint' | 'remedy'>
): RuntimeClientError {
  const inherited = rejectedEnv?.terminalHandle ? ` (${rejectedEnv.terminalHandle})` : ''
  const remedy =
    options.remedy ??
    `Pass ${options.explicitFlagHint ?? '--from <terminal-handle>'} explicitly; ` +
      '`orca terminal list` shows the handles.'
  return new RuntimeClientError(
    UNTRUSTED_CALLER_IDENTITY,
    `This command runs in a Claude Code background session hosted by the Claude Code daemon ` +
      `(pid ${daemonPid}). Its ORCA_* variables belong to the terminal that started the daemon${inherited}, ` +
      `not necessarily to this session. ${reason} ${remedy}`
  )
}
