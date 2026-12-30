import type { WorldLayout, WorldResident } from '../../../../shared/agent-world-model'
import {
  AGENT_WORLD_INSTRUCTION_MAX_LENGTH,
  type AgentWorldCommand
} from '../../../../shared/agent-world-commands'

/**
 * Agent World as a control surface: what the right-click menus offer and how a
 * request on a character or desk becomes a command for the main window. Kept
 * pure so menus and wiring are unit-tested without React or IPC.
 */

/** What the world asks for, keyed by pane; demo mode plays it locally instead. */
export type WorldCommandRequest =
  | { kind: 'send-instruction'; paneKey: string; text: string }
  | { kind: 'interrupt'; paneKey: string }
  | { kind: 'start-session'; worktreeId: string }

export type AgentMenuItemId = 'instruct' | 'reveal' | 'monitor' | 'interrupt'

/** `reason` is an i18n key suffix explaining a disabled item. */
export type AgentMenuItem = { id: AgentMenuItemId; enabled: boolean; reason?: string }

export type EmptyDesk = {
  floor: number
  podIndex: number
  seatIndex: number
  worktreeId: string
  label: string
}

/** A pane the runtime can address; sub-agents and closed panes have none. */
function hasTerminal(resident: WorldResident): boolean {
  return resident.role !== 'sub' && resident.card.leafId !== null && resident.card.ptyId !== null
}

export function agentMenuItems(resident: WorldResident, demo: boolean): AgentMenuItem[] {
  const addressable = demo ? resident.role !== 'sub' : hasTerminal(resident)
  const noTerminal = resident.role === 'sub' ? 'subAgent' : 'noTerminal'
  // Why: only a running turn (or one stuck on a question) has anything to interrupt.
  const busy = resident.card.dotState !== 'done' && resident.card.dotState !== 'idle'
  return [
    { id: 'instruct', enabled: addressable, ...(addressable ? {} : { reason: noTerminal }) },
    {
      id: 'reveal',
      enabled: !demo && resident.role !== 'sub',
      ...(demo ? { reason: 'demo' } : resident.role === 'sub' ? { reason: 'subAgent' } : {})
    },
    { id: 'monitor', enabled: true },
    {
      id: 'interrupt',
      enabled: addressable && busy,
      ...(!addressable ? { reason: noTerminal } : busy ? {} : { reason: 'notRunning' })
    }
  ]
}

/** Trimmed instruction, or null when there is nothing (or too much) to send. */
export function normalizeInstruction(text: string): string | null {
  const trimmed = text.trim()
  return trimmed.length > 0 && trimmed.length <= AGENT_WORLD_INSTRUCTION_MAX_LENGTH ? trimmed : null
}

/** The relayed command for a real session, or null when the target can't take it. */
export function toAgentWorldCommand(
  request: WorldCommandRequest,
  residents: readonly WorldResident[]
): AgentWorldCommand | null {
  if (request.kind === 'start-session') {
    return { kind: 'start-session', worktreeId: request.worktreeId, agent: 'claude' }
  }
  const resident = residents.find((r) => r.paneKey === request.paneKey)
  if (!resident || !hasTerminal(resident)) {
    return null
  }
  const { worktreeId, tabId, leafId } = resident.card
  const target = { worktreeId, tabId, leafId: leafId as string }
  if (request.kind === 'interrupt') {
    return { kind: 'interrupt', target }
  }
  const text = normalizeInstruction(request.text)
  return text ? { kind: 'send-instruction', target, text } : null
}

export function seatKey(floor: number, podIndex: number, seatIndex: number): string {
  return `${floor}:${podIndex}:${seatIndex}`
}

/** Seats taken by project agents; everything else in a project pod is free. */
export function occupiedSeats(layout: WorldLayout): Set<string> {
  return new Set(
    layout.residents
      .filter((r) => r.role === 'project')
      .map((r) => seatKey(r.floor, r.podIndex, r.seatIndex))
  )
}

/** An unoccupied desk in a worktree's pod, where a new session can start. */
export function emptyDeskAt(
  layout: WorldLayout,
  floor: number,
  podIndex: number,
  seatIndex: number
): EmptyDesk | null {
  const pod = layout.floors[floor]?.pods.find((p) => p.podIndex === podIndex)
  if (!pod || pod.kind !== 'project' || !pod.worktreeId) {
    return null
  }
  if (occupiedSeats(layout).has(seatKey(floor, podIndex, seatIndex))) {
    return null
  }
  return { floor, podIndex, seatIndex, worktreeId: pod.worktreeId, label: pod.label }
}
