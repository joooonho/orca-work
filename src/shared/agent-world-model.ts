import type { DashboardCard } from './dashboard-snapshot'
import {
  deskSeat,
  JUNIOR_SLOTS_PER_POD,
  juniorSpot,
  PM_STAFF_POD,
  pmDesk,
  POD_COLUMNS,
  podCenter,
  PODS_PER_FLOOR,
  SEATS_PER_POD,
  type WorldPoint
} from './agent-world-office-layout'
import { isActiveCard, placeWorkFloors } from './agent-world-work-floors'
import {
  addFloor,
  byLabel,
  COMMON_FLOOR_LABEL,
  seatWorktree,
  type LayoutBuilder,
  type WorldFloor,
  type WorldInput,
  type WorldJuniorTable,
  type WorldLayout
} from './agent-world-layout-builder'

export {
  COMMON_FLOOR_LABEL,
  MAX_WORLD_FLOORS,
  type WorldFloor,
  type WorldHiddenWork,
  type WorldInput,
  type WorldJuniorTable,
  type WorldLayout,
  type WorldPod,
  type WorldResident,
  type WorldRole
} from './agent-world-layout-builder'

/**
 * Pure mapping from dashboard data to the Agent World office, organised around
 * Works: each Work is a floor with the PM in a glass office, its other 문서함
 * sessions at the PM staff pod, and one desk pod per member worktree. Agents
 * outside any Work share a common floor (pods per worktree). Sub-agents stand
 * at high tables around their parent's pod.
 */

function placeCommonFloor(builder: LayoutBuilder, cards: readonly DashboardCard[]): void {
  if (cards.length === 0) {
    return
  }
  let part = 0
  const nextFloor = (): WorldFloor | null => {
    part += 1
    return addFloor(builder, {
      kind: 'common',
      label: part === 1 ? COMMON_FLOOR_LABEL : `${COMMON_FLOOR_LABEL} (${part})`,
      color: null,
      hasPmOffice: false
    })
  }
  let floor = nextFloor()
  const byWorktree = new Map<string, DashboardCard[]>()
  for (const card of cards) {
    byWorktree.set(card.worktreeId, [...(byWorktree.get(card.worktreeId) ?? []), card])
  }
  const groups = [...byWorktree.entries()].sort((a, b) =>
    byLabel(podLabel(a[1][0]), podLabel(b[1][0]))
  )
  for (const [worktreeId, members] of groups) {
    if (!floor) {
      return
    }
    floor = seatWorktree(builder, floor, nextFloor, worktreeId, podLabel(members[0]), members)
  }
}

function podLabel(card: DashboardCard): string {
  return `${card.repoName} · ${card.worktreeName}`
}

/** Most seats a pod can grow to by borrowing one adjacent free pod slot. */
export const MAX_POD_SEATS = 8

/** Free same-row neighbours first, then the pod across the aisle row. */
function neighbourPods(podIndex: number): number[] {
  const cols = POD_COLUMNS.length
  const col = podIndex % cols
  const row = Math.floor(podIndex / cols)
  const out: number[] = []
  if (col + 1 < cols) {
    out.push(podIndex + 1)
  }
  if (col > 0) {
    out.push(podIndex - 1)
  }
  const other = (row === 0 ? 1 : 0) * cols + col
  if (other < PODS_PER_FLOOR) {
    out.push(other)
  }
  return out
}

function dist(a: WorldPoint, b: WorldPoint): number {
  return Math.hypot(a.x - b.x, a.z - b.z)
}

/**
 * Seat finder for helpers (sub-agents, overflow staff): the free desk in the home pod nearest
 * the anchor, then — growing the pod up to MAX_POD_SEATS — a free adjacent pod slot it borrows.
 */
function makeSeatFinder(builder: LayoutBuilder) {
  const taken = new Set(
    builder.residents
      .filter((r) => r.role !== 'sub' || r.seated)
      .map((r) => `${r.floor}:${r.podIndex}:${r.seatIndex}`)
  )
  const free = (floor: number, pod: number): number[] =>
    Array.from({ length: SEATS_PER_POD }, (_, i) => i).filter(
      (i) => !taken.has(`${floor}:${pod}:${i}`)
    )
  return (
    floor: WorldFloor,
    home: number,
    anchor: WorldPoint
  ): { podIndex: number; seatIndex: number } | null => {
    const pick = (pod: number): { podIndex: number; seatIndex: number } | null => {
      const seats = free(floor.index, pod).sort(
        (x, y) => dist(deskSeat(pod, x).seat, anchor) - dist(deskSeat(pod, y).seat, anchor) || x - y
      )
      if (seats.length === 0) {
        return null
      }
      taken.add(`${floor.index}:${pod}:${seats[0]}`)
      return { podIndex: pod, seatIndex: seats[0] }
    }
    const own = pick(home)
    if (own) {
      return own
    }
    let grown = floor.pods.find((p) => p.extends === home)?.podIndex
    if (grown === undefined && SEATS_PER_POD * 2 <= MAX_POD_SEATS) {
      const used = new Set(floor.pods.map((p) => p.podIndex))
      grown = neighbourPods(home).find((p) => !used.has(p))
      if (grown !== undefined) {
        const base = floor.pods.find((p) => p.podIndex === home)
        floor.pods.push({
          podIndex: grown,
          worktreeId: base?.worktreeId ?? '',
          label: '',
          kind: base?.kind ?? 'project',
          extends: home
        })
      }
    }
    return grown === undefined ? null : pick(grown)
  }
}

