import {
  captureDescendantSnapshot,
  collectDescendantRows,
  readProcessTable,
  type DescendantSnapshot,
  type ProcessTableRow
} from '../pty-descendant-termination'
import { DaemonClient } from './client'
import { getProcessStartedAtMs, readVerifiedDaemonPid } from './daemon-health'
import {
  canConnectToDaemon,
  findRunningDaemons,
  type RunningDaemon
} from './running-daemon-inventory'

const CONNECT_TIMEOUT_MS = 5_000
const PROCESS_TABLE_TIMEOUT_MS = 5_000
const POLL_INTERVAL_MS = 100

const DEFAULT_TIMEOUTS = {
  /** How long a daemon may take to list its terminals before it counts as unanswering. */
  answerMs: 6_000,
  /** The daemon replies only after its terminals exited, which it bounds at 8s. */
  shutdownReplyMs: 12_000,
  daemonExitMs: 6_000,
  daemonKillMs: 2_000,
  descendantTermMs: 2_000,
  descendantKillMs: 1_000
}

export type DaemonStopTimeouts = typeof DEFAULT_TIMEOUTS

export type DaemonStopOutcome = {
  protocolVersion: number
  pid: number | null
  /**
   * `caller-inside`: this process runs in one of the daemon's terminals, so nothing was stopped.
   * `still-running`: the daemon outlived every attempt.
   */
  status: 'stopped' | 'caller-inside' | 'still-running'
  /** Commands started from its terminals that are still alive. */
  survivingPids: number[]
  /** False when the process table was unreadable, so surviving commands are unknown. */
  descendantsChecked: boolean
}

export function isFullyStopped(outcome: DaemonStopOutcome): boolean {
  return (
    outcome.status === 'stopped' && outcome.descendantsChecked && outcome.survivingPids.length === 0
  )
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function sendSignal(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(pid, signal)
  } catch {
    // Already gone.
  }
}

async function requestShutdown(daemon: RunningDaemon, replyTimeoutMs: number): Promise<void> {
  const client = new DaemonClient(daemon)
  try {
    await client.ensureConnectedWithin(CONNECT_TIMEOUT_MS)
    await client.request('shutdown', { killSessions: true }, replyTimeoutMs)
  } catch {
    // The daemon may exit before replying; the caller checks whether it is really gone.
  } finally {
    client.disconnect()
  }
}

/** The daemon process proven at the start; its start time tells it from a later owner of its pid. */
type DaemonProcess = { pid: number; isStillIt: () => Promise<boolean> }

