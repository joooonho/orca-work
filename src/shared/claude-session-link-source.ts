import { execFile } from 'node:child_process'
import { open, readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ClaudeSessionFile, ClaudeSessionLinkSource } from './claude-session-link'

function execFileAsync(
  file: string,
  args: string[],
  options: { timeout: number; maxBuffer?: number; env?: NodeJS.ProcessEnv }
): Promise<{ stdout: string }> {
  // Why: resolve execFile at call time; modules that mock child_process import this file without it.
  return new Promise((resolve, reject) => {
    execFile(file, args, { ...options, encoding: 'utf8' }, (error, stdout) => {
      if (error) {
        reject(error)
      } else {
        resolve({ stdout })
      }
    })
  })
}

/*
 * CLAUDE_SESSION_FORMAT: everything Orca reads from Claude Code's private,
 * undocumented on-disk state (verified against Claude Code 2.1.326,
 * 2026-11-17). It can change without notice: a missing field or unreadable
 * file must make callers fall back to the session-cwd estimate, never throw.
 *
 * `<config>/sessions/<pid>.json` (config = CLAUDE_CONFIG_DIR or ~/.claude), one per live claude:
 *   pid          number  must equal the file name's pid (else the file is stale).
 *   sessionId    string  the session the process runs now; changes on /clear and on resume.
 *   cwd          string  the session directory (CLI cwd estimate, caller-process-ancestry.ts).
 *   kind         string  `bg` = hosted by the Claude Code daemon; `interactive` = a terminal claude.
 *   jobId        string  bg only: the daemon job. Stays fixed while sessionId changes, so it
 *                        is NOT reliably the sessionId's first 8 characters (86142: 9486dc77 vs ca11cb6c).
 *   parkedJobId  string  interactive only: the job this claude handed its session to. It stays
 *                        alive in its own pane with that pane's ORCA_* env.
 *   procStart    string  process start in UTC as `TZ=UTC LC_ALL=C ps -o lstart=` prints it
 *                        (`Mon Nov 16 09:38:05 2026`); guards against pid reuse.
 *
 * `<config>/projects/<encoded-cwd>/<sessionId>.jsonl`: a moved session's transcript ends with
 *   {"type":"continued-in","continuedInSessionId":"<next session id>"}
 *
 * Teammates (`backendType: "in-process"` in `<config>/teams/<team>/config.json`) run inside the
 * leader process, so their hooks report the leader's session_id with their own `agent_id`/cwd.
 */
const SESSION_FILE_NAME = /^\d+\.json$/
// Why: session ids become file names; anything but a plain id could escape the projects directory.
const SAFE_SESSION_ID = /^[A-Za-z0-9-]{1,128}$/
const TRANSCRIPT_TAIL_BYTES = 8192
// Why: compare start times only in the one format seen; another platform's format must not disable the link.
const LSTART_SHAPE = /^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2} \d{2}:\d{2}:\d{2} \d{4}$/

export function claudeConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.CLAUDE_CONFIG_DIR?.trim()
  return override ? override : join(homedir(), '.claude')
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

/** Parses one session file; null when it is not JSON or lacks pid/sessionId. */
export function parseClaudeSessionFile(raw: string): ClaudeSessionFile | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (typeof parsed !== 'object' || parsed === null) {
      return null
    }
    const pid = parsed.pid
    const sessionId = optionalString(parsed.sessionId)
    if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0 || !sessionId) {
      return null
    }
    return {
      pid,
      sessionId,
      kind: optionalString(parsed.kind),
      jobId: optionalString(parsed.jobId),
      parkedJobId: optionalString(parsed.parkedJobId),
      procStart: optionalString(parsed.procStart)
    }
  } catch {
    return null
  }
}

