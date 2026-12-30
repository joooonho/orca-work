/**
 * Render budget for crowded offices: distant characters drop to a blocky stand-in,
 * only the nearest name tags/bubbles are drawn, and quality follows frame time.
 */

export type CharacterLod = 'full' | 'simple'

/** Metres a character must come back inside the LOD distance before it upgrades. */
const LOD_HYSTERESIS = 3

/** Hysteresis keeps characters near the threshold from flickering between models. */
export function characterLod(
  distance: number,
  current: CharacterLod,
  lodDistance: number,
  pinned: boolean
): CharacterLod {
  if (pinned) {
    return 'full'
  }
  if (current === 'full') {
    return distance > lodDistance ? 'simple' : 'full'
  }
  return distance < lodDistance - LOD_HYSTERESIS ? 'full' : 'simple'
}

export type LabelCandidate = { id: string; distance: number; pinned: boolean }

const nearestFirst = (a: LabelCandidate, b: LabelCandidate): number =>
  a.distance - b.distance || a.id.localeCompare(b.id)

/** Pinned (selected / needs attention) always show; then the nearest `cap` others. */
export function pickLabeled(candidates: readonly LabelCandidate[], cap: number): Set<string> {
  const picked = new Set<string>()
  const rest: LabelCandidate[] = []
  for (const c of candidates) {
    if (c.pinned) {
      picked.add(c.id)
    } else {
      rest.push(c)
    }
  }
  rest.sort(nearestFirst)
  for (const c of rest.slice(0, Math.max(0, cap))) {
    picked.add(c.id)
  }
  return picked
}

export type QualityTier = {
  name: 'high' | 'medium' | 'low'
  dpr: number
  shadows: boolean
  labelCap: number
  lodDistance: number
  /** Most characters drawn with the full rig at once (nearest first). */
  fullCap: number
}

// Why: 'high' (dpr 1.5, PCF shadows) is unreachable from INITIAL_QUALITY_FACTOR; it stays for
// a future opt-in setting.
const TIERS: readonly QualityTier[] = [
  { name: 'high', dpr: 1.5, shadows: true, labelCap: 24, lodDistance: 40, fullCap: 60 },
  { name: 'medium', dpr: 1, shadows: false, labelCap: 14, lodDistance: 30, fullCap: 32 },
  { name: 'low', dpr: 0.7, shadows: false, labelCap: 8, lodDistance: 22, fullCap: 16 }
]

/** Map drei PerformanceMonitor's 0..1 factor (1 = smooth) to a quality tier. */
export function qualityForFactor(factor: number): QualityTier {
  if (factor >= 0.7) {
    return TIERS[0]
  }
  return factor >= 0.35 ? TIERS[1] : TIERS[2]
}

/**
 * Factor the office opens at: the medium tier (dpr 1, no shadows). Why: opening at 'high'
 * drew the heaviest settings until PerformanceMonitor reacted. Quality only steps down;
 * three slow sampling windows (0.6 → 0.3) reach 'low'.
 */
export const INITIAL_QUALITY_FACTOR = 0.6
const INITIAL_TIER = qualityForFactor(INITIAL_QUALITY_FACTOR)

/**
 * Full-detail radius for the current view. Inside a floor everything on that storey at the
 * default framing (~30m away, 36m floor diagonal) stays full; the tier only adds headroom.
 * The exterior shot keeps the tier distance so far-away agents use the stand-in.
 */
export const FLOOR_VIEW_LOD_DISTANCE = 68

export function viewLodDistance(tier: QualityTier, floorView: boolean): number {
  return floorView ? Math.max(tier.lodDistance, FLOOR_VIEW_LOD_DISTANCE) : tier.lodDistance
}

/**
 * Per-frame label arbitration: characters report their camera distance during a
 * frame and read the result committed from the previous frame (one-frame lag
 * keeps it to a single sort per frame).
 */
export class LabelBudget {
  cap = INITIAL_TIER.labelCap
  lodDistance = INITIAL_TIER.lodDistance
  fullCap = INITIAL_TIER.fullCap
  // Why: every visible agent reports every frame; pooled reports, reused sets and one sort
  // for both caps keep the commit allocation-free.
  private reports: LabelCandidate[] = []
  private reported = 0
  private ranked: LabelCandidate[] = []
  private allowed = new Set<string>()
  private full = new Set<string>()

  report(id: string, distance: number, pinned: boolean): void {
    const slot = this.reports[this.reported]
    if (slot) {
      slot.id = id
      slot.distance = distance
      slot.pinned = pinned
    } else {
      this.reports.push({ id, distance, pinned })
    }
    this.reported++
  }

  /** Same picks as pickLabeled(reports, cap) and pickLabeled(reports, fullCap). */
  commit(): void {
    this.allowed.clear()
    this.full.clear()
    const ranked = this.ranked
    ranked.length = 0
    for (let i = 0; i < this.reported; i++) {
      const c = this.reports[i]
      if (c.pinned) {
        this.allowed.add(c.id)
        this.full.add(c.id)
      } else {
        ranked.push(c)
      }
    }
    ranked.sort(nearestFirst)
    for (let i = 0; i < ranked.length; i++) {
      if (i < this.cap) {
        this.allowed.add(ranked[i].id)
      }
      if (i < this.fullCap) {
        this.full.add(ranked[i].id)
      }
    }
    this.reported = 0
  }

  /** Within the nearest-N full-rig cap (pinned always). */
  allowsFull(id: string): boolean {
    return this.full.has(id)
  }

  allows(id: string): boolean {
    return this.allowed.has(id)
  }
}
