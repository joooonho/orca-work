import { normalizeExecutionHostId } from './execution-host'
import { normalizeIntakeProvenance } from './intake-provenance'
import { sanitizeRepoIcon } from './repo-icon'
import type { IntakeProvenance } from './intake-types'
import type { Repo, ProjectGroup, ProjectGroupCreatedFrom } from './types'
import { normalizeWorkStatus, type WorkStatus } from './work-status'
import { normalizeWorkLinkedSources, type WorkLinkedSource } from './work-linked-sources'

export const UNGROUPED_PROJECT_GROUP_KEY = 'project-group:ungrouped'

// Why: keyed by the union, so tsc fails here when a new createdFrom value is not listed.
const PROJECT_GROUP_CREATED_FROM: Record<ProjectGroupCreatedFrom, true> = {
  manual: true,
  'folder-scan': true,
  migration: true,
  intake: true
}

function normalizeProjectGroupCreatedFrom(value: unknown): ProjectGroupCreatedFrom {
  return typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(PROJECT_GROUP_CREATED_FROM, value)
    ? (value as ProjectGroupCreatedFrom)
    : 'manual'
}

/** Why: folder-scan/migration groups are imported folders, not Works; intake Works are made for the user. */
export function isWorkGroup(group: Pick<ProjectGroup, 'createdFrom'>): boolean {
  return group.createdFrom === 'manual' || group.createdFrom === 'intake'
}

