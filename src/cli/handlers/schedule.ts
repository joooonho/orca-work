import type { ProjectGroup, ScheduleItem } from '../../shared/types'
import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { getOptionalStringFlag, getRequiredStringFlag } from '../flags'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { getScheduleItemState, type ScheduleItemState } from '../../shared/schedule-items'
import { todayIsoDate } from '../../shared/work-schedule'
import { resolveCallerIdentity } from '../caller-identity'

export type ScheduleListEntry = ScheduleItem & {
  state: ScheduleItemState
  workName: string | null
}

export function decorateScheduleItems(
  items: readonly ScheduleItem[],
  groups: readonly Pick<ProjectGroup, 'id' | 'name'>[],
  today = todayIsoDate()
): ScheduleListEntry[] {
  const nameById = new Map(groups.map((group) => [group.id, group.name]))
  return items.map((item) => ({
    ...item,
    state: getScheduleItemState(item, today),
    workName: item.projectGroupId ? (nameById.get(item.projectGroupId) ?? null) : null
  }))
}

export function formatScheduleLine(entry: ScheduleListEntry): string {
  const box = entry.done ? '[x]' : entry.state === 'overdue' ? '[!]' : '[ ]'
  const when = entry.time ? `${entry.date} ${entry.time}` : `${entry.date}      `
  const work = entry.workName ? `  (Work: ${entry.workName})` : ''
  return `${box} ${when}  ${entry.title}${work}  id:${entry.id}`
}

function formatScheduleList(result: { items: ScheduleListEntry[] }): string {
  return result.items.length === 0
    ? '(no schedule items)'
    : result.items.map(formatScheduleLine).join('\n')
}

function requireItemId(flags: Map<string, string | boolean>): string {
  return getRequiredStringFlag(flags, 'id')
}

/** `--work` wins; inside a Work terminal the PM's own Work is the default so `schedule add` files under it. */
async function resolveWorkFlag(
  flags: Map<string, string | boolean>,
  client: RuntimeClient
): Promise<string | undefined> {
  const explicit = getOptionalStringFlag(flags, 'work')
  if (explicit) {
    return explicit
  }
  const identity = await resolveCallerIdentity(client, { explicitFlagHint: '--work <groupId>' })
  return identity.projectGroupId ?? undefined
}

async function listGroups(client: RuntimeClient): Promise<ProjectGroup[]> {
  const groups = await client.call<{ groups: ProjectGroup[] }>('projectGroup.list')
  return groups.result.groups
}

async function setDone(
  { flags, client, json }: Parameters<CommandHandler>[0],
  done: boolean
): Promise<void> {
  const scheduleItemId = requireItemId(flags)
  const result = await client.call<{ item: ScheduleItem | null }>('scheduleItem.update', {
    scheduleItemId,
    updates: { done }
  })
  if (!result.result.item) {
    throw new RuntimeClientError('not_found', `No schedule item with id ${scheduleItemId}`)
  }
  const [entry] = decorateScheduleItems([result.result.item], await listGroups(client))
  printResult({ ...result, result: entry }, json, formatScheduleLine)
}

export const SCHEDULE_HANDLERS: Record<string, CommandHandler> = {
  'schedule list': async ({ flags, client, json }) => {
    const projectGroupId = await resolveWorkFlag(flags, client)
    const [items, groups] = await Promise.all([
      client.call<{ items: ScheduleItem[] }>('scheduleItem.list', {
        ...(projectGroupId ? { projectGroupId } : {}),
        ...(getOptionalStringFlag(flags, 'from')
          ? { from: getOptionalStringFlag(flags, 'from') }
          : {}),
        ...(getOptionalStringFlag(flags, 'to') ? { to: getOptionalStringFlag(flags, 'to') } : {})
      }),
      listGroups(client)
    ])
    const openOnly = flags.get('open') === true
    const entries = decorateScheduleItems(items.result.items, groups).filter(
      (entry) => !openOnly || !entry.done
    )
    printResult({ ...items, result: { items: entries } }, json, formatScheduleList)
  },
  'schedule add': async ({ flags, client, json }) => {
    const projectGroupId = await resolveWorkFlag(flags, client)
    const result = await client.call<{ item: ScheduleItem }>('scheduleItem.create', {
      title: getRequiredStringFlag(flags, 'title'),
      date: getRequiredStringFlag(flags, 'date'),
      ...(getOptionalStringFlag(flags, 'time')
        ? { time: getOptionalStringFlag(flags, 'time') }
        : {}),
      ...(projectGroupId ? { projectGroupId } : {}),
      ...(getOptionalStringFlag(flags, 'note')
        ? { note: getOptionalStringFlag(flags, 'note') }
        : {})
    })
    const [entry] = decorateScheduleItems([result.result.item], await listGroups(client))
    printResult({ ...result, result: entry }, json, formatScheduleLine)
  },
  'schedule done': (ctx) => setDone(ctx, true),
  'schedule reopen': (ctx) => setDone(ctx, false),
  'schedule rm': async ({ flags, client, json }) => {
    const scheduleItemId = requireItemId(flags)
    const result = await client.call<{ deleted: boolean }>('scheduleItem.delete', {
      scheduleItemId
    })
    printResult(result, json, (value) =>
      value.deleted ? `removed ${scheduleItemId}` : `no schedule item with id ${scheduleItemId}`
    )
  }
}
