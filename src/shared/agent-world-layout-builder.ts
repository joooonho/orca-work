import type { DashboardCard, DashboardWork, DashboardWorldExtras } from './dashboard-snapshot'
import { deskSeat, PODS_PER_FLOOR, SEATS_PER_POD, type DeskSeat } from './agent-world-office-layout'

/** Agent World layout types and the seat-filling steps shared by every floor kind. */

export type WorldRole = 'pm' | 'pm-staff' | 'project' | 'sub'

export type WorldPod = {
  podIndex: number
  worktreeId: string
  label: string
  kind: 'project' | 'pm-staff'
  /** Set when this free pod slot was borrowed to grow pod `extends` (no label of its own). */
  extends?: number
}

export type WorldFloor = {
  index: number
  kind: 'work' | 'common'
  label: string
  color: string | null
  work?: DashboardWork
  /** False on a Work's overflow floor, which has no PM office. */
  hasPmOffice: boolean
  pods: WorldPod[]
  /** Someone on this floor is working, waiting or blocked: lit windows; else dark. */
  active?: boolean
}

export type WorldResident = {
  paneKey: string
  floor: number
  role: WorldRole
  desk: DeskSeat
  /** Pod the resident belongs to (PM: the PM staff pod), -1 for none. */
  podIndex: number
  seatIndex: number
  /** Sub-agent seated at a real desk (instead of standing at a high table). */
  seated?: boolean
  card: DashboardCard
}

export type WorldJuniorTable = { floor: number; podIndex: number; slot: number }

/** An LNB Work that did not fit in the building (listed under "+N more"). */
export type WorldHiddenWork = { id: string; name: string; color: string | null; active: boolean }

export type WorldLayout = {
  floors: WorldFloor[]
  residents: WorldResident[]
  juniorTables: WorldJuniorTable[]
  hiddenWorks: WorldHiddenWork[]
}

export type WorldInput = { cards: readonly DashboardCard[]; world?: DashboardWorldExtras }

/** Cap so a huge workspace still renders a walkable building. */
export const MAX_WORLD_FLOORS = 50
export const COMMON_FLOOR_LABEL = 'Common'

export function byLabel(a: string, b: string): number {
  return a.localeCompare(b)
}

/** Shared mutable state while laying out one building. */
export type LayoutBuilder = {
  floors: WorldFloor[]
  residents: WorldResident[]
  /** Next free pod index per floor. */
  nextPod: Map<number, number>
  /** PM staff past the staff pod's chairs, seated after every pod is assigned. */
  overflowStaff?: { floor: number; card: DashboardCard }[]
}

export function addFloor(
  builder: LayoutBuilder,
  floor: Omit<WorldFloor, 'index' | 'pods'>
): WorldFloor | null {
  if (builder.floors.length >= MAX_WORLD_FLOORS) {
    return null
  }
  const created: WorldFloor = { ...floor, index: builder.floors.length, pods: [] }
  builder.floors.push(created)
  builder.nextPod.set(created.index, 0)
  return created
}

/** Seats `members` (one worktree) in pods of 4 from `floor`, spilling via `nextFloor`. */
export function seatWorktree(
  builder: LayoutBuilder,
  start: WorldFloor,
  nextFloor: () => WorldFloor | null,
  worktreeId: string,
  label: string,
  members: readonly DashboardCard[]
): WorldFloor | null {
  let floor: WorldFloor | null = start
  const ordered = [...members].sort((a, b) => byLabel(a.paneKey, b.paneKey))
  // Why: Work projects get a pod even with no agent, so the Work's structure stays visible.
  const chunks = Math.max(1, Math.ceil(ordered.length / SEATS_PER_POD))
  for (let chunk = 0; chunk < chunks; chunk++) {
    if ((builder.nextPod.get(floor.index) ?? 0) >= PODS_PER_FLOOR) {
      floor = nextFloor()
      if (!floor) {
        return null
      }
    }
    const podIndex = builder.nextPod.get(floor.index) ?? 0
    builder.nextPod.set(floor.index, podIndex + 1)
    floor.pods.push({ podIndex, worktreeId, label, kind: 'project' })
    ordered.slice(chunk * SEATS_PER_POD, (chunk + 1) * SEATS_PER_POD).forEach((card, seatIndex) => {
      builder.residents.push({
        paneKey: card.paneKey,
        floor: floor!.index,
        role: 'project',
        desk: deskSeat(podIndex, seatIndex),
        podIndex,
        seatIndex,
        card
      })
    })
  }
  return floor
}
