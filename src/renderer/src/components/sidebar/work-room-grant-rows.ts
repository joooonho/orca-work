import type { WorkRoomGrantTerminal } from '../../../../shared/work-room-grant-preload-api'
import type { WorkRoomGrantView } from '../../../../shared/work-room-grant-views'

/** One receiver as the Work screen lists it. */
export type WorkRoomGrantRow = {
  grant: WorkRoomGrantView
  /** The terminal's title, else its handle, else its pane while it sleeps or is down. */
  name: string
  workspaceLabel: string | null
}

/** The room's receivers, send first, each named by the terminal it runs in now. */
export function grantRows(
  grants: readonly WorkRoomGrantView[],
  terminals: readonly WorkRoomGrantTerminal[],
  room: string
): WorkRoomGrantRow[] {
  const byHandle = new Map(terminals.map((terminal) => [terminal.handle, terminal]))
  return grants
    .filter((grant) => grant.room === room)
    .map((grant) => {
      const terminal = grant.handle ? byHandle.get(grant.handle) : undefined
      return {
        grant,
        name: terminal?.title || grant.handle || grant.paneKey,
        workspaceLabel: terminal?.workspaceLabel ?? null
      }
    })
    .toSorted((a, b) => Number(b.grant.level === 'send') - Number(a.grant.level === 'send'))
}

/** Terminals not yet receiving this room, for the picker. */
export function grantableTerminals(
  terminals: readonly WorkRoomGrantTerminal[],
  rows: readonly WorkRoomGrantRow[]
): WorkRoomGrantTerminal[] {
  const taken = new Set(rows.flatMap((row) => (row.grant.handle ? [row.grant.handle] : [])))
  return terminals.filter((terminal) => !taken.has(terminal.handle))
}
