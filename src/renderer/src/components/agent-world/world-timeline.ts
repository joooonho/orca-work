import type { DashboardCard, DashboardCardDotState } from '../../../../shared/dashboard-snapshot'

/**
 * In-memory day timeline for replay: status changes plus the world events
 * (talks, meetings, messenger posts). Bounded by age and count so a long
 * session never grows without limit; nothing is written to disk.
 */

export type TimelineEvent =
  | { kind: 'status'; id: string; state: DashboardCardDotState }
  | { kind: 'message'; from: string; to: string; text: string; reply: string; call?: boolean }
  | { kind: 'meeting'; ids: string[]; topic: string; room?: 'pm' | 'boardroom' }
  | { kind: 'room-post'; id: string; text: string; workId?: string }

export type TimelineEntry = { seq: number; at: number; event: TimelineEvent }

export const TIMELINE_MAX_EVENTS = 5000
export const TIMELINE_MAX_AGE_MS = 24 * 60 * 60 * 1000

export class WorldTimeline {
  private entries: TimelineEntry[] = []
  private seq = 0
  private lastStatus = new Map<string, DashboardCardDotState>()

  constructor(
    private readonly maxEvents = TIMELINE_MAX_EVENTS,
    private readonly maxAgeMs = TIMELINE_MAX_AGE_MS
  ) {}

  record(at: number, event: TimelineEvent): void {
    // Why: keep entries sorted even if the wall clock steps back, so lookups can binary-search.
    const last = this.entries.at(-1)
    this.entries.push({ seq: ++this.seq, at: last ? Math.max(at, last.at) : at, event })
    this.prune()
  }

  /** Record a status event for every card whose state differs from the last one seen. */
  recordStatuses(
    cards: readonly Pick<DashboardCard, 'paneKey' | 'dotState'>[],
    at: number
  ): number {
    let recorded = 0
    for (const card of cards) {
      if (this.lastStatus.get(card.paneKey) !== card.dotState) {
        this.lastStatus.set(card.paneKey, card.dotState)
        this.record(at, { kind: 'status', id: card.paneKey, state: card.dotState })
        recorded += 1
      }
    }
    return recorded
  }

  get size(): number {
    return this.entries.length
  }

  get start(): number | null {
    return this.entries[0]?.at ?? null
  }

  get end(): number | null {
    return this.entries.at(-1)?.at ?? null
  }

  all(): readonly TimelineEntry[] {
    return this.entries
  }

  /** Entries with `from < at <= to`. */
  between(from: number, to: number): TimelineEntry[] {
    const first = this.firstAfter(from)
    const out: TimelineEntry[] = []
    for (let i = first; i < this.entries.length && this.entries[i].at <= to; i++) {
      out.push(this.entries[i])
    }
    return out
  }

  /** Each agent's last recorded status at or before `at`. */
  statusesAt(at: number): Map<string, DashboardCardDotState> {
    const statuses = new Map<string, DashboardCardDotState>()
    for (const entry of this.entries) {
      if (entry.at > at) {
        break
      }
      if (entry.event.kind === 'status') {
        statuses.set(entry.event.id, entry.event.state)
      }
    }
    return statuses
  }

  /** When each agent's status at `at` was recorded (entries are only written on change). */
  statusStartsAt(at: number): Map<string, number> {
    const starts = new Map<string, number>()
    for (const entry of this.entries) {
      if (entry.at > at) {
        break
      }
      if (entry.event.kind === 'status') {
        starts.set(entry.event.id, entry.at)
      }
    }
    return starts
  }

  private firstAfter(at: number): number {
    let lo = 0
    let hi = this.entries.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.entries[mid].at <= at) {
        lo = mid + 1
      } else {
        hi = mid
      }
    }
    return lo
  }

  private prune(): void {
    const newest = this.entries.at(-1)?.at ?? 0
    let cut = Math.max(0, this.entries.length - this.maxEvents)
    while (cut < this.entries.length && newest - this.entries[cut].at > this.maxAgeMs) {
      cut += 1
    }
    if (cut > 0) {
      this.entries.splice(0, cut)
    }
  }
}

/** Cards as they were at the replay time; agents with no recorded status keep their live one. */
export function withStatuses<T extends Pick<DashboardCard, 'paneKey' | 'dotState'>>(
  cards: readonly T[],
  statuses: ReadonlyMap<string, DashboardCardDotState>
): T[] {
  return cards.map((card) => {
    const state = statuses.get(card.paneKey)
    return state && state !== card.dotState ? { ...card, dotState: state } : card
  })
}