/**
 * Helpers sit at a free desk by their parent (growing the pod if needed); past that they
 * stand at the pod's high tables, and only past those are they not drawn.
 */
function placeJuniors(
  builder: LayoutBuilder,
  juniors: readonly DashboardCard[]
): WorldJuniorTable[] {
  const tables: WorldJuniorTable[] = []
  const used = new Map<string, number>()
  const findSeat = makeSeatFinder(builder)
  const rootPod = (floor: WorldFloor, pod: number): number =>
    floor.pods.find((p) => p.podIndex === pod)?.extends ?? pod
  const place = (
    card: DashboardCard,
    floor: WorldFloor,
    home: number,
    anchor: WorldPoint,
    role: 'sub' | 'pm-staff'
  ): void => {
    const seat = findSeat(floor, home, anchor)
    if (seat) {
      builder.residents.push({
        paneKey: card.paneKey,
        floor: floor.index,
        role,
        desk: deskSeat(seat.podIndex, seat.seatIndex),
        podIndex: seat.podIndex,
        seatIndex: seat.seatIndex,
        ...(role === 'sub' ? { seated: true } : {}),
        card
      })
      return
    }
    const key = `${floor.index}:${home}`
    const slot = used.get(key) ?? 0
    if (slot >= JUNIOR_SLOTS_PER_POD) {
      return
    }
    used.set(key, slot + 1)
    tables.push({ floor: floor.index, podIndex: home, slot })
    builder.residents.push({
      paneKey: card.paneKey,
      floor: floor.index,
      role: 'sub',
      desk: juniorSpot(home, slot),
      podIndex: home,
      seatIndex: slot,
      card
    })
  }
  for (const { floor, card } of builder.overflowStaff ?? []) {
    const f = builder.floors[floor]
    place(card, f, PM_STAFF_POD, podCenter(PM_STAFF_POD), 'pm-staff')
  }
  let pending = [...juniors].sort((a, b) => byLabel(a.paneKey, b.paneKey))
  // Rounds, so a sub-agent of a sub-agent lands after its parent is placed.
  for (let round = 0; round < 4 && pending.length > 0; round++) {
    const placed = new Map(builder.residents.map((r) => [r.paneKey, r]))
    const next: DashboardCard[] = []
    for (const card of pending) {
      const parent = card.parentPaneKey ? placed.get(card.parentPaneKey) : undefined
      if (!parent) {
        next.push(card)
        continue
      }
      const floor = builder.floors[parent.floor]
      if (parent.podIndex < 0 || !floor) {
        continue
      }
      const home = parent.role === 'pm' ? PM_STAFF_POD : rootPod(floor, parent.podIndex)
      const anchor = parent.role === 'pm' ? podCenter(PM_STAFF_POD) : parent.desk.seat
      place(card, floor, home, anchor, 'sub')
    }
    pending = next
  }
  return tables
}

export function buildWorldLayout(input: WorldInput): WorldLayout {
  const extras = input.world
  const all = [...input.cards, ...(extras?.sessionCards ?? []), ...(extras?.subAgentCards ?? [])]
  const byPane = new Map(all.map((card) => [card.paneKey, card]))
  const taskSubAgents = new Set((extras?.subAgentCards ?? []).map((card) => card.paneKey))
  // Why: a parent link alone (e.g. the PM dispatched it) doesn't make a helper. Anything with a
  // pane of its own is placed by where it runs (문서함 → staff seat, worktree → project desk);
  // only pane-less Task subagents stand at a high table by their parent.
  const isJunior = (card: DashboardCard): boolean =>
    taskSubAgents.has(card.paneKey) && Boolean(card.parentPaneKey && byPane.has(card.parentPaneKey))
  const builder: LayoutBuilder = { floors: [], residents: [], nextPod: new Map() }
  const works = extras?.works ?? []
  const workIds = new Set(works.map((work) => work.id))

  const common = input.cards.filter(
    (card) => !isJunior(card) && !(card.workId && workIds.has(card.workId))
  )
  placeCommonFloor(builder, common)
  const hiddenWorks = placeWorkFloors(builder, works, {
    projectCards: input.cards.filter((card) => !isJunior(card)),
    sessionCards: (extras?.sessionCards ?? []).filter((card) => !isJunior(card)),
    pmDesk
  })
  const juniorTables = placeJuniors(builder, all.filter(isJunior))
  const activeFloors = new Set(
    builder.residents.filter((r) => isActiveCard(r.card)).map((r) => r.floor)
  )
  for (const floor of builder.floors) {
    floor.active = activeFloors.has(floor.index)
  }
  return { floors: builder.floors, residents: builder.residents, juniorTables, hiddenWorks }
}

/** Short label for a character's name tag. */
export function residentDisplayName(card: DashboardCard): string {
  return card.displayName?.trim() || `${card.agentType} · ${card.worktreeName}`
}
