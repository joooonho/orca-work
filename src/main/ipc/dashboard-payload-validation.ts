import type { DashboardRevealAgentArgs, DashboardSnapshot } from '../../shared/dashboard-snapshot'
import {
  AGENT_WORLD_INSTRUCTION_MAX_LENGTH,
  type AgentWorldCommand
} from '../../shared/agent-world-commands'
import {
  AGENT_STATUS_ASSISTANT_MESSAGE_MAX_LENGTH,
  AGENT_STATUS_INTERACTIVE_PROMPT_MAX_LENGTH,
  AGENT_STATUS_MAX_FIELD_LENGTH,
  AGENT_TYPE_MAX_LENGTH
} from '../../shared/agent-status-types'

const MAX_DASHBOARD_CARDS = 1_000
const MAX_ID_LENGTH = 4_096
const MAX_LABEL_LENGTH = 1_024
const DASHBOARD_BUCKETS = new Set(['attention', 'working', 'idle'])
const DASHBOARD_DOT_STATES = new Set(['working', 'blocked', 'waiting', 'done', 'idle'])

function isBoundedString(value: unknown, maxLength: number, allowEmpty = false): value is string {
  return typeof value === 'string' && value.length <= maxLength && (allowEmpty || value.length > 0)
}

function isOptionalBoundedString(value: unknown, maxLength: number): boolean {
  return value === undefined || isBoundedString(value, maxLength, true)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function isDashboardRevealAgentArgs(value: unknown): value is DashboardRevealAgentArgs {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const args = value as Record<string, unknown>
  return (
    isBoundedString(args.repoId, MAX_ID_LENGTH) &&
    isBoundedString(args.worktreeId, MAX_ID_LENGTH) &&
    isBoundedString(args.tabId, MAX_ID_LENGTH) &&
    (args.leafId === null || isBoundedString(args.leafId, MAX_ID_LENGTH))
  )
}

function isAgentWorldCommandTarget(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const target = value as Record<string, unknown>
  return (
    isBoundedString(target.worktreeId, MAX_ID_LENGTH) &&
    isBoundedString(target.tabId, MAX_ID_LENGTH) &&
    isBoundedString(target.leafId, MAX_ID_LENGTH)
  )
}

/** Popout → main window command relay; anything malformed is dropped. */
export function isAgentWorldCommand(value: unknown): value is AgentWorldCommand {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const command = value as Record<string, unknown>
  switch (command.kind) {
    case 'send-instruction':
      return (
        isAgentWorldCommandTarget(command.target) &&
        isBoundedString(command.text, AGENT_WORLD_INSTRUCTION_MAX_LENGTH) &&
        (command.text as string).trim().length > 0
      )
    case 'interrupt':
      return isAgentWorldCommandTarget(command.target)
    case 'start-session':
      return isBoundedString(command.worktreeId, MAX_ID_LENGTH) && command.agent === 'claude'
    default:
      return false
  }
}

export function isDashboardPaneKey(value: unknown): value is string {
  return isBoundedString(value, MAX_ID_LENGTH)
}

export function isDashboardSnapshot(value: unknown): value is DashboardSnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const snapshot = value as Record<string, unknown>
  return (
    isFiniteNumber(snapshot.generatedAt) &&
    Array.isArray(snapshot.cards) &&
    snapshot.cards.length <= MAX_DASHBOARD_CARDS &&
    snapshot.cards.every(isDashboardCard) &&
    (snapshot.world === undefined || isDashboardWorldExtras(snapshot.world))
  )
}

const MAX_WORLD_WORKS = 200
const MAX_WORLD_ROOM_SENDS = 100

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isBoundedArray(value: unknown, max: number, item: (entry: unknown) => boolean): boolean {
  return Array.isArray(value) && value.length <= max && value.every(item)
}

