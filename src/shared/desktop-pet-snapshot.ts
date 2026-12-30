import type { DashboardCard, DashboardSnapshot } from './dashboard-snapshot'

/**
 * Compact payload the main renderer publishes for the desktop pet (~1/sec).
 * Derived from the dashboard snapshot so counts match the Agent Dashboard.
 */
export type DesktopPetSection = 'attention' | 'working' | 'done'
export const DESKTOP_PET_SECTION_ORDER: readonly DesktopPetSection[] = [
  'attention',
  'working',
  'done'
]

export type DesktopPetItem = {
  paneKey: string
  title: string
  agentType: string
  repoId: string
  worktreeId: string
  tabId: string
  leafId: string | null
  /** Active subagents under this session. */
  subagents: number
}

export type DesktopPetProjectGroup = {
  key: string
  name: string
  sessionCount: number
  subagentCount: number
  items: DesktopPetItem[]
}

export type DesktopPetWorkGroup = {
  /** null = agents outside any Work. */
  workId: string | null
  name: string | null
  sessionCount: number
  subagentCount: number
  projects: DesktopPetProjectGroup[]
}

export type DesktopPetMood = 'attention' | 'working' | 'sleeping'

export type DesktopPetSnapshot = {
  generatedAt: number
  mood: DesktopPetMood
  counts: {
    attention: number
    working: number
    unseenDone: number
    sessions: number
  }
  sections: Record<DesktopPetSection, DesktopPetWorkGroup[]>
}

export const EMPTY_DESKTOP_PET_SNAPSHOT: DesktopPetSnapshot = {
  generatedAt: 0,
  mood: 'sleeping',
  counts: { attention: 0, working: 0, unseenDone: 0, sessions: 0 },
  sections: { attention: [], working: [], done: [] }
}

const MAX_ITEMS_PER_SECTION = 40
const MAX_TITLE = 80

export function desktopPetSectionForCard(card: DashboardCard): DesktopPetSection | null {
  if (card.bucket === 'attention') {
    return 'attention'
  }
  if (card.bucket === 'working') {
    return 'working'
  }
  return card.dotState === 'done' && card.unseen ? 'done' : null
}

function truncate(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > MAX_TITLE ? `${flat.slice(0, MAX_TITLE - 1)}…` : flat
}

function cardTitle(card: DashboardCard): string {
  return truncate(
    card.displayName || card.lastUserMessage || card.task || card.askSummary || card.agentType
  )
}

function projectKey(card: DashboardCard): string {
  return card.folderWorkspaceId ? `folder:${card.folderWorkspaceId}` : card.worktreeId
}

function projectName(card: DashboardCard): string {
  if (card.folderWorkspaceId) {
    return card.worktreeName
  }
  return card.repoName && card.repoName !== card.worktreeName
    ? `${card.repoName} / ${card.worktreeName}`
    : card.worktreeName
}

