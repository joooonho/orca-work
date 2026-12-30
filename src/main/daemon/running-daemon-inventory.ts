import { existsSync, readdirSync } from 'node:fs'
import { connect } from 'node:net'
import { recognizeAgentProcess } from '../../shared/agent-process-recognition'
import { isShellProcess } from '../../shared/shell-process-detection'
import { DaemonClient } from './client'
import { readVerifiedDaemonPid } from './daemon-health'
import {
  isShellAtPrompt,
  readShellProcessTable,
  type ShellProcessTable
} from './shell-foreground-activity'
import { getDaemonSocketPath, getDaemonTokenPath } from './daemon-spawner'
import {
  PREVIOUS_DAEMON_PROTOCOL_VERSIONS,
  PROTOCOL_VERSION,
  type ListSessionsResult,
  type SessionInfo
} from './types'

const PROBE_TIMEOUT_MS = 1_000
const DEFAULT_ANSWER_TIMEOUT_MS = 6_000
const DAEMON_ARTIFACT_RE = /^daemon-v(\d+)\.(?:pid|sock)$/

/** What the live terminals are doing. `unidentified` ones are alive but could not be classified. */
export type TerminalUsage = {
  agents: number
  commands: number
  idleShells: number
  unidentified: number
}

export type RunningDaemon = {
  protocolVersion: number
  socketPath: string
  tokenPath: string
  /** Null when no process could be proven to be this daemon. */
  pid: number | null
  /** Null when the daemon did not answer, so its terminals are unknown rather than zero. */
  usage: TerminalUsage | null
}

export function emptyTerminalUsage(): TerminalUsage {
  return { agents: 0, commands: 0, idleShells: 0, unidentified: 0 }
}

export function countTerminals(usage: TerminalUsage): number {
  return usage.agents + usage.commands + usage.idleShells + usage.unidentified
}

/** Sums usages; null as soon as one is unknown, because a partial total would read as the whole. */
export function sumTerminalUsage(usages: readonly (TerminalUsage | null)[]): TerminalUsage | null {
  const total = emptyTerminalUsage()
  for (const usage of usages) {
    if (!usage) {
      return null
    }
    total.agents += usage.agents
    total.commands += usage.commands
    total.idleShells += usage.idleShells
    total.unidentified += usage.unidentified
  }
  return total
}

/** By name only; a shell name may still hide a running script (see classifySession). */
export function classifyForegroundProcess(processName: string | null): keyof TerminalUsage {
  if (!processName) {
    return 'unidentified'
  }
  if (recognizeAgentProcess(processName)) {
    return 'agents'
  }
  return isShellProcess(processName) ? 'idleShells' : 'commands'
}

export function canConnectToDaemon(socketPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32' && !existsSync(socketPath)) {
      resolve(false)
      return
    }
    const socket = connect({ path: socketPath })
    const finish = (alive: boolean): void => {
      clearTimeout(timer)
      socket.removeAllListeners()
      // Why: destroying a connecting socket can still emit an error.
      socket.on('error', () => {})
      socket.destroy()
      resolve(alive)
    }
    const timer = setTimeout(() => finish(false), PROBE_TIMEOUT_MS)
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })
}

function listCandidateVersions(runtimeDir: string): number[] {
  const versions = new Set<number>([PROTOCOL_VERSION, ...PREVIOUS_DAEMON_PROTOCOL_VERSIONS])
  try {
    // Why: a daemon newer than this checkout is still running agents.
    for (const name of readdirSync(runtimeDir)) {
      const match = DAEMON_ARTIFACT_RE.exec(name)
      if (match) {
        versions.add(Number(match[1]))
      }
    }
  } catch {
    // No runtime dir means no daemon was ever started here.
  }
  return [...versions].sort((left, right) => right - left)
}

async function readForegroundProcess(
  client: DaemonClient,
  sessionId: string,
  remainingMs: () => number
): Promise<string | null> {
  const ask = async (type: string): Promise<string | null> => {
    const reply = await client.request<{ foregroundProcess: string | null }>(
      type,
      { sessionId },
      remainingMs()
    )
    return reply.foregroundProcess
  }
  const reported = await ask('getForegroundProcess').catch(() => null)
  if (classifyForegroundProcess(reported) !== 'commands') {
    return reported
  }
  // Why: agents started through node or python report the wrapper until a fresh scan resolves them;
  // daemons older than that request keep the first answer.
  return (await ask('confirmForegroundProcess').catch(() => null)) ?? reported
}

async function classifySession(
  client: DaemonClient,
  session: SessionInfo,
  processes: ShellProcessTable | null,
  remainingMs: () => number
): Promise<keyof TerminalUsage> {
  if (session.agentSessionOwners && session.agentSessionOwners.length > 0) {
    return 'agents'
  }
  const kind = classifyForegroundProcess(
    await readForegroundProcess(client, session.sessionId, remainingMs)
  )
  if (kind !== 'idleShells' || process.platform === 'win32') {
    return kind
  }
  const atPrompt = processes && session.pid ? isShellAtPrompt(processes, session.pid) : null
  if (atPrompt === null) {
    return 'unidentified'
  }
  return atPrompt ? 'idleShells' : 'commands'
}

async function readTerminalUsage(
  endpoint: Pick<RunningDaemon, 'protocolVersion' | 'socketPath' | 'tokenPath'>,
  timeoutMs: number
): Promise<{ usage: TerminalUsage; pid: number | null } | null> {
  const deadlineMs = Date.now() + timeoutMs
  const remainingMs = (): number => Math.max(1, deadlineMs - Date.now())
  const client = new DaemonClient(endpoint)
  try {
    await client.ensureConnectedWithin(remainingMs())
    const pid = client.getDaemonIdentity()?.pid ?? null
    const { sessions } = await client.request<ListSessionsResult>(
      'listSessions',
      undefined,
      remainingMs()
    )
    const processes = await readShellProcessTable(remainingMs())
    const usage = emptyTerminalUsage()
    const kinds = await Promise.all(
      sessions
        .filter((session) => session.isAlive)
        .map((session) => classifySession(client, session, processes, remainingMs))
    )
    for (const kind of kinds) {
      usage[kind] += 1
    }
    return { usage, pid }
  } catch {
    return null
  } finally {
    client.disconnect()
  }
}

/** Every terminal daemon alive for this profile, whichever app version started it. */
export async function findRunningDaemons(
  runtimeDir: string,
  answerTimeoutMs = DEFAULT_ANSWER_TIMEOUT_MS
): Promise<RunningDaemon[]> {
  const found = await Promise.all(
    listCandidateVersions(runtimeDir).map(async (protocolVersion) => {
      const endpoint = {
        protocolVersion,
        socketPath: getDaemonSocketPath(runtimeDir, protocolVersion),
        tokenPath: getDaemonTokenPath(runtimeDir, protocolVersion)
      }
      const [verified, connectable] = await Promise.all([
        readVerifiedDaemonPid(runtimeDir, endpoint.socketPath, endpoint.tokenPath, protocolVersion),
        canConnectToDaemon(endpoint.socketPath)
      ])
      if (!verified && !connectable) {
        return null
      }
      const answer = connectable ? await readTerminalUsage(endpoint, answerTimeoutMs) : null
      return {
        ...endpoint,
        // Why the handshake as fallback: it is token-authenticated, so its pid is the daemon's own.
        pid: verified?.pid ?? answer?.pid ?? null,
        usage: answer?.usage ?? null
      }
    })
  )
  return found.filter((daemon) => daemon !== null)
}
