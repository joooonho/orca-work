import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ClaudeSessionLinkSource } from '../shared/claude-session-link'
import {
  claudeConfigDir,
  createRealClaudeSessionLinkSource
} from '../shared/claude-session-link-source'

export type CallerAncestorProcess = {
  pid: number
  ppid: number
  args: string
}

/** What a Claude Code process records in `<config>/sessions/<pid>.json` (see CLAUDE_SESSION_FORMAT). */
export type ClaudeSessionRecord = {
  pid: number
  sessionId: string
  cwd: string
}

/** Swappable so tests never read the real process table or ~/.claude. */
export type CallerProcessProbe = {
  /** The caller's ancestors, nearest first (the CLI process itself excluded). */
  listAncestors: () => CallerAncestorProcess[]
  readClaudeSession: (pid: number) => ClaudeSessionRecord | null
  /** Reads the daemon hand-off; absent means the session link is never tried. */
  sessionLinkSource?: ClaudeSessionLinkSource
}

export type CallerEnvTrust =
  | { trusted: true }
  | {
      trusted: false
      /** The Claude Code daemon process the caller descends from. */
      daemonProcess: CallerAncestorProcess
      /** The nearest Claude Code session below that daemon, when it left a session file. */
      claudeSession: ClaudeSessionRecord | null
    }

const MAX_ANCESTOR_DEPTH = 64

// Why: a Claude Code daemon (`claude daemon run`) and the sessions it pre-spawns
// (`claude bg-pty-host`, `claude bg-spare`) inherit the env of whichever terminal
// started the daemon, so their ORCA_* identity belongs to that terminal, not to
// the pane that later shows the session.
const CLAUDE_DAEMON_HOSTED_ARGS =
  /(?:^|[\s/\\])claude(?:\.exe|\.cmd|\.js|\.mjs)?\s+(?:--)?(?:bg-spare|bg-pty-host|daemon)(?:\s|$)/i

// Why: the daemon also starts sessions straight from the versioned binary (`…/claude/versions/2.1.326 --session-id …`).
const CLAUDE_PROCESS_ARGS =
  /(?:^|[\s/\\])claude(?:\.exe|\.cmd|\.js|\.mjs)?(?:\s|$)|[/\\]claude[/\\]versions[/\\][^\s/\\]+(?:\s|$)/i

export function isClaudeDaemonHostedProcess(args: string): boolean {
  return CLAUDE_DAEMON_HOSTED_ARGS.test(args)
}

function isClaudeProcess(args: string): boolean {
  return CLAUDE_PROCESS_ARGS.test(args)
}

/**
 * Whether the ORCA_* identity in this process's env can be believed: it cannot
 * when the caller descends from a Claude Code daemon. Decided from the process
 * ancestry only, never from Claude Code's internal env vars.
 */
export function inspectCallerEnvTrust(probe: CallerProcessProbe): CallerEnvTrust {
  let claudeSession: ClaudeSessionRecord | null = null
  for (const ancestor of probe.listAncestors()) {
    if (!claudeSession && isClaudeProcess(ancestor.args)) {
      claudeSession = probe.readClaudeSession(ancestor.pid)
    }
    if (isClaudeDaemonHostedProcess(ancestor.args)) {
      return { trusted: false, daemonProcess: ancestor, claudeSession }
    }
  }
  return { trusted: true }
}

export function parseProcessTable(output: string): Map<number, CallerAncestorProcess> {
  const processes = new Map<number, CallerAncestorProcess>()
  for (const line of output.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s?(.*)$/.exec(line)
    if (!match) {
      continue
    }
    const pid = Number(match[1])
    processes.set(pid, { pid, ppid: Number(match[2]), args: match[3] ?? '' })
  }
  return processes
}

export function walkAncestors(
  processes: Map<number, CallerAncestorProcess>,
  startPid: number
): CallerAncestorProcess[] {
  const ancestors: CallerAncestorProcess[] = []
  const seen = new Set<number>()
  let pid = startPid
  while (pid > 1 && !seen.has(pid) && ancestors.length < MAX_ANCESTOR_DEPTH) {
    seen.add(pid)
    const entry = processes.get(pid)
    if (!entry) {
      break
    }
    ancestors.push(entry)
    pid = entry.ppid
  }
  return ancestors
}

export function parseClaudeSessionRecord(raw: string, pid: number): ClaudeSessionRecord | null {
  try {
    const parsed = JSON.parse(raw) as { pid?: unknown; sessionId?: unknown; cwd?: unknown }
    if (
      parsed.pid !== pid ||
      typeof parsed.sessionId !== 'string' ||
      typeof parsed.cwd !== 'string' ||
      parsed.cwd.length === 0
    ) {
      return null
    }
    return { pid, sessionId: parsed.sessionId, cwd: parsed.cwd }
  } catch {
    return null
  }
}

let cachedAncestors: CallerAncestorProcess[] | null = null

function listRealAncestors(): CallerAncestorProcess[] {
  if (cachedAncestors) {
    return cachedAncestors
  }
  // Why: the Claude Code daemon does not exist on Windows; skip the process scan there.
  if (process.platform === 'win32') {
    cachedAncestors = []
    return cachedAncestors
  }
  try {
    const output = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,args='], {
      encoding: 'utf8',
      timeout: 3000,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore']
    })
    cachedAncestors = walkAncestors(parseProcessTable(output), process.ppid)
  } catch {
    // Why: without a process table we cannot see a daemon; keep the pre-guard env behavior.
    cachedAncestors = []
  }
  return cachedAncestors
}

function readRealClaudeSession(pid: number): ClaudeSessionRecord | null {
  try {
    return parseClaudeSessionRecord(
      readFileSync(join(claudeConfigDir(), 'sessions', `${pid}.json`), 'utf8'),
      pid
    )
  } catch {
    return null
  }
}

export const realCallerProcessProbe: CallerProcessProbe = {
  listAncestors: listRealAncestors,
  readClaudeSession: readRealClaudeSession,
  sessionLinkSource: createRealClaudeSessionLinkSource(claudeConfigDir())
}