function createProjectGroupId(): string {
  const randomUUID = globalThis.crypto?.randomUUID
  if (randomUUID) {
    return randomUUID.call(globalThis.crypto)
  }
  return `project-group-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function normalizeProjectGroupName(name: string, fallback = 'Untitled group'): string {
  const trimmed = name.trim()
  return trimmed.length > 0 ? trimmed : fallback
}

/** Trims, drops blanks and duplicates; order is kept because the PM reads it as a priority list. */
export function normalizeReferenceFolderPaths(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const seen = new Set<string>()
  for (const entry of raw) {
    if (typeof entry !== 'string') {
      continue
    }
    const trimmed = entry.trim()
    if (trimmed.length > 0) {
      seen.add(trimmed)
    }
  }
  return [...seen]
}

const WORK_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/** Accepts only `YYYY-MM-DD`; anything else (blank, slashes, epoch numbers) is dropped. */
export function normalizeWorkDate(raw: unknown): string | undefined {
  if (typeof raw !== 'string') {
    return undefined
  }
  const trimmed = raw.trim()
  return WORK_DATE_PATTERN.test(trimmed) ? trimmed : undefined
}

export function createProjectGroup(input: {
  name: string
  parentPath?: string | null
  connectionId?: string | null
  parentGroupId?: string | null
  createdFrom: ProjectGroupCreatedFrom
  status?: WorkStatus
  intakeProvenance?: IntakeProvenance
  linkedSources?: WorkLinkedSource[]
  tabOrder: number
  now?: number
}): ProjectGroup {
  const now = input.now ?? Date.now()
  const status = normalizeWorkStatus(input.status)
  const intakeProvenance = normalizeIntakeProvenance(input.intakeProvenance)
  const linkedSources = normalizeWorkLinkedSources(input.linkedSources)
  return {
    id: createProjectGroupId(),
    name: normalizeProjectGroupName(input.name),
    parentPath: input.parentPath ?? null,
    connectionId: input.connectionId ?? null,
    parentGroupId: input.parentGroupId ?? null,
    createdFrom: input.createdFrom,
    tabOrder: input.tabOrder,
    isCollapsed: false,
    color: null,
    createdAt: now,
    updatedAt: now,
    ...(status ? { status } : {}),
    ...(intakeProvenance ? { intakeProvenance } : {}),
    ...(linkedSources.length > 0 ? { linkedSources } : {})
  }
}

export function normalizeProjectGroups(value: unknown): ProjectGroup[] {
  if (!Array.isArray(value)) {
    return []
  }
  const groups: ProjectGroup[] = []
  const seen = new Set<string>()
  for (const candidate of value) {
    if (!candidate || typeof candidate !== 'object') {
      continue
    }
    const raw = candidate as Partial<ProjectGroup>
    if (typeof raw.id !== 'string' || seen.has(raw.id)) {
      continue
    }
    seen.add(raw.id)
    const now = Date.now()
    const executionHostId = normalizeExecutionHostId(raw.executionHostId)
    const referenceFolderPaths = normalizeReferenceFolderPaths(raw.referenceFolderPaths)
    const startDate = normalizeWorkDate(raw.startDate)
    const dueDate = normalizeWorkDate(raw.dueDate)
    const status = normalizeWorkStatus(raw.status)
    const intakeProvenance = normalizeIntakeProvenance(raw.intakeProvenance)
    const linkedSources = normalizeWorkLinkedSources(raw.linkedSources)
    const icon = sanitizeRepoIcon(raw.icon)
    groups.push({
      id: raw.id,
      name: normalizeProjectGroupName(typeof raw.name === 'string' ? raw.name : ''),
      parentPath: typeof raw.parentPath === 'string' ? raw.parentPath : null,
      connectionId:
        typeof raw.connectionId === 'string'
          ? raw.connectionId
          : raw.connectionId === null
            ? null
            : null,
      parentGroupId: typeof raw.parentGroupId === 'string' ? raw.parentGroupId : null,
      createdFrom: normalizeProjectGroupCreatedFrom(raw.createdFrom),
      tabOrder:
        typeof raw.tabOrder === 'number' && Number.isFinite(raw.tabOrder) ? raw.tabOrder : 0,
      isCollapsed: raw.isCollapsed === true,
      color: typeof raw.color === 'string' ? raw.color : null,
      createdAt:
        typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now,
      updatedAt:
        typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
      // Why: runtime-owned groups otherwise look local after persistence reload.
      ...(executionHostId ? { executionHostId } : {}),
      ...(referenceFolderPaths.length > 0 ? { referenceFolderPaths } : {}),
      ...(startDate ? { startDate } : {}),
      ...(dueDate ? { dueDate } : {}),
      ...(status ? { status } : {}),
      ...(intakeProvenance ? { intakeProvenance } : {}),
      ...(linkedSources.length > 0 ? { linkedSources } : {}),
      ...(icon ? { icon } : {})
    })
  }
  groups.sort(
    (left, right) => left.tabOrder - right.tabOrder || left.name.localeCompare(right.name)
  )
  const groupIds = new Set(groups.map((group) => group.id))
  for (const group of groups) {
    if (group.parentGroupId === group.id || !groupIds.has(group.parentGroupId ?? '')) {
      group.parentGroupId = null
    }
  }
  return groups
}

export function clearMissingProjectGroupMemberships(repos: Repo[], groups: ProjectGroup[]): Repo[] {
  const groupIds = new Set(groups.map((group) => group.id))
  return repos.map((repo) =>
    repo.projectGroupId && !groupIds.has(repo.projectGroupId)
      ? { ...repo, projectGroupId: null }
      : repo
  )
}

export function getProjectGroupSubtreeIds(
  groups: readonly Pick<ProjectGroup, 'id' | 'parentGroupId'>[],
  rootGroupId: string
): Set<string> {
  const childGroupsByParentId = new Map<string, string[]>()
  for (const group of groups) {
    if (!group.parentGroupId) {
      continue
    }
    const children = childGroupsByParentId.get(group.parentGroupId) ?? []
    children.push(group.id)
    childGroupsByParentId.set(group.parentGroupId, children)
  }

  const subtreeIds = new Set<string>()
  const pending = [rootGroupId]
  while (pending.length > 0) {
    const groupId = pending.pop()!
    if (subtreeIds.has(groupId)) {
      continue
    }
    subtreeIds.add(groupId)
    // Why: imported project-group trees can be very wide; `push(...children)`
    // can exceed V8's argument limit while collecting descendants.
    for (const childGroupId of childGroupsByParentId.get(groupId) ?? []) {
      pending.push(childGroupId)
    }
  }
  return subtreeIds
}

/** Manual rank for a project inside a group bucket. Explicit
 *  `projectGroupOrder` wins; otherwise fall back to global repo order so drag
 *  midpoint math and sidebar sorting stay aligned. */
export function getEffectiveProjectGroupManualRank(
  repo: Pick<Repo, 'id' | 'projectGroupOrder'> | undefined,
  repoOrderRankById?: ReadonlyMap<string, number>,
  siblingFallbackIndex?: number
): number {
  if (!repo) {
    return Number.POSITIVE_INFINITY
  }
  const order = repo.projectGroupOrder
  if (typeof order === 'number' && Number.isFinite(order)) {
    return order
  }
  const repoRank = repoOrderRankById?.get(repo.id)
  if (repoRank !== undefined) {
    return repoRank * 1000
  }
  if (siblingFallbackIndex !== undefined) {
    return siblingFallbackIndex * 1000
  }
  return Number.POSITIVE_INFINITY
}

export function getNextProjectGroupOrder(repos: readonly Repo[], groupId: string | null): number {
  let max = -1
  for (const repo of repos) {
    if ((repo.projectGroupId ?? null) !== groupId) {
      continue
    }
    const order = repo.projectGroupOrder
    if (typeof order === 'number' && Number.isFinite(order)) {
      max = Math.max(max, order)
    }
  }
  return max + 1
}
