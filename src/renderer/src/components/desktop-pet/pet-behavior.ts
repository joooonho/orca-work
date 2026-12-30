import type { DesktopPetState } from '../../../../shared/desktop-pet-skin'
import type { DesktopPetSnapshot } from '../../../../shared/desktop-pet-snapshot'

export const CELEBRATE_MS = 3000
/** After the last activity the pet keeps wandering this long, then sleeps. */
export const AWAKE_AFTER_ACTIVITY_MS = 2 * 60 * 1000

export type PetMoodInput = {
  snapshot: DesktopPetSnapshot | null
  now: number
  celebrateUntil: number
  lastActiveAt: number
}

/**
 * The state the pet should show, before idle wandering is layered on:
 * needs-me > celebrate > working > awake idle > sleeping.
 */
export function selectPetMoodState(input: PetMoodInput): DesktopPetState {
  const counts = input.snapshot?.counts
  if (counts && counts.attention > 0) {
    return 'attention'
  }
  if (input.now < input.celebrateUntil) {
    return 'celebrate'
  }
  if (counts && counts.working > 0) {
    return 'working'
  }
  if (
    (counts && counts.unseenDone > 0) ||
    input.now - input.lastActiveAt < AWAKE_AFTER_ACTIVITY_MS
  ) {
    return 'idle'
  }
  return 'sleeping'
}

/** A finished agent appeared since the previous snapshot. */
export function shouldCelebrate(
  previous: DesktopPetSnapshot | null,
  next: DesktopPetSnapshot
): boolean {
  return previous !== null && next.counts.unseenDone > previous.counts.unseenDone
}

/** Badge text: needs-me and unseen-done counts, capped for the tiny badge. */
export function petBadgeCounts(snapshot: DesktopPetSnapshot | null): {
  attention: string | null
  done: string | null
} {
  const fmt = (n: number): string | null => (n <= 0 ? null : n > 99 ? '99+' : String(n))
  return {
    attention: fmt(snapshot?.counts.attention ?? 0),
    done: fmt(snapshot?.counts.unseenDone ?? 0)
  }
}

/** One step of horizontal walking; bounces at the work-area edges. */
export function stepWalk(
  x: number,
  direction: 1 | -1,
  speedPxPerSec: number,
  dtMs: number,
  minX: number,
  maxX: number
): { x: number; direction: 1 | -1 } {
  let next = x + direction * speedPxPerSec * (dtMs / 1000)
  let dir = direction
  if (next >= maxX) {
    next = maxX
    dir = -1
  } else if (next <= minX) {
    next = minX
    dir = 1
  }
  return { x: next, direction: dir }
}
