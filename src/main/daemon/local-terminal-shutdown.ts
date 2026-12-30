import { getLocalPtyProvider } from '../ipc/pty'
import type { IPtyProvider } from '../providers/types'
import { DaemonPtyAdapter } from './daemon-pty-adapter'
import { DaemonPtyRouter } from './daemon-pty-router'
import { disconnectDaemon, getRuntimeDir } from './daemon-init'
import { DegradedDaemonPtyProvider } from './degraded-daemon-pty-provider'
import {
  classifyForegroundProcess,
  emptyTerminalUsage,
  findRunningDaemons,
  sumTerminalUsage,
  type TerminalUsage
} from './running-daemon-inventory'
import { stopRunningDaemons, type DaemonStopOutcome } from './stop-running-daemons'

/** Terminals running inside the app itself, which happens only while no daemon can create them. */
async function readInAppTerminalUsage(provider: IPtyProvider): Promise<TerminalUsage | null> {
  if (provider instanceof DaemonPtyAdapter || provider instanceof DaemonPtyRouter) {
    return emptyTerminalUsage()
  }
  try {
    const daemonSessionIds = new Set<string>()
    if (provider instanceof DegradedDaemonPtyProvider) {
      for (const adapter of provider.getAllAdapters()) {
        for (const session of await adapter.listSessions()) {
          daemonSessionIds.add(session.sessionId)
        }
      }
    }
    const usage = emptyTerminalUsage()
    for (const { id } of await provider.listProcesses()) {
      if (!daemonSessionIds.has(id)) {
        const kind = classifyForegroundProcess(await provider.getForegroundProcess(id))
        // Why: a shell script reports a shell name too.
        const isBusyShell = kind === 'idleShells' && (await provider.hasChildProcesses(id))
        usage[isBusyShell ? 'commands' : kind] += 1
      }
    }
    return usage
  } catch {
    return null
  }
}

/** What every terminal on this machine is doing; null when any part could not be checked. */
export async function readLocalTerminalUsage(): Promise<TerminalUsage | null> {
  const [daemons, inApp] = await Promise.all([
    findRunningDaemons(getRuntimeDir()),
    readInAppTerminalUsage(getLocalPtyProvider())
  ])
  return sumTerminalUsage([...daemons.map((daemon) => daemon.usage), inApp])
}

/**
 * Ends every daemon of this profile, leaving its sessions restorable as after a reboot.
 * Why disconnect first: it saves the last screen, and once detached the app does not record the
 * terminals' exits as clean ends, which would suppress that restore (shutdownDaemon does).
 */
export async function stopLocalTerminals(): Promise<DaemonStopOutcome[]> {
  try {
    await disconnectDaemon()
  } catch (error) {
    console.warn('[daemon] Final checkpoint before stopping the agents failed:', error)
  }
  return stopRunningDaemons(getRuntimeDir())
}
