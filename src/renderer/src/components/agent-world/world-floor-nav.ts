import type { WorldFloor, WorldResident } from '../../../../shared/agent-world-model'

export type FloorView = number | 'all'

/** How a floor is drawn for the current view (dollhouse cutaway). */
export type FloorMode = 'open' | 'closed' | 'lifted'

/** Height upper floors lift off to before they disappear. */
export const FLOOR_LIFT = 9

/**
 * Selected floor is open-topped; floors below close into facade so their
 * interiors stay private; floors above lift away so nothing blocks the view.
 * The overview shows the whole closed building.
 */
export function floorMode(floor: number, view: FloorView): FloorMode {
  if (view === 'all') {
    return 'closed'
  }
  if (floor === view) {
    return 'open'
  }
  return floor < view ? 'closed' : 'lifted'
}

/** Landing floor: the first Work's PM floor, else the first Work floor, else the ground. */
export function defaultFloor(floors: readonly WorldFloor[]): number {
  const pm = floors.find((f) => f.hasPmOffice)
  if (pm) {
    return pm.index
  }
  return floors.find((f) => f.kind === 'work')?.index ?? 0
}

/**
 * Clamp a stored view to the current layout; null means "not chosen yet".
 * Why: the world opens on the building exterior (each storey labelled with its
 * Work) so the user picks a floor instead of being dropped onto one.
 */
export function resolveFloorView(view: FloorView | null, floors: readonly WorldFloor[]): FloorView {
  if (view === null || view === 'all') {
    return 'all'
  }
  if (view >= floors.length) {
    return defaultFloor(floors)
  }
  return view
}

/** Elevator step; from the overview any step lands on the default floor. */
export function stepFloor(
  view: FloorView,
  delta: 1 | -1,
  floors: readonly WorldFloor[]
): FloorView {
  if (view === 'all') {
    return defaultFloor(floors)
  }
  return Math.min(Math.max(view + delta, 0), Math.max(floors.length - 1, 0))
}

export type FloorAttention = {
  blocked: number
  waiting: number
  working: number
}

/** Per home floor: who needs the user (tab badges) and who is busy (lit windows). */
export function floorAttention(
  residents: readonly WorldResident[]
): ReadonlyMap<number, FloorAttention> {
  const byFloor = new Map<number, FloorAttention>()
  for (const r of residents) {
    const state = r.card.dotState
    if (state !== 'blocked' && state !== 'waiting' && state !== 'working') {
      continue
    }
    const entry = byFloor.get(r.floor) ?? {
      blocked: 0,
      waiting: 0,
      working: 0
    }
    entry[state] += 1
    byFloor.set(r.floor, entry)
  }
  return byFloor
}

export type FacadeAlert = 'blocked' | 'waiting' | null

/** Blocked outranks waiting: the facade pulses the most urgent colour. */
export function facadeAlert(status: FloorAttention | undefined): FacadeAlert {
  if (!status) {
    return null
  }
  if (status.blocked > 0) {
    return 'blocked'
  }
  return status.waiting > 0 ? 'waiting' : null
}

const ATTENTION_RANK: Record<string, number> = { blocked: 0, waiting: 1 }

/** Agents needing the user: blocked before waiting, then by floor and id (stable cycle). */
export function attentionQueue(residents: readonly WorldResident[]): WorldResident[] {
  return residents
    .filter((r) => r.card.dotState in ATTENTION_RANK)
    .sort(
      (a, b) =>
        ATTENTION_RANK[a.card.dotState] - ATTENTION_RANK[b.card.dotState] ||
        a.floor - b.floor ||
        a.paneKey.localeCompare(b.paneKey)
    )
}

/** Next agent after `currentId` in the attention cycle, optionally on one floor only. */
export function nextAttention(
  residents: readonly WorldResident[],
  currentId: string | null,
  floor?: number
): WorldResident | null {
  const queue = attentionQueue(residents).filter((r) => floor === undefined || r.floor === floor)
  if (queue.length === 0) {
    return null
  }
  const at = queue.findIndex((r) => r.paneKey === currentId)
  return queue[(at + 1) % queue.length]
}

/** Pointer travel (px) between down and up beyond which a click is really a camera drag. */
export const CLICK_DRAG_TOLERANCE = 6

/** True when a scene click was an orbit/pan drag and must not act as a pick. */
export function isDragClick(deltaPx: number): boolean {
  return deltaPx > CLICK_DRAG_TOLERANCE
}
