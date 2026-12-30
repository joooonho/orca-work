/**
 * Finds the Orca pane a Claude Code daemon session really belongs to.
 *
 * When a Claude Code session is moved into the Claude Code daemon, the daemon
 * process inherits the ORCA_* env of whichever terminal started the daemon, not
 * of the terminal that still shows the session. The interactive `claude` that
 * handed the session over stays alive in its own pane and keeps that pane's
 * env, so following the hand-off back to it yields the true identity.
 *
 * Claude Code's private on-disk format is the only evidence; every field read
 * is listed under CLAUDE_SESSION_FORMAT in `claude-session-link-source.ts`.
 * Any missing field or unreadable file ends in a failed link, never a throw.
 */

/** One `<config>/sessions/<pid>.json` entry, reduced to the fields the link reads. */
export type ClaudeSessionFile = {
  pid: number
  sessionId: string
  /** `bg` for daemon-hosted sessions, `interactive` for a terminal claude; null when absent. */
  kind: string | null
  /** The daemon job this daemon-hosted process runs. */
  jobId: string | null
  /** The daemon job an interactive process handed its session to. */
  parkedJobId: string | null
  /** Process start time as Claude Code recorded it (same format as `ps -o lstart=`). */
  procStart: string | null
}

/** Swappable so tests never read the real ~/.claude or process table. */
export type ClaudeSessionLinkSource = {
  listSessionFiles: () => Promise<ClaudeSessionFile[]>
  /** The `continuedInSessionId` recorded at the end of that session's transcript, if any. */
  readContinuedIn: (sessionId: string) => Promise<string | null>
  /** Whether the pid is alive and, when `procStart` is given, is the same process. */
  isProcessAlive: (pid: number, procStart: string | null) => Promise<boolean>
  /** The process's ORCA_* env vars, or null when it cannot be read. */
  readProcessOrcaEnv: (pid: number) => Promise<Record<string, string> | null>
}

export type ClaudeSessionLinkIdentity = {
  terminalHandle: string | null
  paneKey: string
  tabId: string | null
  worktreeId: string | null
  workspaceId: string | null
  projectGroupId: string | null
}

export type ClaudeSessionLinkFailure =
  | 'no-session-file'
  | 'not-daemon-hosted'
  | 'missing-fields'
  | 'no-handoff'
  | 'handoff-ended'
  | 'ambiguous-handoff'
  | 'no-orca-env'

export type ClaudeSessionLink =
  | {
      ok: true
      identity: ClaudeSessionLinkIdentity
      /** The daemon-hosted process and the current session id it runs. */
      hostedPid: number
      sessionId: string
      jobId: string
      /** The interactive claude whose env the identity came from. */
      handoffPid: number
    }
  | {
      ok: false
      reason: ClaudeSessionLinkFailure
      /** true: the session file says daemon-hosted; false: says not; null: no evidence either way. */
      daemonHosted: boolean | null
    }

export type ClaudeSessionLinkQuery = { sessionId: string } | { pid: number }

const MAX_CONTINUATION_HOPS = 16

function envValue(env: Record<string, string>, name: string): string | null {
  const value = env[name]?.trim()
  return value ? value : null
}

async function findHostedSessionFile(
  source: ClaudeSessionLinkSource,
  files: ClaudeSessionFile[],
  query: ClaudeSessionLinkQuery
): Promise<ClaudeSessionFile | null> {
  if ('pid' in query) {
    return files.find((file) => file.pid === query.pid) ?? null
  }
  // Why: a session moved more than once leaves a chain of `continued-in` transcripts; only the last one has a live process.
  const seen = new Set<string>()
  let sessionId: string | null = query.sessionId
  while (sessionId && !seen.has(sessionId) && seen.size < MAX_CONTINUATION_HOPS) {
    seen.add(sessionId)
    const current = sessionId
    const file = files.find((entry) => entry.sessionId === current)
    if (file) {
      return file
    }
    sessionId = await source.readContinuedIn(current)
  }
  return null
}

/**
 * The ORCA_* identity of the interactive claude that handed this session to the
 * Claude Code daemon. Fails (never guesses) when the session is not
 * daemon-hosted, the hand-off is missing or ambiguous, or that claude has exited.
 */
export async function resolveClaudeSessionLink(
  source: ClaudeSessionLinkSource,
  query: ClaudeSessionLinkQuery
): Promise<ClaudeSessionLink> {
  try {
    const files = await source.listSessionFiles()
    const hosted = await findHostedSessionFile(source, files, query)
    if (!hosted) {
      return { ok: false, reason: 'no-session-file', daemonHosted: null }
    }
    if (hosted.kind !== 'bg') {
      return hosted.kind === null
        ? { ok: false, reason: 'missing-fields', daemonHosted: null }
        : { ok: false, reason: 'not-daemon-hosted', daemonHosted: false }
    }
    const jobId = hosted.jobId
    if (!jobId) {
      return { ok: false, reason: 'missing-fields', daemonHosted: true }
    }
    // Why: compare jobId to parkedJobId directly; a job keeps its id while /clear changes the session id.
    const handoffs = files.filter(
      (file) => file.parkedJobId === jobId && file.pid !== hosted.pid && file.kind !== 'bg'
    )
    if (handoffs.length === 0) {
      return { ok: false, reason: 'no-handoff', daemonHosted: true }
    }
    const alive = (
      await Promise.all(
        handoffs.map(async (file) =>
          (await source.isProcessAlive(file.pid, file.procStart)) ? file : null
        )
      )
    ).filter((file): file is ClaudeSessionFile => file !== null)
    if (alive.length === 0) {
      return { ok: false, reason: 'handoff-ended', daemonHosted: true }
    }
    if (alive.length > 1) {
      return { ok: false, reason: 'ambiguous-handoff', daemonHosted: true }
    }
    const handoff = alive[0]
    const env = await source.readProcessOrcaEnv(handoff.pid)
    const paneKey = env ? envValue(env, 'ORCA_PANE_KEY') : null
    if (!env || !paneKey) {
      return { ok: false, reason: 'no-orca-env', daemonHosted: true }
    }
    return {
      ok: true,
      identity: {
        terminalHandle: envValue(env, 'ORCA_TERMINAL_HANDLE'),
        paneKey,
        tabId: envValue(env, 'ORCA_TAB_ID'),
        worktreeId: envValue(env, 'ORCA_WORKTREE_ID'),
        workspaceId: envValue(env, 'ORCA_WORKSPACE_ID'),
        projectGroupId: envValue(env, 'ORCA_PROJECT_GROUP_ID')
      },
      hostedPid: hosted.pid,
      sessionId: hosted.sessionId,
      jobId,
      handoffPid: handoff.pid
    }
  } catch {
    // Why: the format is Claude Code's private one; a surprise there must degrade to the cwd fallback, not break callers.
    return { ok: false, reason: 'no-session-file', daemonHosted: null }
  }
}

/**
 * A digest of only the fields a link reads. Claude Code rewrites session files
 * on every busy/idle change; those rewrites leave the fingerprint unchanged.
 */
export function sessionLinkFingerprint(files: ClaudeSessionFile[]): string {
  return [...files]
    .sort((a, b) => a.pid - b.pid)
    .map((file) =>
      [file.pid, file.sessionId, file.kind, file.jobId, file.parkedJobId, file.procStart].join('|')
    )
    .join('\n')
}

/** Failures that depend on `ps`, which can time out under load without any session file changing. */
export function isProcessProbeLinkFailure(link: ClaudeSessionLink): boolean {
  return !link.ok && (link.reason === 'handoff-ended' || link.reason === 'no-orca-env')
}
