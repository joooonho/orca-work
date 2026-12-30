/**
 * Which closed-storey windows are lit (pure, so it is testable without three).
 * One row of tall panes per face; a working storey lights every pane, a resting one none.
 */

/** Mullion spacing shared with the open floor's `WindowWall`. */
export const FACADE_PANE_SPACING = 2.4

/** Panes along one face, matching `WindowWall`'s `Math.round(length / 2.4)`. */
export function facadePaneCount(length: number): number {
  return Math.max(1, Math.round(length / FACADE_PANE_SPACING))
}

/** Lit panes on a face: all of them once anyone works, none otherwise. */
export function facadeLitCount(panes: number, working: number): number {
  if (Math.round(working) <= 0 || panes <= 0) {
    return 0
  }
  return panes
}

export type PaneRange = { start: number; end: number }

/** Contiguous lit block centred on the face; `end` is exclusive (start === end means dark). */
export function facadeLitRange(panes: number, lit: number): PaneRange {
  const count = Math.max(0, Math.min(panes, lit))
  const start = Math.floor((panes - count) / 2)
  return { start, end: start + count }
}

/** Night pane brightness spread: lit panes keep one warm white but vary this much in level. */
export const FACADE_PANE_LEVEL_MIN = 0.86
export const FACADE_PANE_LEVEL_MAX = 1

/** Stable 0..1 value per pane index and salt (integer hash, so no per-frame flicker). */
function paneNoise(index: number, salt: number): number {
  let h = Math.imul((index | 0) ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 0xffffffff
}

/** Light level of one lit pane, in [FACADE_PANE_LEVEL_MIN, FACADE_PANE_LEVEL_MAX]. */
export function facadePaneLevel(index: number): number {
  return (
    FACADE_PANE_LEVEL_MIN + (FACADE_PANE_LEVEL_MAX - FACADE_PANE_LEVEL_MIN) * paneNoise(index, 1)
  )
}

/** Desk/partition silhouette height inside one pane, as a 0..1 share of the pane height. */
export const FACADE_DESK_SHARE_MIN = 0.2
export const FACADE_DESK_SHARE_MAX = 0.3

export function facadeDeskShare(index: number): number {
  return (
    FACADE_DESK_SHARE_MIN + (FACADE_DESK_SHARE_MAX - FACADE_DESK_SHARE_MIN) * paneNoise(index, 2)
  )
}
