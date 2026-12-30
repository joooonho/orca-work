import type { ProjectGroup, ScheduleItem } from './types'
import { normalizeIntakeProvenance } from './intake-provenance'
import { normalizeWorkDate } from './project-groups'
import { normalizeRepoBadgeColor } from './repo-badge-color'
import { DEFAULT_REPO_BADGE_COLOR } from './constants'

const SCHEDULE_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

export type ScheduleItemState = 'done' | 'overdue' | 'today' | 'upcoming'

export function normalizeScheduleTime(raw: unknown): string | undefined {
  if (typeof raw !== 'string') {
    return undefined
  }
  const trimmed = raw.trim()
  return SCHEDULE_TIME_PATTERN.test(trimmed) ? trimmed : undefined
}

export function normalizeScheduleItemTitle(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : ''
}

/**
 * Drops malformed items and detaches (never deletes) items whose Work no longer
 * exists — a "reply by Friday" outlives the Work it was filed under.
 */
export function normalizeScheduleItems(
  value: unknown,
  projectGroups: readonly Pick<ProjectGroup, 'id'>[]
): ScheduleItem[] {
  if (!Array.isArray(value)) {
    return []
  }
  const groupIds = new Set(projectGroups.map((group) => group.id))
  const items: ScheduleItem[] = []
  const seen = new Set<string>()
  for (const candidate of value) {
    if (!candidate || typeof candidate !== 'object') {
      continue
    }
    const raw = candidate as Partial<ScheduleItem>
    const title = normalizeScheduleItemTitle(raw.title)
    const date = normalizeWorkDate(raw.date)
    if (typeof raw.id !== 'string' || raw.id.length === 0 || seen.has(raw.id) || !title || !date) {
      continue
    }
    seen.add(raw.id)
    const time = normalizeScheduleTime(raw.time)
    const note = typeof raw.note === 'string' && raw.note.trim().length > 0 ? raw.note : undefined
    const intakeProvenance = normalizeIntakeProvenance(raw.intakeProvenance)
    const now = Date.now()
    items.push({
      id: raw.id,
      title,
      date,
      ...(time ? { time } : {}),
      projectGroupId:
        typeof raw.projectGroupId === 'string' && groupIds.has(raw.projectGroupId)
          ? raw.projectGroupId
          : null,
      ...(note ? { note } : {}),
      ...(normalizeRepoBadgeColor(raw.color) ? { color: normalizeRepoBadgeColor(raw.color)! } : {}),
      done: raw.done === true,
      ...(Number.isInteger(raw.sortOrder) ? { sortOrder: raw.sortOrder as number } : {}),
      ...(intakeProvenance ? { intakeProvenance } : {}),
      createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : now
    })
  }
  return items
}

/** Google-Calendar model: an item's own color wins, else its Work's, else the neutral grey — every chip has a dot. */
export function resolveScheduleItemColor(
  item: Pick<ScheduleItem, 'color'>,
  group: Pick<ProjectGroup, 'color'> | undefined
): string {
  return item.color ?? group?.color ?? DEFAULT_REPO_BADGE_COLOR
}

/** Time is deliberately ignored: on a day-grained calendar "today 14:00 has passed" is still today. */
export function getScheduleItemState(
  item: Pick<ScheduleItem, 'date' | 'done'>,
  today: string
): ScheduleItemState {
  if (item.done) {
    return 'done'
  }
  if (item.date < today) {
    return 'overdue'
  }
  return item.date === today ? 'today' : 'upcoming'
}

/**
 * Date order; within a day manually ordered items first (by `sortOrder` — the user's
 * placement beats the clock, timed items included), then timed items by time, then
 * all-day items by title.
 */
export function sortScheduleItems(items: readonly ScheduleItem[]): ScheduleItem[] {
  return [...items].sort((left, right) => {
    if (left.date !== right.date) {
      return left.date.localeCompare(right.date)
    }
    if (left.sortOrder !== undefined || right.sortOrder !== undefined) {
      if (left.sortOrder === undefined) {
        return 1
      }
      if (right.sortOrder === undefined) {
        return -1
      }
      if (left.sortOrder !== right.sortOrder) {
        return left.sortOrder - right.sortOrder
      }
    }
    if (left.time && right.time) {
      return left.time.localeCompare(right.time) || left.title.localeCompare(right.title)
    }
    if (left.time !== right.time) {
      return left.time ? -1 : 1
    }
    return left.title.localeCompare(right.title)
  })
}

export function selectScheduleItemsOnDate(
  items: readonly ScheduleItem[],
  isoDate: string
): ScheduleItem[] {
  return sortScheduleItems(items.filter((item) => item.date === isoDate))
}

/**
 * Persists a drag-and-drop order for one day: `orderedIds` is the day's full new order.
 * Returns only the entries whose `sortOrder` must change. Ids from other days are ignored.
 */
export function reorderScheduleItemsInDay(
  items: readonly ScheduleItem[],
  isoDate: string,
  orderedIds: readonly string[]
): { id: string; sortOrder: number }[] {
  const day = selectScheduleItemsOnDate(items, isoDate)
  const byId = new Map(day.map((item) => [item.id, item]))
  const ordered = orderedIds.filter((id) => byId.has(id))
  // Why: anything the caller left out keeps its relative place at the end, so a stale list can't drop items.
  for (const item of day) {
    if (!ordered.includes(item.id)) {
      ordered.push(item.id)
    }
  }
  return ordered
    .map((id, sortOrder) => ({ id, sortOrder }))
    .filter(({ id, sortOrder }) => byId.get(id)?.sortOrder !== sortOrder)
}

export function selectOpenScheduleItemsForWork(
  items: readonly ScheduleItem[],
  groupId: string
): ScheduleItem[] {
  return sortScheduleItems(items.filter((item) => item.projectGroupId === groupId && !item.done))
}

export function selectScheduleItemsInRange(
  items: readonly ScheduleItem[],
  range: { from?: string; to?: string }
): ScheduleItem[] {
  return sortScheduleItems(
    items.filter(
      (item) => (!range.from || item.date >= range.from) && (!range.to || item.date <= range.to)
    )
  )
}
