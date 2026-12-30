/* eslint-disable max-lines -- Why: sidebar row construction keeps every grouping mode in one pure module so reveal, virtualized rendering, and tests share the same flat row contract. */
import { CircleX, FolderTree, List, Pin } from 'lucide-react'
import type React from 'react'
import type {
  DetectedWorktree,
  Project,
  ProjectHostSetup,
  FolderWorkspace,
  Repo,
  ProjectGroup,
  ProjectOrderBy,
  Worktree,
  WorktreeLineage,
  WorkspaceStatusDefinition
} from '../../../../shared/types'
import { branchName } from '../../lib/git-utils'
import {
  getWorkspaceStatus,
  getWorkspaceStatusFromGroupKey,
  getWorkspaceStatusGroupKey,
  getWorkspaceStatusVisualMeta
} from './workspace-status'
import {
  ConductorDoneIcon,
  ConductorProgressIcon,
  ConductorReviewIcon
} from './workspace-status-icons'
import {
  getEffectiveProjectGroupManualRank,
  UNGROUPED_PROJECT_GROUP_KEY
} from '../../../../shared/project-groups'
import { cloneDefaultWorkspaceStatuses } from '../../../../shared/workspace-statuses'
import { isWorkVisibleInLnb } from '../../../../shared/work-lnb-order'
import { compareWorksWithRanks } from './work-recent-order'
import { getWorkQuietProjectsRowKey, splitQuietWorkProjects } from './work-quiet-projects'
import type { AppState } from '../../store/types'
import { getGitHubPRCacheKey, getLegacyGitHubPRCacheKey } from '../../store/slices/github-cache-key'
import { getRepoDisplayLabelKey, getRepoDisplayLabelsByPath } from '@/lib/repo-display-labels'
import { translate } from '@/i18n/i18n'
import {
  getExecutionHostLabel,
  LOCAL_EXECUTION_HOST_ID,
  getRepoExecutionHostId,
  getWorktreeExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host'
import { parseWslUncPath } from '../../../../shared/wsl-paths'
import {
  groupsByWorktreeMembership,
  showsFolderWorkspacesWithoutParentPath,
  usesProjectGroupTree,
  usesRepoSectionRows
} from './work-grouping-mode'
import { isWindowsAbsolutePathLike } from '../../../../shared/cross-platform-path'

export { branchName }

export type WorktreeGroupBy = 'none' | 'workspace-status' | 'repo' | 'pr-status' | 'work'
export type PinnedWorktreeDisplayPolicy = 'single-location' | 'duplicate-in-groups'

export function getPinnedWorktreeDisplayPolicy(
  settings?: { showPinnedWorktreesInGroups?: boolean } | null
): PinnedWorktreeDisplayPolicy {
  return settings?.showPinnedWorktreesInGroups === true ? 'duplicate-in-groups' : 'single-location'
}

export type GroupHeaderRow = {
  type: 'header'
  key: string
  label: string
  count: number
  tone: string
  icon?: React.ComponentType<{ className?: string }>
  repo?: Repo
  projectGroup?: ProjectGroup | { id: null; name: 'Ungrouped'; tabOrder: number }
  projectGroupDepth?: number
  /** Set on a repo section rendered inside a Work: its worktrees are that Work's members. */
  workGroupId?: string
  hostId?: ExecutionHostId
  hostWorktreeCounts?: ReadonlyMap<ExecutionHostId, number>
  hostWorktreeIds?: ReadonlyMap<ExecutionHostId, readonly string[]>
  worktreeIds?: readonly string[]
}

export type WorktreeRow = {
  type: 'item'
  rowKey: string
  sectionKey: string
  worktree: Worktree
  repo: Repo | undefined
  depth: number
  groupDepth: number
  lineageTrail: boolean[]
  isLastLineageChild: boolean
  lineageChildCount: number
  lineageGroupKey?: string
  lineageCollapsed?: boolean
  hostContextLabel?: string
  /** A Work's one-worktree project drawn without its header; the card carries the project identity. */
  standaloneProject?: boolean
}

export type ImportedWorktreesCardCandidate = {
  repo: Repo
  hiddenWorktrees: DetectedWorktree[]
}

export type ImportedWorktreesCardRow = {
  type: 'imported-worktrees-card'
  key: string
  repo: Repo
  hiddenWorktrees: DetectedWorktree[]
  placement: 'repo-group' | 'pinned-fallback'
}

export type NewExternalWorktreesInboxCandidate = {
  repo: Repo
  inboxWorktrees: DetectedWorktree[]
}

export type NewExternalWorktreesInboxRow = {
  type: 'new-external-worktrees-inbox'
  key: string
  repo: Repo
  inboxWorktrees: DetectedWorktree[]
}

export type PendingCreationRow = {
  type: 'pending-creation'
  key: string
  creationId: string
  repo: Repo | undefined
}

export type FolderWorkspaceRow = {
  type: 'folder-workspace'
  key: string
  folderWorkspace: FolderWorkspace
  projectGroup: ProjectGroup
  depth: number
  groupDepth: number
}

/** Minimal shape buildRows needs for an in-flight create. Deliberately not the
 *  full PendingWorktreeCreation: row identity depends only on which creates
 *  exist and their repo, so callers can subscribe on this stable shape and keep
 *  progress-field churn (phase/loaderVisible) from rebuilding the whole list. */
export type PendingCreationRef = {
  creationId: string
  repoId: string
  /** Work ("일") the create was started from; its progress row renders in that Work's section. */
  workGroupId?: string
}

/**
 * The one row that stays visible when projects are hidden: without it a hidden
 * project has no way back, since projects have no counterpart to the Work list.
 */
/**
 * Toggle key for the hidden-projects row. Present in `collapsedGroups` means
 * EXPANDED here, inverted against every other key: the row starts closed,
 * because hiding a project and then listing it anyway defeats the purpose.
 */
export const HIDDEN_PROJECTS_ROW_KEY = 'hidden-projects:expanded'

export type HiddenProjectsRow = {
  type: 'hidden-projects'
  key: string
  repos: Repo[]
  expanded: boolean
  /** Set when the row folds a Work's quiet projects rather than user-hidden ones. */
  quietWorkGroupId?: string
  groupDepth?: number
}

/** Worktrees whose project a Work must not fold; null turns folding off. */
export type WorkProjectFolding = {
  forcedVisibleWorktreeIds: ReadonlySet<string>
}

export type Row =
  | GroupHeaderRow
  | WorktreeRow
  | ImportedWorktreesCardRow
  | NewExternalWorktreesInboxRow
  | PendingCreationRow
  | FolderWorkspaceRow
  | HiddenProjectsRow

function buildPendingCreationRow(
  creation: PendingCreationRef,
  repoMap: Map<string, Repo>
): PendingCreationRow {
  return {
    type: 'pending-creation',
    key: `pending:${creation.creationId}`,
    creationId: creation.creationId,
    repo: repoMap.get(creation.repoId)
  }
}

type OrderedGroupEntry = [string, WorktreeGroupEntry]

export type ProjectGroupingModel = {
  projects: readonly Project[]
  projectHostSetups: readonly ProjectHostSetup[]
}

type WorktreeGroupEntry = {
  label: string
  items: Worktree[]
  repo?: Repo
  repoIds: Set<string>
  /** See {@link GroupHeaderRow.workGroupId}. */
  workGroupId?: string
}

export function getWorkRepoSectionKey(workGroupId: string, repoSectionKey: string): string {
  return `work:${workGroupId}/${repoSectionKey}`
}

/**
 * Work mode: a repo section is split into one section per Work its worktrees
 * belong to, plus (when any remain) one unaffiliated section under the original
 * key. Repos without worktrees stay unaffiliated so they are not lost.
 */
/**
 * Splits the unaffiliated tail into what stays on screen and what the counter
 * row holds. Hiding applies to Work grouping only: inside a Work a project is
 * governed by that Work's status, and other modes have no Work concept at all.
 */
function splitHiddenTailProjects(
  entries: readonly OrderedGroupEntry[],
  groupBy: WorktreeGroupBy
): { visible: OrderedGroupEntry[]; hidden: OrderedGroupEntry[] } {
  if (!groupsByWorktreeMembership(groupBy)) {
    return { visible: [...entries], hidden: [] }
  }
  const visible: OrderedGroupEntry[] = []
  const hidden: OrderedGroupEntry[] = []
  for (const entry of entries) {
    if (entry[1].repo?.isHiddenInSidebar === true) {
      hidden.push(entry)
    } else {
      visible.push(entry)
    }
  }
  return { visible, hidden }
}

function splitRepoSectionsByWorkMembership(
  entries: readonly OrderedGroupEntry[]
): Map<string | null, OrderedGroupEntry[]> {
  const result = new Map<string | null, OrderedGroupEntry[]>()
  const push = (groupId: string | null, entry: OrderedGroupEntry): void => {
    const list = result.get(groupId) ?? []
    list.push(entry)
    result.set(groupId, list)
  }
  for (const [key, group] of entries) {
    const itemsByGroupId = new Map<string | null, Worktree[]>()
    for (const worktree of group.items) {
      const groupId = worktree.projectGroupId ?? null
      const items = itemsByGroupId.get(groupId) ?? []
      items.push(worktree)
      itemsByGroupId.set(groupId, items)
    }
    if (itemsByGroupId.size === 0) {
      push(null, [key, group])
      continue
    }
    for (const [groupId, items] of itemsByGroupId) {
      if (groupId === null) {
        push(null, [key, { ...group, items }])
      } else {
        push(groupId, [
          getWorkRepoSectionKey(groupId, key),
          { ...group, items, workGroupId: groupId }
        ])
      }
    }
  }
  return result
}

type ProjectGroupingIndex = {
  projectById: Map<string, Project>
  setupByRepoId: Map<string, ProjectHostSetup>
  projectIdsRequiringSetupGroups: Set<string>
}

const projectGroupingIndexCache = new WeakMap<ProjectGroupingModel, ProjectGroupingIndex | null>()

// Why: `provisioned` setups are ephemeral recipe-created runtime copies that
// nest under the project header; every other method is a real user checkout. See #5374.
function isDistinctUserCheckout(setup: ProjectHostSetup): boolean {
  return setup.setupMethod !== 'provisioned'
}

function getProjectSetupSurfaceKey(setup: ProjectHostSetup): string {
  const wslPath = parseWslUncPath(setup.path)
  if (wslPath) {
    // Why: Windows host and WSL on one machine are separate execution surfaces;
    // only duplicate checkouts within one surface make project grouping ambiguous.
    return `${setup.projectId}::${setup.hostId}::wsl:${wslPath.distro.toLowerCase()}`
  }
  if (isWindowsAbsolutePathLike(setup.path)) {
    return `${setup.projectId}::${setup.hostId}::windows-host`
  }
  return `${setup.projectId}::${setup.hostId}::default`
}

function buildProjectGroupingIndex(model?: ProjectGroupingModel): ProjectGroupingIndex | null {
  if (!model) {
    return null
  }
  const cached = projectGroupingIndexCache.get(model)
  if (cached !== undefined) {
    return cached
  }
  const projects = model.projects ?? []
  const projectHostSetups = model.projectHostSetups ?? []
  if (projects.length === 0 || projectHostSetups.length === 0) {
    projectGroupingIndexCache.set(model, null)
    return null
  }
  // Count real user checkouts per host surface (provisioned copies excluded so
  // they keep nesting); more than one on a surface makes that project ambiguous.
  const checkoutsByProjectSurface = new Map<string, { projectId: string; count: number }>()
  for (const setup of projectHostSetups) {
    if (!isDistinctUserCheckout(setup)) {
      continue
    }
    const key = getProjectSetupSurfaceKey(setup)
    const existing = checkoutsByProjectSurface.get(key)
    if (existing) {
      existing.count += 1
    } else {
      checkoutsByProjectSurface.set(key, { projectId: setup.projectId, count: 1 })
    }
  }
  const projectIdsRequiringSetupGroups = new Set<string>()
  for (const { projectId, count } of checkoutsByProjectSurface.values()) {
    if (count > 1) {
      projectIdsRequiringSetupGroups.add(projectId)
    }
  }
  const index = {
    projectById: new Map(projects.map((project) => [project.id, project])),
    setupByRepoId: new Map(projectHostSetups.map((setup) => [setup.repoId, setup])),
    projectIdsRequiringSetupGroups
  }
  projectGroupingIndexCache.set(model, index)
  return index
}

export type ProjectHeaderRevealTarget = {
  key: string
  label: string
  repo?: Repo
  projectId?: string
}

function getProjectGroupingForRepo(
  repoId: string,
  repoMap: Map<string, Repo>,
  projectIndex: ProjectGroupingIndex | null
): ProjectHeaderRevealTarget {
  const repo = repoMap.get(repoId)
  const setup = projectIndex?.setupByRepoId.get(repoId)
  const project = setup ? projectIndex?.projectById.get(setup.projectId) : undefined
  if (!setup || !project) {
    return {
      key: `repo:${repoId}`,
      label: repo?.displayName ?? 'Unknown',
      repo
    }
  }
  if (
    projectIndex?.projectIdsRequiringSetupGroups.has(setup.projectId) &&
    isDistinctUserCheckout(setup)
  ) {
    // Why: independent user checkouts of one project on the same host surface
    // can't be safely merged, so each keeps its own sidebar entry. See #5374.
    return {
      key: `project:${project.id}::setup:${repoId}`,
      label: repo?.displayName ?? setup.displayName,
      repo,
      projectId: project.id
    }
  }
  // Why: provisioned runtime copies and non-ambiguous checkouts follow project
  // identity rather than path-scoped setup identity, so they stay in one project.
  return {
    key: `project:${project.id}`,
    label: project.displayName,
    repo,
    projectId: project.id
  }
}

export function getProjectHeaderRevealTarget(
  repoId: string,
  repoMap: Map<string, Repo>,
  projectGrouping?: ProjectGroupingModel
): ProjectHeaderRevealTarget {
  return getProjectGroupingForRepo(repoId, repoMap, buildProjectGroupingIndex(projectGrouping))
}

function addRepoIdToGroup(group: WorktreeGroupEntry, repoId: string): void {
  group.repoIds.add(repoId)
}

export type PRGroupKey = 'done' | 'in-review' | 'in-progress' | 'closed'

export const PR_GROUP_ORDER: PRGroupKey[] = ['done', 'in-review', 'in-progress', 'closed']

export const PR_GROUP_META: Record<
  PRGroupKey,
  {
    label: string
    icon: React.ComponentType<{ className?: string }>
    tone: string
  }
> = {
  done: {
    get label() {
      return translate('auto.components.sidebar.worktree.list.groups.5076efc3d2', 'Done')
    },
    icon: ConductorDoneIcon,
    tone: 'text-[#c7a594]'
  },
  'in-review': {
    get label() {
      return translate('auto.components.sidebar.worktree.list.groups.6798dc7c94', 'In review')
    },
    icon: ConductorReviewIcon,
    tone: 'text-[#16a34a]'
  },
  'in-progress': {
    get label() {
      return translate('auto.components.sidebar.worktree.list.groups.7c2f009786', 'In progress')
    },
    icon: ConductorProgressIcon,
    tone: 'text-[#d4a300]'
  },
  closed: {
    get label() {
      return translate('auto.components.sidebar.worktree.list.groups.682ed5d551', 'Closed')
    },
    icon: CircleX,
    tone: 'text-zinc-600 dark:text-zinc-300'
  }
}

export const PROJECT_GROUP_META = {
  tone: 'text-foreground',
  icon: FolderTree
} as const

export function getProjectGroupHeaderKey(groupId: string | null): string {
  return groupId ? `project-group:${groupId}` : UNGROUPED_PROJECT_GROUP_KEY
}

export const PINNED_GROUP_KEY = 'pinned'

export const PINNED_GROUP_META = {
  get label() {
    return translate('auto.components.sidebar.worktree.list.groups.4aeefc5996', 'Pinned')
  },
  tone: 'text-foreground',
  icon: Pin
} as const

export const ALL_GROUP_KEY = 'all'

export const ALL_GROUP_META = {
  get label() {
    return translate('auto.components.sidebar.worktree.list.groups.0ed04075b8', 'All')
  },
  tone: 'text-foreground',
  icon: List
} as const

export const LINEAGE_GROUP_PREFIX = 'lineage:'

export function getLineageGroupKey(worktreeId: string): string {
  return `${LINEAGE_GROUP_PREFIX}${worktreeId}`
}

export type LineageRenderInfo =
  | { state: 'none' }
  | { state: 'valid'; lineage: WorktreeLineage; parent: Worktree }
  | { state: 'missing'; lineage: WorktreeLineage }

export function getLineageRenderInfo(
  worktree: Worktree,
  lineageById: Record<string, WorktreeLineage>,
  worktreeMap: Map<string, Worktree>
): LineageRenderInfo {
  const lineage = lineageById[worktree.id]
  if (!lineage) {
    return { state: 'none' }
  }
  const parent = worktreeMap.get(lineage.parentWorktreeId)
  if (
    !parent ||
    worktree.instanceId !== lineage.worktreeInstanceId ||
    parent.instanceId !== lineage.parentWorktreeInstanceId
  ) {
    return { state: 'missing', lineage }
  }
  return { state: 'valid', lineage, parent }
}
export function getPRGroupKey(
  worktree: Worktree,
  repoMap: Map<string, Repo>,
  prCache: Record<string, unknown> | null,
  settings?: AppState['settings']
): PRGroupKey {
  const repo = repoMap.get(worktree.repoId)
  const branch = branchName(worktree.branch)
  const repoScopedCacheKey =
    repo && branch
      ? getGitHubPRCacheKey(
          repo.path,
          repo.id,
          branch,
          settings,
          repo.connectionId,
          repo.executionHostId,
          true
        )
      : ''
  const canUseLegacyPRCache = repo !== undefined && !repo.connectionId && !repo.executionHostId
  const legacyRepoScopedCacheKey =
    canUseLegacyPRCache && branch ? getLegacyGitHubPRCacheKey(repo.path, repo.id, branch) : ''
  const legacyPathScopedCacheKey =
    canUseLegacyPRCache && branch ? getLegacyGitHubPRCacheKey(repo.path, undefined, branch) : ''
  // Why: PR refreshes now write repo-id scoped entries; legacy path entries may
  // still exist from persisted cache, but must not override fresher repo data.
  const prEntry = prCache
    ? ((repoScopedCacheKey
        ? (prCache[repoScopedCacheKey] as { data?: { state?: string } } | undefined)
        : undefined) ??
      (legacyRepoScopedCacheKey
        ? (prCache[legacyRepoScopedCacheKey] as { data?: { state?: string } } | undefined)
        : undefined) ??
      (legacyPathScopedCacheKey
        ? (prCache[legacyPathScopedCacheKey] as { data?: { state?: string } } | undefined)
        : undefined))
    : undefined
  const pr = prEntry?.data

  if (!pr) {
    return 'in-progress'
  }
  if (pr.state === 'merged') {
    return 'done'
  }
  if (pr.state === 'closed') {
    return 'closed'
  }
  if (pr.state === 'draft') {
    return 'in-progress'
  }
  return 'in-review'
}

/**
 * Emit a "Pinned" header + its items into `result`.
 *
 * Why: the dedicated Pinned section is always present for pinned worktrees;
 * the display policy decides whether their natural group rows also render.
 */
function emitPinnedGroup(
  worktrees: Worktree[],
  repoMap: Map<string, Repo>,
  defaultHostId: ExecutionHostId,
  collapsedGroups: Set<string>,
  renderedNaturalAnchorRepoIds: ReadonlySet<string>,
  importedWorktreesByRepo: ReadonlyMap<string, ImportedWorktreesCardCandidate>,
  allowImportedFallback: boolean,
  result: Row[]
): void {
  const pinned = worktrees.filter((w) => w.isPinned)
  if (pinned.length === 0) {
    return
  }
  const hostWorktreeCounts = new Map<ExecutionHostId, number>()
  const hostWorktreeIds = new Map<ExecutionHostId, string[]>()
  const pinnedRepoOrder: string[] = []
  const seenPinnedRepoIds = new Set<string>()
  for (const worktree of pinned) {
    const hostId = getWorktreeExecutionHostId(worktree, repoMap.get(worktree.repoId), defaultHostId)
    hostWorktreeCounts.set(hostId, (hostWorktreeCounts.get(hostId) ?? 0) + 1)
    const hostIds = hostWorktreeIds.get(hostId) ?? []
    hostIds.push(worktree.id)
    hostWorktreeIds.set(hostId, hostIds)
    if (!seenPinnedRepoIds.has(worktree.repoId)) {
      pinnedRepoOrder.push(worktree.repoId)
      seenPinnedRepoIds.add(worktree.repoId)
    }
  }

  result.push({
    type: 'header',
    key: PINNED_GROUP_KEY,
    label: PINNED_GROUP_META.label,
    count: pinned.length,
    tone: PINNED_GROUP_META.tone,
    icon: PINNED_GROUP_META.icon,
    hostWorktreeCounts,
    hostWorktreeIds,
    worktreeIds: pinned.map((worktree) => worktree.id)
  })
  if (collapsedGroups.has(PINNED_GROUP_KEY)) {
    for (const repoId of pinnedRepoOrder) {
      const candidate = importedWorktreesByRepo.get(repoId)
      if (allowImportedFallback && candidate && !renderedNaturalAnchorRepoIds.has(repoId)) {
        result.push(buildImportedWorktreesCardRow(candidate, 'pinned-fallback'))
      }
    }
  } else {
    const lastPinnedIndexByRepoId = new Map<string, number>()
    pinned.forEach((worktree, index) => lastPinnedIndexByRepoId.set(worktree.repoId, index))
    for (const [index, worktree] of pinned.entries()) {
      result.push(
        buildWorktreeRow(worktree, repoMap, {
          rowKey: `${PINNED_GROUP_KEY}:${worktree.id}`,
          sectionKey: PINNED_GROUP_KEY,
          depth: 0,
          groupDepth: 0,
          lineageTrail: [],
          isLastLineageChild: false,
          lineageChildCount: 0,
          lineageCollapsed: false
        })
      )
      const candidate = importedWorktreesByRepo.get(worktree.repoId)
      if (
        allowImportedFallback &&
        candidate &&
        !renderedNaturalAnchorRepoIds.has(worktree.repoId) &&
        lastPinnedIndexByRepoId.get(worktree.repoId) === index
      ) {
        result.push(buildImportedWorktreesCardRow(candidate, 'pinned-fallback'))
      }
    }
  }
}

function buildImportedWorktreesCardRow(
  candidate: ImportedWorktreesCardCandidate,
  placement: ImportedWorktreesCardRow['placement']
): ImportedWorktreesCardRow {
  return {
    type: 'imported-worktrees-card',
    key: `imported-worktrees-card:${placement}:${candidate.repo.id}`,
    repo: candidate.repo,
    hiddenWorktrees: candidate.hiddenWorktrees,
    placement
  }
}

function buildNewExternalWorktreesInboxRow(
  candidate: NewExternalWorktreesInboxCandidate
): NewExternalWorktreesInboxRow {
  return {
    type: 'new-external-worktrees-inbox',
    key: `new-external-worktrees-inbox:${candidate.repo.id}`,
    repo: candidate.repo,
    inboxWorktrees: candidate.inboxWorktrees
  }
}

function buildWorktreeRow(
  worktree: Worktree,
  repoMap: Map<string, Repo>,
  options: {
    rowKey: string
    sectionKey: string
    depth: number
    groupDepth: number
    lineageTrail: boolean[]
    isLastLineageChild: boolean
    lineageChildCount: number
    lineageCollapsed: boolean
    hostContextLabel?: string
    standaloneProject?: boolean
  }
): WorktreeRow {
  return {
    type: 'item',
    rowKey: options.rowKey,
    sectionKey: options.sectionKey,
    worktree,
    repo: repoMap.get(worktree.repoId),
    depth: options.depth,
    groupDepth: options.groupDepth,
    lineageTrail: options.lineageTrail,
    isLastLineageChild: options.isLastLineageChild,
    lineageChildCount: options.lineageChildCount,
    ...(options.hostContextLabel ? { hostContextLabel: options.hostContextLabel } : {}),
    ...(options.standaloneProject ? { standaloneProject: true } : {}),
    ...(options.lineageChildCount > 0 ? { lineageGroupKey: getLineageGroupKey(worktree.id) } : {}),
    ...(options.lineageChildCount > 0 ? { lineageCollapsed: options.lineageCollapsed } : {})
  }
}

function appendWorktreeRows(
  result: Row[],
  worktrees: Worktree[],
  repoMap: Map<string, Repo>,
  lineageById: Record<string, WorktreeLineage>,
  worktreeMap: Map<string, Worktree>,
  options: {
    nestLineage: boolean
    collapsedGroups: Set<string>
    groupDepth: number
    sectionKey: string
    hostContextLabelByRepoId?: ReadonlyMap<string, string>
    standaloneProject?: boolean
  }
): void {
  const {
    nestLineage,
    collapsedGroups,
    groupDepth,
    sectionKey,
    hostContextLabelByRepoId,
    standaloneProject
  } = options
  if (!nestLineage) {
    for (const worktree of worktrees) {
      result.push(
        buildWorktreeRow(worktree, repoMap, {
          rowKey: `${sectionKey}:${worktree.id}`,
          sectionKey,
          depth: 0,
          groupDepth,
          lineageTrail: [],
          isLastLineageChild: false,
          lineageChildCount: 0,
          lineageCollapsed: false,
          hostContextLabel: hostContextLabelByRepoId?.get(worktree.repoId),
          standaloneProject
        })
      )
    }
    return
  }

  const visibleIds = new Set(worktrees.map((worktree) => worktree.id))
  const childrenByParentId = new Map<string, Worktree[]>()
  const childIds = new Set<string>()
  for (const worktree of worktrees) {
    const lineage = getLineageRenderInfo(worktree, lineageById, worktreeMap)
    if (lineage.state !== 'valid' || !visibleIds.has(lineage.parent.id)) {
      continue
    }
    childIds.add(worktree.id)
    const children = childrenByParentId.get(lineage.parent.id) ?? []
    children.push(worktree)
    childrenByParentId.set(lineage.parent.id, children)
  }

  const emitted = new Set<string>()
  const emit = (
    worktree: Worktree,
    depth: number,
    lineageTrail: boolean[],
    isLastChild: boolean
  ): void => {
    if (emitted.has(worktree.id)) {
      return
    }
    const children = childrenByParentId.get(worktree.id) ?? []
    const lineageGroupKey = getLineageGroupKey(worktree.id)
    const lineageCollapsed = collapsedGroups.has(lineageGroupKey)
    emitted.add(worktree.id)
    result.push(
      buildWorktreeRow(worktree, repoMap, {
        rowKey: `${sectionKey}:${worktree.id}`,
        sectionKey,
        depth,
        groupDepth,
        lineageTrail,
        isLastLineageChild: isLastChild,
        lineageChildCount: children.length,
        lineageCollapsed,
        hostContextLabel: hostContextLabelByRepoId?.get(worktree.repoId),
        standaloneProject
      })
    )
    if (lineageCollapsed) {
      return
    }
    children.forEach((child, index) => {
      emit(
        child,
        depth + 1,
        [...lineageTrail, index < children.length - 1],
        index === children.length - 1
      )
    })
  }

  const roots = worktrees.filter((worktree) => !childIds.has(worktree.id))
  for (const [index, worktree] of roots.entries()) {
    emit(worktree, 0, [], index === roots.length - 1)
  }
  if (roots.length === 0) {
    for (const worktree of worktrees) {
      if (!emitted.has(worktree.id)) {
        // Why: malformed cyclic lineage should not hide every participant.
        // Render any leftovers as roots rather than recursing forever.
        emit(worktree, 0, [], true)
      }
    }
  }
}

function getRepoHostLabel(
  repoId: string,
  repoMap: Map<string, Repo>,
  projectIndex: ProjectGroupingIndex | null,
  hostLabelById: ReadonlyMap<string, string> | undefined
): string | null {
  const setup = projectIndex?.setupByRepoId.get(repoId)
  if (setup) {
    return hostLabelById?.get(setup.hostId) ?? getExecutionHostLabel(setup.hostId)
  }
  const repo = repoMap.get(repoId)
  if (!repo) {
    return null
  }
  const hostId = getRepoExecutionHostId(repo)
  return hostLabelById?.get(hostId) ?? getExecutionHostLabel(hostId)
}

function getMixedHostContextLabels(
  group: WorktreeGroupEntry,
  repoMap: Map<string, Repo>,
  projectIndex: ProjectGroupingIndex | null,
  hostLabelById: ReadonlyMap<string, string> | undefined
): Map<string, string> | undefined {
  const labelsByRepoId = new Map<string, string>()
  const uniqueLabels = new Set<string>()
  for (const repoId of group.repoIds) {
    const label = getRepoHostLabel(repoId, repoMap, projectIndex, hostLabelById)
    if (!label) {
      continue
    }
    labelsByRepoId.set(repoId, label)
    uniqueLabels.add(label)
  }
  return uniqueLabels.size > 1 ? labelsByRepoId : undefined
}

function getHostWorktreeCounts(
  worktrees: readonly Worktree[],
  repoMap: Map<string, Repo>,
  defaultHostId: ExecutionHostId
): Map<ExecutionHostId, number> | undefined {
  if (worktrees.length === 0) {
    return undefined
  }
  const counts = new Map<ExecutionHostId, number>()
  const seenWorktreeIds = new Set<string>()
  for (const worktree of worktrees) {
    if (seenWorktreeIds.has(worktree.id)) {
      continue
    }
    seenWorktreeIds.add(worktree.id)
    const hostId = getWorktreeExecutionHostId(worktree, repoMap.get(worktree.repoId), defaultHostId)
    counts.set(hostId, (counts.get(hostId) ?? 0) + 1)
  }
  return counts
}

function getHostWorktreeIds(
  worktrees: readonly Worktree[],
  repoMap: Map<string, Repo>,
  defaultHostId: ExecutionHostId
): Map<ExecutionHostId, string[]> | undefined {
  if (worktrees.length === 0) {
    return undefined
  }
  const idsByHost = new Map<ExecutionHostId, string[]>()
  const seenWorktreeIds = new Set<string>()
  for (const worktree of worktrees) {
    if (seenWorktreeIds.has(worktree.id)) {
      continue
    }
    seenWorktreeIds.add(worktree.id)
    const hostId = getWorktreeExecutionHostId(worktree, repoMap.get(worktree.repoId), defaultHostId)
    const ids = idsByHost.get(hostId) ?? []
    ids.push(worktree.id)
    idsByHost.set(hostId, ids)
  }
  return idsByHost
}

function getRenderedNaturalAnchorRepoIds({
  groupBy,
  worktrees,
  repoMap,
  prCache,
  collapsedGroups,
  workspaceStatuses,
  settings,
  projectGrouping
}: {
  groupBy: WorktreeGroupBy
  worktrees: readonly Worktree[]
  repoMap: Map<string, Repo>
  prCache: Record<string, unknown> | null
  collapsedGroups: ReadonlySet<string>
  workspaceStatuses: readonly WorkspaceStatusDefinition[]
  settings?: AppState['settings']
  projectGrouping?: ProjectGroupingModel
}): Set<string> {
  const renderedRepoIds = new Set<string>()
  if (groupBy === 'none') {
    if (!collapsedGroups.has(ALL_GROUP_KEY)) {
      for (const worktree of worktrees) {
        renderedRepoIds.add(worktree.repoId)
      }
    }
    return renderedRepoIds
  }
  if (usesRepoSectionRows(groupBy)) {
    for (const worktree of worktrees) {
      renderedRepoIds.add(worktree.repoId)
    }
    return renderedRepoIds
  }
  for (const worktree of worktrees) {
    const groupKey = getGroupKeyForWorktree(
      groupBy,
      worktree,
      repoMap,
      prCache,
      workspaceStatuses,
      settings,
      projectGrouping
    )
    if (groupKey && !collapsedGroups.has(groupKey)) {
      renderedRepoIds.add(worktree.repoId)
    }
  }
  return renderedRepoIds
}

function orderMainWorktreeFirst(worktrees: Worktree[]): Worktree[] {
  const mainWorktrees = worktrees.filter((worktree) => worktree.isMainWorktree)
  if (mainWorktrees.length === 0) {
    return worktrees
  }
  // Why: project groups are scanned by repo; keep the repo's canonical
  // workspace anchored even when dynamic sorts rank a child workspace first.
  return [...mainWorktrees, ...worktrees.filter((worktree) => !worktree.isMainWorktree)]
}

function withRepoSectionDisplayLabels(entries: readonly OrderedGroupEntry[]): OrderedGroupEntry[] {
  const repos = entries
    .map((entry) => entry[1].repo)
    .filter((repo): repo is Repo => repo !== undefined)
  if (repos.length < 2) {
    return [...entries]
  }
  const labelsByPath = getRepoDisplayLabelsByPath(repos)
  return entries.map(([key, group]) => [
    key,
    group.repo
      ? { ...group, label: labelsByPath.get(getRepoDisplayLabelKey(group.repo)) ?? group.label }
      : group
  ])
}

/**
 * Recent rank for a project header. `hasActivity` projects (at least one
 * visible worktree) always sort before fallback projects, regardless of the
 * numeric values — a placeholder's `addedAt` must never outrank real activity.
 * Within each tier, higher timestamps come first.
 */
type RecentRank = { hasActivity: boolean; ts: number }

function recentRankForEntry(entry: OrderedGroupEntry): RecentRank {
  let max = Number.NEGATIVE_INFINITY
  for (const worktree of entry[1].items) {
    if (worktree.lastActivityAt > max) {
      max = worktree.lastActivityAt
    }
  }
  if (max !== Number.NEGATIVE_INFINITY) {
    // Why: Recent must be timestamp-based, not encounter order — the incoming
    // array is no longer pre-sorted by recency once decoupled from sortBy.
    return { hasActivity: true, ts: max }
  }
  const addedAt = entry[1].repo?.addedAt
  return {
    hasActivity: false,
    ts: typeof addedAt === 'number' ? addedAt : Number.NEGATIVE_INFINITY
  }
}

function compareRecentRank(a: RecentRank, b: RecentRank): number {
  if (a.hasActivity !== b.hasActivity) {
    return a.hasActivity ? -1 : 1
  }
  return b.ts - a.ts
}

function manualRankForEntry(
  entry: OrderedGroupEntry,
  repoOrder: Map<string, number> | undefined
): number {
  const key = entry[0]
  const repoIds =
    entry[1].repoIds.size > 0
      ? [...entry[1].repoIds]
      : [key.startsWith('repo:') ? key.slice('repo:'.length) : key]
  let rank = Number.POSITIVE_INFINITY
  for (const repoId of repoIds) {
    const repoRank = repoOrder?.get(repoId)
    if (repoRank !== undefined && repoRank < rank) {
      rank = repoRank
    }
  }
  return rank
}

function getManualOrderAnchorRepo(
  group: WorktreeGroupEntry,
  repoMap: Map<string, Repo>,
  repoOrder: Map<string, number> | undefined
): Repo | undefined {
  let anchor = group.repo
  let anchorRank = anchor ? (repoOrder?.get(anchor.id) ?? Number.POSITIVE_INFINITY) : undefined
  for (const repoId of group.repoIds) {
    const repo = repoMap.get(repoId)
    if (!repo) {
      continue
    }
    const rank = repoOrder?.get(repoId) ?? Number.POSITIVE_INFINITY
    if (!anchor || rank < (anchorRank ?? Number.POSITIVE_INFINITY)) {
      anchor = repo
      anchorRank = rank
    }
  }
  return anchor
}

/**
 * Order project header entries by the user's project-order preference. Manual
 * follows the canonical repoOrder; Recent follows each project's most recent
 * visible workspace activity (descending), with empty/imported-only projects
 * sorting after active ones, then by manual rank, then label.
 */
function sortProjectEntries(
  entries: OrderedGroupEntry[],
  projectOrderBy: ProjectOrderBy,
  repoOrder: Map<string, number> | undefined
): OrderedGroupEntry[] {
  if (projectOrderBy === 'recent') {
    return [...entries].sort((a, b) => {
      const byRecent = compareRecentRank(recentRankForEntry(a), recentRankForEntry(b))
      if (byRecent !== 0) {
        return byRecent
      }
      const ma = manualRankForEntry(a, repoOrder)
      const mb = manualRankForEntry(b, repoOrder)
      if (ma !== mb) {
        return ma - mb
      }
      return a[1].label.localeCompare(b[1].label)
    })
  }
  if (!repoOrder) {
    return entries
  }
  return [...entries].sort((a, b) => {
    const ra = manualRankForEntry(a, repoOrder)
    const rb = manualRankForEntry(b, repoOrder)
    if (ra !== rb) {
      return ra - rb
    }
    return a[1].label.localeCompare(b[1].label)
  })
}

/**
 * Build the flat row list consumed by the virtualizer.
 * Extracted here to keep WorktreeList.tsx under the line-count lint limit.
 */
export function buildRows(
  groupBy: WorktreeGroupBy,
  worktrees: Worktree[],
  repoMap: Map<string, Repo>,
  prCache: Record<string, unknown> | null,
  collapsedGroups: Set<string>,
  repoOrder?: Map<string, number>,
  workspaceStatuses: readonly WorkspaceStatusDefinition[] = cloneDefaultWorkspaceStatuses(),
  projectOrderBy: ProjectOrderBy = 'manual',
  lineageById: Record<string, WorktreeLineage> = {},
  worktreeMap: Map<string, Worktree> = new Map(
    worktrees.map((worktree) => [worktree.id, worktree])
  ),
  nestLineage = false,
  settings?: AppState['settings'],
  projectGroups: readonly ProjectGroup[] = [],
  placeholderRepoIds: ReadonlySet<string> = new Set(),
  importedWorktreesByRepo: ReadonlyMap<string, ImportedWorktreesCardCandidate> = new Map(),
  newExternalWorktreesInboxByRepo: ReadonlyMap<
    string,
    NewExternalWorktreesInboxCandidate
  > = new Map(),
  pendingCreations: readonly PendingCreationRef[] = [],
  projectGrouping?: ProjectGroupingModel,
  folderWorkspaces: readonly FolderWorkspace[] = [],
  hostLabelById?: ReadonlyMap<string, string>,
  defaultHostId: ExecutionHostId = LOCAL_EXECUTION_HOST_ID,
  pinnedDisplayPolicy: PinnedWorktreeDisplayPolicy = getPinnedWorktreeDisplayPolicy(settings),
  /** Frozen 'recent' Work ranks from WorktreeList; null/undefined = manual Work order. */
  workOrderRanks: ReadonlyMap<string, number> | null = null,
  workProjectFolding: WorkProjectFolding | null = null
): Row[] {
  const result: Row[] = []
  const projectIndex = buildProjectGroupingIndex(projectGrouping)

  const pendingByRepo = new Map<string, PendingCreationRef[]>()
  for (const creation of pendingCreations) {
    const list = pendingByRepo.get(creation.repoId) ?? []
    list.push(creation)
    pendingByRepo.set(creation.repoId, list)
  }
  // Why: `<workGroupId>::<repoId>` of every rendered Work repo section; a Work-targeted
  // pending row moves there only when the section exists, else it stays unaffiliated.
  const workRepoSectionKeys = new Set<string>()
  const hasWorkSectionFor = (creation: PendingCreationRef): boolean =>
    creation.workGroupId !== undefined &&
    workRepoSectionKeys.has(`${creation.workGroupId}::${creation.repoId}`)

  // Why: groupings without repo sections have nowhere to nest an in-progress
  // create, so surface them at the very top (where the old global strip sat)
  // rather than dropping them. Repo-section modes nest them under their repo below.
  if (!usesRepoSectionRows(groupBy) && pendingCreations.length > 0) {
    for (const creation of pendingCreations) {
      result.push(buildPendingCreationRow(creation, repoMap))
    }
  }

  const naturalWorktrees =
    pinnedDisplayPolicy === 'duplicate-in-groups'
      ? worktrees
      : worktrees.filter((worktree) => !worktree.isPinned)
  const renderedNaturalAnchorRepoIds = getRenderedNaturalAnchorRepoIds({
    groupBy,
    worktrees: naturalWorktrees,
    repoMap,
    prCache,
    collapsedGroups,
    workspaceStatuses,
    settings,
    projectGrouping
  })
  emitPinnedGroup(
    worktrees,
    repoMap,
    defaultHostId,
    collapsedGroups,
    renderedNaturalAnchorRepoIds,
    importedWorktreesByRepo,
    !usesRepoSectionRows(groupBy),
    result
  )
  if (groupBy === 'none') {
    if (naturalWorktrees.length > 0) {
      result.push({
        type: 'header',
        key: ALL_GROUP_KEY,
        label: ALL_GROUP_META.label,
        count: naturalWorktrees.length,
        tone: ALL_GROUP_META.tone,
        icon: ALL_GROUP_META.icon,
        hostWorktreeCounts: getHostWorktreeCounts(naturalWorktrees, repoMap, defaultHostId),
        hostWorktreeIds: getHostWorktreeIds(naturalWorktrees, repoMap, defaultHostId),
        worktreeIds: naturalWorktrees.map((worktree) => worktree.id)
      })
      if (!collapsedGroups.has(ALL_GROUP_KEY)) {
        appendWorktreeRows(result, naturalWorktrees, repoMap, lineageById, worktreeMap, {
          nestLineage,
          collapsedGroups,
          groupDepth: 0,
          sectionKey: ALL_GROUP_KEY
        })
      }
    }
    return result
  }

  const grouped = new Map<string, WorktreeGroupEntry>()
  for (const w of naturalWorktrees) {
    let key: string
    let label: string
    let repo: Repo | undefined
    if (usesRepoSectionRows(groupBy)) {
      const grouping = getProjectGroupingForRepo(w.repoId, repoMap, projectIndex)
      key = grouping.key
      label = grouping.label
      repo = grouping.repo
    } else if (groupBy === 'workspace-status') {
      const workspaceStatus = getWorkspaceStatus(w, workspaceStatuses)
      key = getWorkspaceStatusGroupKey(workspaceStatus)
      label =
        workspaceStatuses.find((status) => status.id === workspaceStatus)?.label ?? workspaceStatus
    } else {
      const prGroup = getPRGroupKey(w, repoMap, prCache, settings)
      key = `pr:${prGroup}`
      label = PR_GROUP_META[prGroup].label
    }
    if (!grouped.has(key)) {
      grouped.set(key, { label, items: [], repo, repoIds: new Set() })
    }
    const group = grouped.get(key)!
    group.items.push(w)
    addRepoIdToGroup(group, w.repoId)
  }
  if (usesRepoSectionRows(groupBy)) {
    for (const repoId of placeholderRepoIds) {
      const grouping = getProjectGroupingForRepo(repoId, repoMap, projectIndex)
      if (!grouping.repo) {
        continue
      }
      const key = grouping.key
      if (!grouped.has(key)) {
        // Why: repos can arrive before worktree scans, but stale IDs passed by
        // older snapshots must not render an "Unknown" project header.
        grouped.set(key, {
          label: grouping.label,
          items: [],
          repo: grouping.repo,
          repoIds: new Set([repoId])
        })
      } else {
        addRepoIdToGroup(grouped.get(key)!, repoId)
      }
    }
  }
  if (usesRepoSectionRows(groupBy)) {
    for (const [repoId, candidate] of importedWorktreesByRepo) {
      const grouping = getProjectGroupingForRepo(repoId, repoMap, projectIndex)
      const key = grouping.key
      if (!grouped.has(key)) {
        grouped.set(key, {
          label: grouping.label,
          items: [],
          repo: grouping.repo ?? candidate.repo,
          repoIds: new Set([repoId])
        })
      } else if (grouped.has(key)) {
        addRepoIdToGroup(grouped.get(key)!, repoId)
      }
    }
  }
  if (usesRepoSectionRows(groupBy)) {
    for (const [repoId, candidate] of newExternalWorktreesInboxByRepo) {
      const grouping = getProjectGroupingForRepo(repoId, repoMap, projectIndex)
      const key = grouping.key
      if (!grouped.has(key)) {
        // Why: the default policy removes pinned worktrees from natural groups,
        // but actionable inbox rows still need a project section to render in.
        grouped.set(key, {
          label: grouping.label,
          items: [],
          repo: grouping.repo ?? candidate.repo,
          repoIds: new Set([repoId])
        })
      } else if (grouped.has(key)) {
        addRepoIdToGroup(grouped.get(key)!, repoId)
      }
    }
  }
  if (usesRepoSectionRows(groupBy)) {
    for (const repoId of pendingByRepo.keys()) {
      const grouping = getProjectGroupingForRepo(repoId, repoMap, projectIndex)
      const key = grouping.key
      if (!grouped.has(key)) {
        // Why: creating the first worktree in a repo leaves it with no group yet;
        // ensure one so the in-progress row nests under its repo instead of being
        // dropped.
        grouped.set(key, {
          label: grouping.label,
          items: [],
          repo: grouping.repo,
          repoIds: new Set([repoId])
        })
      } else {
        addRepoIdToGroup(grouped.get(key)!, repoId)
      }
    }
  }

  const orderedGroups: OrderedGroupEntry[] = []
  if (groupBy === 'pr-status') {
    for (const prGroup of PR_GROUP_ORDER) {
      const key = `pr:${prGroup}`
      const group = grouped.get(key)
      if (group) {
        orderedGroups.push([key, group])
      }
    }
  } else if (groupBy === 'workspace-status') {
    // Why: status grouping is opt-in while the board drawer remains the wider
    // all-lanes drag target; keep the sidebar compact by omitting empty lanes.
    for (const status of workspaceStatuses) {
      const key = getWorkspaceStatusGroupKey(status.id)
      const group = grouped.get(key)
      if (group) {
        orderedGroups.push([key, group])
      }
    }
  } else {
    for (const group of grouped.values()) {
      // Why: logical project headers can contain multiple host setup repos.
      // Use the repo that anchors manual order so drag and actions target the
      // same persisted order source the row sorter reads.
      group.repo = getManualOrderAnchorRepo(group, repoMap, repoOrder)
    }
    // Why: project header order is its own user choice (projectOrderBy),
    // decoupled from workspace sortBy. Manual uses the canonical repoOrder so
    // header drag has a stable source of truth; Recent follows activity.
    const entries = sortProjectEntries(Array.from(grouped.entries()), projectOrderBy, repoOrder)
    // Why: large imported repo sets can have one group per repo; spreading
    // those entries into push can exceed V8's argument limit.
    for (const entry of entries) {
      orderedGroups.push(entry)
    }
  }

  // Why: emitted from both the no-Works early return and the grouped tail, so a
  // hidden project stays reachable whether or not any Work exists yet.
  const appendHiddenProjectsRow = (hidden: readonly OrderedGroupEntry[]): void => {
    if (hidden.length === 0) {
      return
    }
    const expanded = collapsedGroups.has(HIDDEN_PROJECTS_ROW_KEY)
    result.push({
      type: 'hidden-projects',
      key: HIDDEN_PROJECTS_ROW_KEY,
      repos: hidden.flatMap(([, group]) => (group.repo ? [group.repo] : [])),
      expanded
    })
    if (expanded) {
      appendOrderedGroups(withRepoSectionDisplayLabels([...hidden]), 0)
    }
  }

  const hasPendingCreationInWork = (group: WorktreeGroupEntry): boolean =>
    group.workGroupId !== undefined &&
    [...group.repoIds].some((repoId) =>
      (pendingByRepo.get(repoId) ?? []).some(
        (creation) => creation.workGroupId === group.workGroupId
      )
    )
  // Why: next to a project header, a lone card at the same indent reads as that project's child,
  // so a Work's projects all keep headers when any one needs it (folded projects included).
  const workGroupIdsWithProjectHeaders = new Set<string>()

  const appendOrderedGroups = (
    groupsToAppend: OrderedGroupEntry[],
    projectGroupDepth = 0
  ): void => {
    for (const [key, group] of groupsToAppend) {
      // Why: inside a Work a one-worktree project's header would double its height.
      const isStandaloneWorkProject =
        usesRepoSectionRows(groupBy) &&
        group.workGroupId !== undefined &&
        group.items.length === 1 &&
        !workGroupIdsWithProjectHeaders.has(group.workGroupId)
      const isCollapsed = !isStandaloneWorkProject && collapsedGroups.has(key)
      const repo = group.repo
      const header = usesRepoSectionRows(groupBy)
        ? {
            type: 'header' as const,
            key,
            label: group.label,
            count: group.items.length,
            tone: PROJECT_GROUP_META.tone,
            icon: PROJECT_GROUP_META.icon,
            repo,
            projectGroupDepth,
            ...(group.workGroupId ? { workGroupId: group.workGroupId } : {})
          }
        : groupBy === 'workspace-status'
          ? (() => {
              const workspaceStatus =
                getWorkspaceStatusFromGroupKey(key, workspaceStatuses) ??
                workspaceStatuses[0]?.id ??
                'in-progress'
              const definition = workspaceStatuses.find((status) => status.id === workspaceStatus)
              const meta = getWorkspaceStatusVisualMeta(definition ?? workspaceStatus)
              return {
                type: 'header' as const,
                key,
                label: definition?.label ?? workspaceStatus,
                count: group.items.length,
                tone: meta.tone,
                icon: meta.icon,
                hostWorktreeCounts: getHostWorktreeCounts(group.items, repoMap, defaultHostId),
                hostWorktreeIds: getHostWorktreeIds(group.items, repoMap, defaultHostId),
                worktreeIds: group.items.map((worktree) => worktree.id)
              }
            })()
          : (() => {
              const prGroup = key.replace(/^pr:/, '') as PRGroupKey
              const meta = PR_GROUP_META[prGroup]
              return {
                type: 'header' as const,
                key,
                label: meta.label,
                count: group.items.length,
                tone: meta.tone,
                icon: meta.icon,
                hostWorktreeCounts: getHostWorktreeCounts(group.items, repoMap, defaultHostId),
                hostWorktreeIds: getHostWorktreeIds(group.items, repoMap, defaultHostId),
                worktreeIds: group.items.map((worktree) => worktree.id)
              }
            })()

      if (!isStandaloneWorkProject) {
        result.push(header)
      }
      if (!isCollapsed) {
        // Why: imported/inbox/pending cards are per repo; a repo split across Works shows them once, in its unaffiliated section.
        if (usesRepoSectionRows(groupBy) && !group.workGroupId) {
          const repoIds =
            group.repoIds.size > 0
              ? [...group.repoIds]
              : repo
                ? [repo.id]
                : key.startsWith('repo:')
                  ? [key.slice('repo:'.length)]
                  : []
          for (const repoId of repoIds) {
            const candidate = importedWorktreesByRepo.get(repoId)
            if (candidate) {
              result.push(buildImportedWorktreesCardRow(candidate, 'repo-group'))
            }
          }
          for (const repoId of repoIds) {
            const candidate = newExternalWorktreesInboxByRepo.get(repoId)
            if (candidate) {
              result.push(buildNewExternalWorktreesInboxRow(candidate))
            }
          }
          // Why: surface in-progress creates at the top of their own repo so the
          // new workspace appears where it will land, not flashed to the very top
          // of the sidebar.
          for (const repoId of repoIds) {
            for (const creation of pendingByRepo.get(repoId) ?? []) {
              if (!hasWorkSectionFor(creation)) {
                result.push(buildPendingCreationRow(creation, repoMap))
              }
            }
          }
        } else if (usesRepoSectionRows(groupBy) && group.workGroupId) {
          // Why: a create started from a Work section shows its progress there — where the worktree will land.
          for (const repoId of group.repoIds) {
            for (const creation of pendingByRepo.get(repoId) ?? []) {
              if (creation.workGroupId === group.workGroupId) {
                result.push(buildPendingCreationRow(creation, repoMap))
              }
            }
          }
        }
        const items = usesRepoSectionRows(groupBy)
          ? orderMainWorktreeFirst(group.items)
          : group.items
        const hostContextLabelByRepoId = usesRepoSectionRows(groupBy)
          ? getMixedHostContextLabels(group, repoMap, projectIndex, hostLabelById)
          : undefined
        appendWorktreeRows(result, items, repoMap, lineageById, worktreeMap, {
          nestLineage,
          collapsedGroups,
          groupDepth: projectGroupDepth,
          sectionKey: key,
          hostContextLabelByRepoId,
          standaloneProject: isStandaloneWorkProject
        })
      }
    }
  }

  const appendWorkProjects = (
    projectGroupId: string,
    entries: OrderedGroupEntry[],
    depth: number
  ): void => {
    if (!workProjectFolding || !groupsByWorktreeMembership(groupBy)) {
      appendOrderedGroups(entries, depth)
      return
    }
    const { forcedVisibleWorktreeIds } = workProjectFolding
    const { visible, quiet } = splitQuietWorkProjects(
      entries,
      ([, group]) => group.items,
      ([, group]) =>
        hasPendingCreationInWork(group) ||
        group.items.some((worktree) => forcedVisibleWorktreeIds.has(worktree.id))
    )
    appendOrderedGroups(visible, depth)
    if (quiet.length === 0) {
      return
    }
    const key = getWorkQuietProjectsRowKey(projectGroupId)
    const expanded = collapsedGroups.has(key)
    result.push({
      type: 'hidden-projects',
      key,
      repos: quiet.flatMap(([, group]) => (group.repo ? [group.repo] : [])),
      expanded,
      quietWorkGroupId: projectGroupId,
      groupDepth: depth
    })
    if (expanded) {
      appendOrderedGroups(quiet, depth)
    }
  }

  if (!usesProjectGroupTree(groupBy) || projectGroups.length === 0) {
    const split = splitHiddenTailProjects(orderedGroups, groupBy)
    appendOrderedGroups(
      usesRepoSectionRows(groupBy) ? withRepoSectionDisplayLabels(split.visible) : split.visible
    )
    appendHiddenProjectsRow(split.hidden)
    return result
  }

  const groupByProjectGroupId = new Map<string | null, OrderedGroupEntry[]>()
  // Why: Work mode hides everything that is not actively in progress (D6 of the
  // Work-status design); the body Work list stays unfiltered so hidden Works are
  // still reachable. Scoped to Work mode — other modes have no Work concept.
  const hiddenWorkGroupIds = new Set<string>()
  if (groupsByWorktreeMembership(groupBy)) {
    for (const group of projectGroups) {
      if (!isWorkVisibleInLnb(group)) {
        hiddenWorkGroupIds.add(group.id)
      }
    }
  }
  if (groupsByWorktreeMembership(groupBy)) {
    for (const [groupId, entries] of splitRepoSectionsByWorkMembership(orderedGroups)) {
      // Why: dropping the entries too, not just the header, keeps a hidden Work's
      // worktrees from resurfacing in the ungrouped tail below.
      if (groupId !== null && hiddenWorkGroupIds.has(groupId)) {
        continue
      }
      groupByProjectGroupId.set(groupId, entries)
      if (groupId !== null) {
        for (const [, group] of entries) {
          for (const repoId of group.repoIds) {
            workRepoSectionKeys.add(`${groupId}::${repoId}`)
          }
          // Why: an in-flight create needs a header to nest under.
          if (group.items.length !== 1 || hasPendingCreationInWork(group)) {
            workGroupIdsWithProjectHeaders.add(groupId)
          }
        }
      }
    }
  } else {
    for (const entry of orderedGroups) {
      const repo = entry[1].repo
      const projectGroupId = repo?.projectGroupId ?? null
      const list = groupByProjectGroupId.get(projectGroupId) ?? []
      list.push(entry)
      groupByProjectGroupId.set(projectGroupId, list)
    }
  }

  const sortRepoEntriesWithinGroup = (entries: OrderedGroupEntry[]): OrderedGroupEntry[] => {
    if (projectOrderBy === 'recent') {
      return [...entries].sort((left, right) =>
        compareRecentRank(recentRankForEntry(left), recentRankForEntry(right))
      )
    }
    // Manual: within a Project Group, projects order by their per-group rank
    // (projectGroupOrder), falling back to global repoOrder when unset so drag
    // midpoint commits and the rendered order stay aligned.
    return [...entries].sort((left, right) => {
      const leftRank = getEffectiveProjectGroupManualRank(left[1].repo, repoOrder)
      const rightRank = getEffectiveProjectGroupManualRank(right[1].repo, repoOrder)
      return leftRank - rightRank
    })
  }

  const projectGroupsById = new Map(projectGroups.map((group) => [group.id, group]))
  const folderWorkspacesByProjectGroupId = new Map<string, FolderWorkspace[]>()
  const requiresGroupParentPath = !showsFolderWorkspacesWithoutParentPath(groupBy)
  for (const workspace of folderWorkspaces) {
    const group = projectGroupsById.get(workspace.projectGroupId)
    if (!group || (requiresGroupParentPath && !group.parentPath)) {
      continue
    }
    if (hiddenWorkGroupIds.has(group.id)) {
      continue
    }
    const list = folderWorkspacesByProjectGroupId.get(workspace.projectGroupId) ?? []
    list.push(workspace)
    folderWorkspacesByProjectGroupId.set(workspace.projectGroupId, list)
  }
  for (const list of folderWorkspacesByProjectGroupId.values()) {
    list.sort((left, right) => {
      const leftOrder = left.manualOrder ?? left.sortOrder
      const rightOrder = right.manualOrder ?? right.sortOrder
      return rightOrder - leftOrder || left.name.localeCompare(right.name)
    })
  }
  const childGroupsByParentId = new Map<string | null, ProjectGroup[]>()
  for (const group of projectGroups) {
    if (hiddenWorkGroupIds.has(group.id)) {
      continue
    }
    const parentId =
      group.parentGroupId &&
      projectGroupsById.has(group.parentGroupId) &&
      !hiddenWorkGroupIds.has(group.parentGroupId)
        ? group.parentGroupId
        : null
    const children = childGroupsByParentId.get(parentId) ?? []
    children.push(group)
    childGroupsByParentId.set(parentId, children)
  }
  for (const groups of childGroupsByParentId.values()) {
    groups.sort((left, right) => compareWorksWithRanks(left, right, workOrderRanks))
  }

  const getProjectGroupSubtreeCount = (groupId: string): number => {
    const directCount = groupByProjectGroupId.get(groupId)?.length ?? 0
    const folderWorkspaceCount = folderWorkspacesByProjectGroupId.get(groupId)?.length ?? 0
    const children = childGroupsByParentId.get(groupId) ?? []
    return children.reduce(
      (count, child) => count + getProjectGroupSubtreeCount(child.id),
      directCount + folderWorkspaceCount
    )
  }

  const appendProjectGroup = (projectGroup: ProjectGroup, depth: number): void => {
    const repoEntries = sortRepoEntriesWithinGroup(groupByProjectGroupId.get(projectGroup.id) ?? [])
    const childGroups = childGroupsByParentId.get(projectGroup.id) ?? []
    const key = getProjectGroupHeaderKey(projectGroup.id)
    result.push({
      type: 'header',
      key,
      label: projectGroup.name,
      count: getProjectGroupSubtreeCount(projectGroup.id),
      tone: PROJECT_GROUP_META.tone,
      icon: PROJECT_GROUP_META.icon,
      projectGroup,
      projectGroupDepth: depth
    })
    if (!collapsedGroups.has(key)) {
      for (const folderWorkspace of folderWorkspacesByProjectGroupId.get(projectGroup.id) ?? []) {
        result.push({
          type: 'folder-workspace',
          key: `folder-workspace:${folderWorkspace.id}`,
          folderWorkspace,
          projectGroup,
          depth: 0,
          groupDepth: depth + 1
        })
      }
      appendWorkProjects(projectGroup.id, withRepoSectionDisplayLabels(repoEntries), depth + 1)
      for (const childGroup of childGroups) {
        appendProjectGroup(childGroup, depth + 1)
      }
    }
    groupByProjectGroupId.delete(projectGroup.id)
  }

  for (const projectGroup of childGroupsByParentId.get(null) ?? []) {
    appendProjectGroup(projectGroup, 0)
  }

  const remainingRepoEntries = [...(groupByProjectGroupId.get(null) ?? [])]
  for (const [projectGroupId, entries] of groupByProjectGroupId) {
    if (projectGroupId === null || projectGroupsById.has(projectGroupId)) {
      continue
    }
    // Why: startup can have repos from hosts whose project-group metadata was
    // not fetched yet; missing metadata must not make those repos disappear.
    remainingRepoEntries.push(...entries)
  }

  const tail = splitHiddenTailProjects(remainingRepoEntries, groupBy)
  appendOrderedGroups(withRepoSectionDisplayLabels(sortRepoEntriesWithinGroup(tail.visible)), 0)
  appendHiddenProjectsRow(tail.hidden)

  return result
}

export function getGroupKeyForWorktree(
  groupBy: WorktreeGroupBy,
  worktree: Worktree,
  repoMap: Map<string, Repo>,
  prCache: Record<string, unknown> | null,
  workspaceStatuses: readonly WorkspaceStatusDefinition[] = cloneDefaultWorkspaceStatuses(),
  settings?: AppState['settings'],
  projectGrouping?: ProjectGroupingModel
): string | null {
  if (groupBy === 'none') {
    return ALL_GROUP_KEY
  }
  if (groupBy === 'workspace-status') {
    return getWorkspaceStatusGroupKey(getWorkspaceStatus(worktree, workspaceStatuses))
  }
  if (usesRepoSectionRows(groupBy)) {
    return getProjectGroupingForRepo(
      worktree.repoId,
      repoMap,
      buildProjectGroupingIndex(projectGrouping)
    ).key
  }
  return `pr:${getPRGroupKey(worktree, repoMap, prCache, settings)}`
}

export function getGroupKeysForWorktree(
  groupBy: WorktreeGroupBy,
  worktree: Worktree,
  repoMap: Map<string, Repo>,
  prCache: Record<string, unknown> | null,
  workspaceStatuses: readonly WorkspaceStatusDefinition[] = cloneDefaultWorkspaceStatuses(),
  settings?: AppState['settings'],
  projectGroups: readonly ProjectGroup[] = [],
  projectGrouping?: ProjectGroupingModel
): string[] {
  const groupKey = getGroupKeyForWorktree(
    groupBy,
    worktree,
    repoMap,
    prCache,
    workspaceStatuses,
    settings,
    projectGrouping
  )
  if (!groupKey) {
    return []
  }
  if (!usesProjectGroupTree(groupBy)) {
    return [groupKey]
  }
  const repo = repoMap.get(worktree.repoId)
  const groupIds: string[] = []
  const groupsById = new Map(projectGroups.map((group) => [group.id, group]))
  const visited = new Set<string>()
  let currentGroupId = repo?.projectGroupId ?? null
  while (currentGroupId && !visited.has(currentGroupId)) {
    const group = groupsById.get(currentGroupId)
    if (!group) {
      // Why: repos can arrive before their remote Project Group metadata; reveal
      // keys must match the top-level fallback rows buildRows actually renders.
      break
    }
    visited.add(currentGroupId)
    groupIds.unshift(currentGroupId)
    const parentId = group.parentGroupId ?? null
    currentGroupId = parentId && groupsById.has(parentId) ? parentId : null
  }
  return [...groupIds.map((id) => getProjectGroupHeaderKey(id)), groupKey]
}
