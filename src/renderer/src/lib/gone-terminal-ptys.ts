import { PTY_SESSION_ID_SEPARATOR } from '../../../shared/pty-session-id-format'
import { parseAppSshPtyId } from '../../../shared/ssh-pty-id'
import type { TerminalLayoutSnapshot, TerminalTab } from '../../../shared/types'

const LIVE_PTY_LISTING_TIMEOUT_MS = 1_500

type SavedTerminals = {
  tabsByWorktree: Record<string, readonly Pick<TerminalTab, 'id' | 'ptyId'>[]>
  terminalLayoutsByTabId: Record<string, TerminalLayoutSnapshot | undefined>
}

/** Only the local daemon's listing is proof of absence; SSH and paired-runtime PTYs answer elsewhere. */
function isLocalDaemonPtyId(ptyId: string): boolean {
  return (
    ptyId.includes(PTY_SESSION_ID_SEPARATOR) &&
    !ptyId.startsWith('remote:') &&
    parseAppSshPtyId(ptyId) === null
  )
}

export function getSavedTerminalTabPtyIds(
  tab: Pick<TerminalTab, 'id' | 'ptyId'>,
  layout: TerminalLayoutSnapshot | undefined
): string[] {
  const leafPtyIds = Object.values(layout?.ptyIdsByLeafId ?? {}).filter(Boolean)
  return leafPtyIds.length > 0 ? leafPtyIds : tab.ptyId ? [tab.ptyId] : []
}

/**
 * Saved PTYs that no longer have a process, e.g. after a reboot or a daemon restart.
 * Why: restore advertises every saved PTY id as live, so nothing else in the renderer can tell them apart.
 */
export async function findGoneTerminalPtyIds(
  // Why pending ids: hydration blanks tab.ptyId and parks it there until reconnect puts it back.
  saved: SavedTerminals & { pendingReconnectPtyIdByTabId?: Record<string, string> },
  listSessions: (() => Promise<{ id: string }[]>) | undefined
): Promise<Record<string, true>> {
  const savedPtyIds = Object.values(saved.tabsByWorktree)
    .flat()
    .flatMap((tab) =>
      getSavedTerminalTabPtyIds(
        { id: tab.id, ptyId: tab.ptyId ?? saved.pendingReconnectPtyIdByTabId?.[tab.id] ?? null },
        saved.terminalLayoutsByTabId[tab.id]
      )
    )
    .filter(isLocalDaemonPtyId)
  if (savedPtyIds.length === 0 || !listSessions) {
    return {}
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const sessions = await Promise.race([
      listSessions(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), LIVE_PTY_LISTING_TIMEOUT_MS)
      })
    ])
    if (!sessions) {
      return {}
    }
    const livePtyIds = new Set(sessions.map((session) => session.id))
    return Object.fromEntries(
      savedPtyIds.filter((ptyId) => !livePtyIds.has(ptyId)).map((ptyId) => [ptyId, true as const])
    )
  } catch (error) {
    // Why: an unanswered listing is not proof of death; treat every saved PTY as before.
    console.warn('[terminal-restore] could not list live PTYs', error)
    return {}
  } finally {
    clearTimeout(timer)
  }
}

/** Whether every PTY this tab was saved with is known to have no process. */
export function isTerminalTabGone(
  state: Pick<SavedTerminals, 'terminalLayoutsByTabId'> & {
    goneTerminalPtyIds?: Record<string, true>
  },
  tab: Pick<TerminalTab, 'id' | 'ptyId'>
): boolean {
  const gone = state.goneTerminalPtyIds
  if (!gone) {
    return false
  }
  const ptyIds = getSavedTerminalTabPtyIds(tab, state.terminalLayoutsByTabId[tab.id])
  return ptyIds.length > 0 && ptyIds.every((ptyId) => gone[ptyId])
}

/**
 * Hidden tabs that must not mount with the rest of their workspace, because mounting would respawn them.
 * Why tabs with a sleeping record are left out: their mount is what resumes that session, as before.
 */
export function collectGoneTabIdsToLeaveUnmounted(
  state: SavedTerminals & {
    goneTerminalPtyIds?: Record<string, true>
    sleepingAgentSessionsByPaneKey: Record<string, unknown>
  },
  worktreeId: string
): Set<string> {
  const tabIdsWithRecord = new Set(
    Object.keys(state.sleepingAgentSessionsByPaneKey).map((paneKey) => paneKey.split(':')[0])
  )
  return new Set(
    (state.tabsByWorktree[worktreeId] ?? [])
      .filter((tab) => !tabIdsWithRecord.has(tab.id) && isTerminalTabGone(state, tab))
      .map((tab) => tab.id)
  )
}