/** The `continuedInSessionId` of a transcript whose last line is a `continued-in` record. */
export function parseContinuedInTail(tail: string): string | null {
  const lines = tail.split('\n').filter((line) => line.trim().length > 0)
  const last = lines.at(-1)
  if (!last) {
    return null
  }
  try {
    const parsed = JSON.parse(last) as Record<string, unknown>
    if (parsed?.type !== 'continued-in') {
      return null
    }
    const next = optionalString(parsed.continuedInSessionId)
    return next && SAFE_SESSION_ID.test(next) ? next : null
  } catch {
    return null
  }
}

/** `ps eww` prints env after the command; ORCA identity values never contain spaces. */
export function parseOrcaEnvFromPsOutput(output: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const match of output.matchAll(/(?:^|\s)(ORCA_[A-Z0-9_]+)=(\S*)/g)) {
    env[match[1]] ??= match[2]
  }
  return env
}

function parseOrcaEnvFromProcEnviron(raw: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const entry of raw.split('\0')) {
    const eq = entry.indexOf('=')
    if (eq > 0 && entry.startsWith('ORCA_')) {
      env[entry.slice(0, eq)] = entry.slice(eq + 1)
    }
  }
  return env
}

async function readTail(path: string): Promise<string> {
  const handle = await open(path, 'r')
  try {
    const { size } = await handle.stat()
    const length = Math.min(size, TRANSCRIPT_TAIL_BYTES)
    const buffer = Buffer.alloc(length)
    await handle.read(buffer, 0, length, size - length)
    return buffer.toString('utf8')
  } finally {
    await handle.close()
  }
}

function normalizeStartTime(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

export function createRealClaudeSessionLinkSource(
  configDir: string = claudeConfigDir()
): ClaudeSessionLinkSource {
  return {
    listSessionFiles: async () => {
      const sessionsDir = join(configDir, 'sessions')
      let names: string[]
      try {
        names = await readdir(sessionsDir)
      } catch {
        return []
      }
      const files = await Promise.all(
        names
          .filter((name) => SESSION_FILE_NAME.test(name))
          .map(async (name) => {
            try {
              return parseClaudeSessionFile(await readFile(join(sessionsDir, name), 'utf8'))
            } catch {
              return null
            }
          })
      )
      return files.filter((file): file is ClaudeSessionFile => file !== null)
    },
    readContinuedIn: async (sessionId) => {
      if (!SAFE_SESSION_ID.test(sessionId)) {
        return null
      }
      const projectsDir = join(configDir, 'projects')
      let projects: string[]
      try {
        projects = await readdir(projectsDir)
      } catch {
        return null
      }
      for (const project of projects) {
        try {
          return parseContinuedInTail(
            await readTail(join(projectsDir, project, `${sessionId}.jsonl`))
          )
        } catch {
          // Why: the transcript lives in exactly one project directory; the others just miss.
        }
      }
      return null
    },
    isProcessAlive: async (pid, procStart) => {
      if (process.platform === 'win32') {
        return false
      }
      try {
        // Why: Claude Code records procStart as a UTC, C-locale lstart; a localized ps would never match.
        const { stdout } = await execFileAsync('ps', ['-p', String(pid), '-o', 'lstart='], {
          timeout: 3000,
          env: { ...process.env, TZ: 'UTC', LC_ALL: 'C' }
        })
        const started = normalizeStartTime(stdout)
        if (!started) {
          return false
        }
        // Why: pids are reused; a recorded start time that differs means another process now owns it.
        return procStart && LSTART_SHAPE.test(normalizeStartTime(procStart))
          ? normalizeStartTime(procStart) === started
          : true
      } catch {
        return false
      }
    },
    readProcessOrcaEnv: async (pid) => {
      try {
        if (process.platform === 'linux') {
          return parseOrcaEnvFromProcEnviron(await readFile(`/proc/${pid}/environ`, 'utf8'))
        }
        if (process.platform === 'win32') {
          return null
        }
        const { stdout } = await execFileAsync('ps', ['eww', '-p', String(pid), '-o', 'command='], {
          timeout: 3000,
          maxBuffer: 4 * 1024 * 1024
        })
        return parseOrcaEnvFromPsOutput(stdout)
      } catch {
        return null
      }
    }
  }
}