function isDashboardWork(value: unknown): boolean {
  if (!isRecord(value)) {
    return false
  }
  return (
    isBoundedString(value.id, MAX_ID_LENGTH) &&
    isBoundedString(value.name, MAX_LABEL_LENGTH, true) &&
    (value.inLnb === undefined || typeof value.inLnb === 'boolean') &&
    (value.color === null || isBoundedString(value.color, MAX_LABEL_LENGTH, true)) &&
    isBoundedArray(
      value.documentFolders,
      MAX_DASHBOARD_CARDS,
      (folder) =>
        isRecord(folder) &&
        isBoundedString(folder.id, MAX_ID_LENGTH) &&
        isBoundedString(folder.name, MAX_LABEL_LENGTH, true)
    ) &&
    isBoundedArray(
      value.projects,
      MAX_DASHBOARD_CARDS,
      (project) =>
        isRecord(project) &&
        isBoundedString(project.worktreeId, MAX_ID_LENGTH) &&
        isBoundedString(project.repoId, MAX_ID_LENGTH) &&
        isBoundedString(project.repoName, MAX_LABEL_LENGTH, true) &&
        isBoundedString(project.worktreeName, MAX_LABEL_LENGTH, true)
    )
  )
}

function isDashboardWorkRoomSend(value: unknown): boolean {
  return (
    isRecord(value) &&
    isBoundedString(value.id, MAX_ID_LENGTH) &&
    isBoundedString(value.workId, MAX_ID_LENGTH) &&
    isBoundedString(value.roomLabel, MAX_LABEL_LENGTH, true) &&
    isBoundedString(value.state, MAX_LABEL_LENGTH) &&
    isFiniteNumber(value.at)
  )
}

function isDashboardWorldExtras(value: unknown): boolean {
  return (
    isRecord(value) &&
    isBoundedArray(value.works, MAX_WORLD_WORKS, isDashboardWork) &&
    isBoundedArray(value.sessionCards, MAX_DASHBOARD_CARDS, isDashboardCard) &&
    isBoundedArray(value.subAgentCards, MAX_DASHBOARD_CARDS, isDashboardCard) &&
    isBoundedArray(value.roomSends, MAX_WORLD_ROOM_SENDS, isDashboardWorkRoomSend)
  )
}

function isDashboardCard(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const card = value as Record<string, unknown>
  return (
    isBoundedString(card.paneKey, MAX_ID_LENGTH) &&
    (card.ptyId === null || isBoundedString(card.ptyId, MAX_ID_LENGTH)) &&
    isBoundedString(card.agentType, AGENT_TYPE_MAX_LENGTH) &&
    typeof card.bucket === 'string' &&
    DASHBOARD_BUCKETS.has(card.bucket) &&
    typeof card.dotState === 'string' &&
    DASHBOARD_DOT_STATES.has(card.dotState) &&
    isBoundedString(card.task, AGENT_STATUS_MAX_FIELD_LENGTH, true) &&
    isOptionalBoundedString(card.lastUserMessage, AGENT_STATUS_MAX_FIELD_LENGTH) &&
    isOptionalBoundedString(card.lastAgentMessage, AGENT_STATUS_ASSISTANT_MESSAGE_MAX_LENGTH) &&
    isBoundedString(card.repoId, MAX_ID_LENGTH) &&
    isBoundedString(card.worktreeId, MAX_ID_LENGTH) &&
    isBoundedString(card.tabId, MAX_ID_LENGTH) &&
    (card.leafId === null || isBoundedString(card.leafId, MAX_ID_LENGTH)) &&
    isBoundedString(card.repoName, MAX_LABEL_LENGTH, true) &&
    isBoundedString(card.worktreeName, MAX_LABEL_LENGTH, true) &&
    isFiniteNumber(card.startedAt) &&
    (card.finishedAt === null || isFiniteNumber(card.finishedAt)) &&
    isFiniteNumber(card.stateChangedAt) &&
    typeof card.unseen === 'boolean' &&
    isOptionalBoundedString(card.askSummary, AGENT_STATUS_INTERACTIVE_PROMPT_MAX_LENGTH) &&
    isOptionalBoundedString(card.toolName, AGENT_STATUS_MAX_FIELD_LENGTH) &&
    isOptionalBoundedString(card.terminalHandle, MAX_ID_LENGTH) &&
    isOptionalBoundedString(card.displayName, MAX_LABEL_LENGTH) &&
    isOptionalBoundedString(card.parentPaneKey, MAX_ID_LENGTH) &&
    isOptionalBoundedString(card.workId, MAX_ID_LENGTH) &&
    isOptionalBoundedString(card.folderWorkspaceId, MAX_ID_LENGTH) &&
    isOptionalBoundedString(card.sessionId, MAX_ID_LENGTH) &&
    (card.transcriptPath === undefined ||
      (isBoundedString(card.transcriptPath, MAX_ID_LENGTH) &&
        card.transcriptPath.endsWith('.jsonl')))
  )
}