function trackDaemonProcess(runtimeDir: string, daemon: RunningDaemon): DaemonProcess | null {
  const { pid, socketPath, tokenPath, protocolVersion } = daemon
  if (pid === null) {
    return null
  }
  const startedAtMs = getProcessStartedAtMs(pid)
  return {
    pid,
    isStillIt: async () => {
      if (startedAtMs !== null) {
        return getProcessStartedAtMs(pid) === startedAtMs
      }
      // Windows has no cheap start time, so ask for the full command-line proof again.
      const verified = await readVerifiedDaemonPid(
        runtimeDir,
        socketPath,
        tokenPath,
        protocolVersion
      )
      return verified?.pid === pid
    }
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function isDaemonGone(daemon: RunningDaemon, owner: DaemonProcess | null): Promise<boolean> {
  if (owner && isAlive(owner.pid) && (await owner.isStillIt())) {
    return false
  }
  return !(await canConnectToDaemon(daemon.socketPath))
}

async function waitForDaemonExit(
  daemon: RunningDaemon,
  owner: DaemonProcess | null,
  timeoutMs: number
): Promise<boolean> {
  const deadlineMs = Date.now() + timeoutMs
  for (;;) {
    if (await isDaemonGone(daemon, owner)) {
      return true
    }
    if (Date.now() >= deadlineMs) {
      return false
    }
    await sleep(POLL_INTERVAL_MS)
  }
}

function sameProcess(captured: ProcessTableRow, live: ProcessTableRow | undefined): boolean {
  return live?.startedAt === captured.startedAt && live.pgid === captured.pgid
}

/** Captured processes still alive, plus anything they started since; null when `ps` failed. */
async function findSurvivors(snapshot: DescendantSnapshot): Promise<ProcessTableRow[] | null> {
  const table = await readProcessTable(PROCESS_TABLE_TIMEOUT_MS).catch(() => null)
  if (!table) {
    return null
  }
  const liveByPid = new Map(table.rows.map((row) => [row.pid, row]))
  const survivors = new Map<number, ProcessTableRow>()
  for (const captured of snapshot.descendants) {
    if (!sameProcess(captured, liveByPid.get(captured.pid))) {
      continue
    }
    survivors.set(captured.pid, captured)
    for (const child of collectDescendantRows(captured.pid, table.rows).descendants) {
      survivors.set(child.pid, child)
    }
  }
  return [...survivors.values()]
}

/**
 * Ends commands that outlived their terminal. Why needed: an agent runs each tool command in its own
 * session without a TTY, so closing the terminal alone leaves that command running unattended.
 */
async function endSurvivingDescendants(
  snapshot: DescendantSnapshot,
  timeouts: DaemonStopTimeouts
): Promise<Pick<DaemonStopOutcome, 'survivingPids' | 'descendantsChecked'>> {
  let survivors = await findSurvivors(snapshot)
  for (const [signal, graceMs] of [
    ['SIGTERM', timeouts.descendantTermMs],
    ['SIGKILL', timeouts.descendantKillMs]
  ] as const) {
    if (!survivors || survivors.length === 0) {
      break
    }
    for (const row of survivors) {
      sendSignal(row.pid, signal)
    }
    const deadlineMs = Date.now() + graceMs
    do {
      await sleep(POLL_INTERVAL_MS)
      survivors = await findSurvivors(snapshot)
    } while (survivors && survivors.length > 0 && Date.now() < deadlineMs)
  }
  return {
    survivingPids: (survivors ?? []).map((row) => row.pid),
    descendantsChecked: survivors !== null
  }
}

async function stopDaemon(
  runtimeDir: string,
  daemon: RunningDaemon,
  timeouts: DaemonStopTimeouts
): Promise<DaemonStopOutcome> {
  const { protocolVersion, pid } = daemon
  const owner = trackDaemonProcess(runtimeDir, daemon)
  // Why before stopping: once their parents die, detached commands can no longer be traced here.
  const snapshot =
    pid === null
      ? null
      : await captureDescendantSnapshot(pid, { timeoutMs: PROCESS_TABLE_TIMEOUT_MS })
  if (snapshot?.descendants.some((row) => row.pid === process.pid)) {
    return {
      protocolVersion,
      pid,
      status: 'caller-inside',
      survivingPids: [],
      descendantsChecked: true
    }
  }

  let gone = false
  // Why skip an unanswering daemon: it just failed to reply; SIGTERM starts the same shutdown.
  if (daemon.usage || !owner) {
    await requestShutdown(daemon, timeouts.shutdownReplyMs)
    gone = await waitForDaemonExit(daemon, owner, timeouts.daemonExitMs)
  }
  for (const [signal, timeoutMs] of [
    ['SIGTERM', timeouts.daemonExitMs],
    ['SIGKILL', timeouts.daemonKillMs]
  ] as const) {
    // Why ask before each signal: the pid may have passed to another process while we waited.
    if (gone || !owner || !(await owner.isStillIt())) {
      break
    }
    sendSignal(owner.pid, signal)
    gone = await waitForDaemonExit(daemon, owner, timeoutMs)
  }

  // Windows has no process table here; closing the pseudoconsole ends everything attached to it.
  const descendants = snapshot
    ? await endSurvivingDescendants(snapshot, timeouts)
    : { survivingPids: [], descendantsChecked: process.platform === 'win32' }
  return { protocolVersion, pid, status: gone ? 'stopped' : 'still-running', ...descendants }
}

/** Ends every terminal daemon of this profile together with the commands its terminals started. */
export async function stopRunningDaemons(
  runtimeDir: string,
  timeouts: DaemonStopTimeouts = DEFAULT_TIMEOUTS
): Promise<DaemonStopOutcome[]> {
  const daemons = await findRunningDaemons(runtimeDir, timeouts.answerMs)
  return Promise.all(daemons.map((daemon) => stopDaemon(runtimeDir, daemon, timeouts)))
}
