import type { AgentStatusState, AgentType } from './agent-status-types'
import { isAskUserQuestionTool, isTerminalEnterInput } from './agent-question-answered-intent'

/** How the user closed Claude's permission prompt, read from the keys sent to it.
 *  `resumed`: the turn goes on (any Yes, or No with typed feedback).
 *  `cancelled`: the turn ends with no Stop hook (Esc). */
export type AgentPermissionAnswer = 'resumed' | 'cancelled'

/** Input that reached a pane while it may be showing a permission prompt. Either
 *  path (xterm keystrokes or `orca terminal send`) reports it; the main process
 *  owns the menu model so both paths share one cursor. */
export type AgentPermissionPromptInputRequest = {
  paneKey: string
  data: string
  /** Renderer's view of the wait; main refuses if its own wait started at another time. */
  baselineStateStartedAt?: number
}

/** Keystroke model of Claude's permission menu. `selectedIndex` is null once the
 *  highlighted row is unknown (e.g. Up from the first row may wrap to "No"). */
export type PermissionPromptCursor = {
  selectedIndex: number | null
  amending: boolean
}

export const INITIAL_PERMISSION_PROMPT_CURSOR: PermissionPromptCursor = {
  selectedIndex: 1,
  amending: false
}

const DOWN_INPUTS: ReadonlySet<string> = new Set(['\x1b[B', '\x1bOB'])
const UP_INPUTS: ReadonlySet<string> = new Set(['\x1b[A', '\x1bOA'])

/** A Claude wait that is a real permission prompt, not an AskUserQuestion card. */
export function isClaudePermissionWait(
  agentType: AgentType | undefined,
  state: AgentStatusState | undefined,
  toolName: string | undefined
): boolean {
  return agentType === 'claude' && state === 'waiting' && !isAskUserQuestionTool(toolName)
}

function endsWithEnter(data: string): boolean {
  return (
    isTerminalEnterInput(data) ||
    (data.length > 1 && (isTerminalEnterInput(data.slice(-1)) || data.endsWith('\r\n')))
  )
}

/**
 * Advance the menu model by one delivered input and report whether it closed
 * the prompt. Measured on Claude Code 2.1.345 (48-개선결과): row 1 is always
 * "Yes" and the last row is always "No", but the rows in between (always-allow,
 * switch to auto mode) vary, so only row-1 picks count as Yes. A bare "No"
 * digit also ends the turn without Stop, yet its number varies by layout, so
 * other digits stay unclassified rather than guessed.
 */
export function advancePermissionPromptCursor(
  cursor: PermissionPromptCursor,
  data: string
): { cursor: PermissionPromptCursor; answer: AgentPermissionAnswer | null } {
  if (cursor.amending) {
    // Why: Tab opens a feedback editor on Yes and No alike; submitting it always lets Claude continue.
    if (endsWithEnter(data)) {
      return { cursor, answer: 'resumed' }
    }
    if (data === '\x1b') {
      // Why: unmeasured — Esc inside the editor may only close the editor, so don't call it a cancel.
      return { cursor: { ...cursor, amending: false, selectedIndex: null }, answer: null }
    }
    return { cursor, answer: null }
  }
  if (data === '\t') {
    return { cursor: { ...cursor, amending: true }, answer: null }
  }
  if (DOWN_INPUTS.has(data)) {
    const selectedIndex = cursor.selectedIndex === null ? null : cursor.selectedIndex + 1
    return { cursor: { ...cursor, selectedIndex }, answer: null }
  }
  if (UP_INPUTS.has(data)) {
    const selectedIndex =
      cursor.selectedIndex === null || cursor.selectedIndex <= 1 ? null : cursor.selectedIndex - 1
    return { cursor: { ...cursor, selectedIndex }, answer: null }
  }
  if (data === '\x1b') {
    return { cursor, answer: 'cancelled' }
  }
  if (data === '1' || (data.startsWith('1') && isTerminalEnterInput(data.slice(1)))) {
    return { cursor, answer: 'resumed' }
  }
  if (isTerminalEnterInput(data)) {
    return { cursor, answer: cursor.selectedIndex === 1 ? 'resumed' : null }
  }
  return { cursor, answer: null }
}