/** Pure: shape a dashboard snapshot (with `world` extras) into the pet payload. */
export function buildDesktopPetSnapshot(snapshot: DashboardSnapshot): DesktopPetSnapshot {
  const sessions = [...snapshot.cards, ...(snapshot.world?.sessionCards ?? [])]
  const workNames = new Map((snapshot.world?.works ?? []).map((work) => [work.id, work.name]))

  // Active (non-done) subagents per parent pane.
  const subagentsByParent = new Map<string, number>()
  for (const sub of snapshot.world?.subAgentCards ?? []) {
    if (!sub.parentPaneKey || sub.bucket === 'idle') {
      continue
    }
    subagentsByParent.set(sub.parentPaneKey, (subagentsByParent.get(sub.parentPaneKey) ?? 0) + 1)
  }

  // Totals per Work and per project, over every session (not just listed ones).
  const workTotals = new Map<string, { sessions: number; subagents: number }>()
  const projectTotals = new Map<string, { sessions: number; subagents: number }>()
  const bump = (
    map: Map<string, { sessions: number; subagents: number }>,
    key: string,
    subs: number
  ): void => {
    const entry = map.get(key) ?? { sessions: 0, subagents: 0 }
    entry.sessions += 1
    entry.subagents += subs
    map.set(key, entry)
  }
  for (const card of sessions) {
    const subs = subagentsByParent.get(card.paneKey) ?? 0
    bump(workTotals, card.workId ?? '', subs)
    bump(projectTotals, projectKey(card), subs)
  }

  const sections: DesktopPetSnapshot['sections'] = {
    attention: [],
    working: [],
    done: []
  }
  const counts = {
    attention: 0,
    working: 0,
    unseenDone: 0,
    sessions: sessions.length
  }
  const listed: Record<DesktopPetSection, number> = {
    attention: 0,
    working: 0,
    done: 0
  }

  // Newest state change first inside each section.
  const ordered = [...sessions].sort((a, b) => b.stateChangedAt - a.stateChangedAt)
  for (const card of ordered) {
    const section = desktopPetSectionForCard(card)
    if (!section) {
      continue
    }
    if (section === 'attention') {
      counts.attention += 1
    } else if (section === 'working') {
      counts.working += 1
    } else {
      counts.unseenDone += 1
    }
    if (listed[section] >= MAX_ITEMS_PER_SECTION) {
      continue
    }
    listed[section] += 1
    const workKey = card.workId ?? ''
    let work = sections[section].find((group) => (group.workId ?? '') === workKey)
    if (!work) {
      const totals = workTotals.get(workKey) ?? { sessions: 0, subagents: 0 }
      work = {
        workId: card.workId ?? null,
        name: card.workId ? (workNames.get(card.workId) ?? null) : null,
        sessionCount: totals.sessions,
        subagentCount: totals.subagents,
        projects: []
      }
      sections[section].push(work)
    }
    const key = projectKey(card)
    let project = work.projects.find((group) => group.key === key)
    if (!project) {
      const totals = projectTotals.get(key) ?? { sessions: 0, subagents: 0 }
      project = {
        key,
        name: projectName(card),
        sessionCount: totals.sessions,
        subagentCount: totals.subagents,
        items: []
      }
      work.projects.push(project)
    }
    project.items.push({
      paneKey: card.paneKey,
      title: cardTitle(card),
      agentType: card.agentType,
      repoId: card.repoId,
      worktreeId: card.worktreeId,
      tabId: card.tabId,
      leafId: card.leafId,
      subagents: subagentsByParent.get(card.paneKey) ?? 0
    })
  }
  // Ungrouped agents go last.
  for (const section of DESKTOP_PET_SECTION_ORDER) {
    sections[section].sort((a, b) => Number(a.workId === null) - Number(b.workId === null))
  }

  const mood: DesktopPetMood =
    counts.attention > 0 ? 'attention' : counts.working > 0 ? 'working' : 'sleeping'
  return { generatedAt: snapshot.generatedAt, mood, counts, sections }
}

/** Shallow structural check for the IPC boundary. */
export function isDesktopPetSnapshot(value: unknown): value is DesktopPetSnapshot {
  if (!value || typeof value !== 'object') {
    return false
  }
  const v = value as Partial<DesktopPetSnapshot>
  return (
    typeof v.generatedAt === 'number' &&
    (v.mood === 'attention' || v.mood === 'working' || v.mood === 'sleeping') &&
    !!v.counts &&
    typeof v.counts.attention === 'number' &&
    typeof v.counts.working === 'number' &&
    typeof v.counts.unseenDone === 'number' &&
    !!v.sections &&
    Array.isArray(v.sections.attention) &&
    Array.isArray(v.sections.working) &&
    Array.isArray(v.sections.done)
  )
}

/** Stable signature of what the pet shows, so identical payloads are skipped. */
export function desktopPetSnapshotSignature(snapshot: DesktopPetSnapshot): string {
  return JSON.stringify({ ...snapshot, generatedAt: 0 })
}
