import { isGrantExpired, type WorkRoomGrant } from '../../shared/work-room-grants'
import {
  agentSessionIdForPane,
  resolveGrantReceiver,
  type GrantReceiverProbe
} from './work-room-grant-receivers'

/**
 * Ends what has run out: `--until` passed, or a pane closed for longer than the
 * grace. A receiver found under a new pane (a wake that opened a fresh tab) is
 * moved there; a new handle on the same pane needs no write, it is resolved on use. Null when nothing changed, so the Store is not written each pass.
 */
export function sweepWorkRoomGrants(
  grants: readonly WorkRoomGrant[],
  options: {
    probe: GrantReceiverProbe
    now: number
    /** First time each grant's pane was seen closed; kept by the caller across passes. */
    closedSince: Map<string, number>
    closedGraceMs: number
  }
): WorkRoomGrant[] | null {
  const { probe, now, closedSince } = options
  let changed = false
  const next: WorkRoomGrant[] = []
  for (const grant of grants) {
    if (isGrantExpired(grant, now)) {
      changed = true
      continue
    }
    const resolved = resolveGrantReceiver(probe, grant.receiver)
    if (resolved.state === 'absent' && resolved.closed) {
      const since = closedSince.get(grant.id) ?? now
      closedSince.set(grant.id, since)
      if (now - since >= options.closedGraceMs) {
        closedSince.delete(grant.id)
        changed = true
        continue
      }
      next.push(grant)
      continue
    }
    closedSince.delete(grant.id)
    // Why: handles change with every renderer graph sync; only a new pane (a worktree wake) is worth a write.
    const moved = resolved.state === 'live' && resolved.terminal.paneKey !== grant.receiver.paneKey
    if (!moved) {
      next.push(grant)
      continue
    }
    changed = true
    const { terminal } = resolved
    next.push({
      ...grant,
      receiver: {
        paneKey: terminal.paneKey,
        handle: terminal.handle,
        worktreeId: terminal.worktreeId ?? grant.receiver.worktreeId,
        agentSessionId:
          agentSessionIdForPane(probe, terminal.paneKey) ?? grant.receiver.agentSessionId
      }
    })
  }
  return changed ? next : null
}
