import { REPO_COLORS } from './constants'
import { normalizeRepoBadgeColor } from './repo-badge-color'
import type { ProjectGroup } from './types'

/** Colors handed out automatically; neutral is skipped so auto-colored Works stay distinguishable. */
export const WORK_AUTO_COLORS: readonly string[] = REPO_COLORS.slice(1)

/** Least-used auto color among existing Works (ties resolve in palette order). */
export function pickNextWorkColor(groups: readonly Pick<ProjectGroup, 'color'>[]): string {
  const counts = new Map(WORK_AUTO_COLORS.map((color) => [color, 0]))
  for (const group of groups) {
    const color = normalizeRepoBadgeColor(group.color)
    if (color && counts.has(color)) {
      counts.set(color, (counts.get(color) ?? 0) + 1)
    }
  }
  let best = WORK_AUTO_COLORS[0]
  for (const color of WORK_AUTO_COLORS) {
    if ((counts.get(color) ?? 0) < (counts.get(best) ?? 0)) {
      best = color
    }
  }
  return best
}

/**
 * Black or white text for a hex background, by relative luminance (WCAG). Why:
 * the palette includes yellow, where white text is unreadable.
 */
export function workColorForeground(hex: string): '#ffffff' | '#111111' {
  const normalized = normalizeRepoBadgeColor(hex)
  if (!normalized) {
    return '#ffffff'
  }
  const channel = (offset: number) => {
    const value = Number.parseInt(normalized.slice(offset, offset + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
  return luminance > 0.45 ? '#111111' : '#ffffff'
}
