import type { AgentType } from './agent-status-types'

/**
 * Serializable contract for the pop-out agent dashboard. The main renderer owns
 * the live store, derives this snapshot, and relays it (through the main
 * process) to the separate pop-out renderer, which renders it presentationally.
 * Every field must be structured-clone-safe (no functions / class instances).
 */

/** The three kanban columns. "Idle" is everything that isn't actively working
 *  and isn't blocking you — this includes explicitly-completed ('done') agents,
 *  which Orca only reports when a completion hook fires, so they're folded in
 *  rather than split into a separate, inconsistently-populated column. */
export type DashboardBucket = 'attention' | 'working' | 'idle'

/** Column order shared by producer and pop-out so they never drift. */
export const DASHBOARD_BUCKET_ORDER: readonly DashboardBucket[] = ['attention', 'working', 'idle']

/** Precise per-card state marker (drives AgentStateDot). Kept distinct from
 *  `bucket` so the "Needs You" column can still show amber (waiting/permission)
 *  vs red (blocked) dots. */
export type DashboardCardDotState = 'working' | 'blocked' | 'waiting' | 'done' | 'idle'

export type DashboardCard = {
  /** Stable identity for React keys. */
  paneKey: string
  /** Resolved live PTY id for the terminal preview, or null when the agent has
   *  no live pane (e.g. a retained/done row whose pane is gone). */
  ptyId: string | null
  agentType: AgentType
  bucket: DashboardBucket
  dotState: DashboardCardDotState
  /** One-line task/prompt text shown on the card. */
  task: string
  /** The most recent message the user sent this agent (its current prompt). */
  lastUserMessage?: string
  /** The most recent message the agent sent back. */
  lastAgentMessage?: string
  /** Routing target for click-to-focus. leafId is null when unresolved. */
  repoId: string
  worktreeId: string
  tabId: string
  leafId: string | null
  repoName: string
  worktreeName: string
  /** "Started … ago" display. */
  startedAt: number
  /** When the agent last entered `done`, or null if it never finished. Drives
   *  the card's time column: finished cards read time-since-finish (parity with
   *  the left worktree sidebar), active cards fall back to startedAt. */
  finishedAt: number | null
  /** When the agent entered its current state — column ordering key (cards
   *  that moved into a bucket most recently sort first). 0 when unknown. */
  stateChangedAt: number
  /** Mirrors the sidebar's unvisited signal: the agent changed state since the
   *  user last acknowledged it (visited its tab / opened its dashboard dialog).
   *  Derived from the app-wide ack map so both surfaces mute in lockstep. */
  unseen: boolean
  /** Short summary of the pending question when bucket === 'attention'. */
  askSummary?: string
  /** Tool the agent is running right now (e.g. "Edit"); drives Agent World props. */
  toolName?: string
  /** Orchestration handle so agent-to-agent messages can be mapped to cards. */
  terminalHandle?: string
  /** Orchestration display name, when the agent was dispatched with one. */
  displayName?: string
  /** Pane of the agent that spawned this one (orchestration child or Task subagent). */
  parentPaneKey?: string
  /** Work (ProjectGroup) the agent's worktree or document folder belongs to. */
  workId?: string
  /** Set for sessions running in a Work's document folder (문서함) rather than a worktree. */
  folderWorkspaceId?: string
  /** Provider session id from the agent hook, so viewers can tail its transcript. */
  sessionId?: string
  /** Hook-reported transcript file (.jsonl); main re-checks it before reading. */
  transcriptPath?: string
}

/** A Work's member worktree ("project" in the Work screen). */
export type DashboardWorkProject = {
  worktreeId: string
  repoId: string
  repoName: string
  worktreeName: string
}

export type DashboardWork = {
  id: string
  name: string
  color: string | null
  /** Document folders (문서함); the primary one (where the PM runs) comes first. */
  documentFolders: { id: string; name: string }[]
  projects: DashboardWorkProject[]
  /**
   * Shown in the Work-mode LNB (in progress). Works arrive in LNB order; absent =
   * shown (demo data and older payloads).
   */
  inLnb?: boolean
}

/** One messenger send a Work's PM made (work-room sends), newest last. */
export type DashboardWorkRoomSend = {
  id: string
  workId: string
  roomLabel: string
  state: string
  at: number
}

/** Work structure for Agent World. Optional so the kanban board ignores it. */
export type DashboardWorldExtras = {
  works: DashboardWork[]
  /** Agents in Work document folders: the PM and its extra sessions. */
  sessionCards: DashboardCard[]
  /** Task-tool subagents that have no pane of their own (parentPaneKey is set). */
  subAgentCards: DashboardCard[]
  roomSends: DashboardWorkRoomSend[]
}

export type DashboardSnapshot = {
  generatedAt: number
  cards: DashboardCard[]
  world?: DashboardWorldExtras
}

export const EMPTY_DASHBOARD_SNAPSHOT: DashboardSnapshot = { generatedAt: 0, cards: [] }

/** Routing payload for click-to-focus: reveal this agent's pane in the main
 *  window. leafId is null when the pane could not be resolved (best-effort:
 *  the worktree is still activated). */
export type DashboardRevealAgentArgs = {
  repoId: string
  worktreeId: string
  tabId: string
  leafId: string | null
}

/** Layouts popout.html knows how to render; anything else falls back to kanban. */
export const DASHBOARD_POPOUT_VIEWS = ['kanban', 'world'] as const
export type DashboardPopoutView = (typeof DASHBOARD_POPOUT_VIEWS)[number]

export function isDashboardPopoutView(value: unknown): value is DashboardPopoutView {
  return typeof value === 'string' && (DASHBOARD_POPOUT_VIEWS as readonly string[]).includes(value)
}
