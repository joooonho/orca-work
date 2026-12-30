/**
 * Commands the Agent World popout asks the main window to run. The popout has
 * no app store, so it relays these (validated in main) and the main window
 * executes them with the same store actions its own UI uses.
 */

/** Where an agent's terminal lives; leafId is the pane inside the tab. */
export type AgentWorldCommandTarget = { worktreeId: string; tabId: string; leafId: string }

export type AgentWorldCommand =
  | { kind: 'send-instruction'; target: AgentWorldCommandTarget; text: string }
  | { kind: 'interrupt'; target: AgentWorldCommandTarget }
  | { kind: 'start-session'; worktreeId: string; agent: 'claude' }

/** Generous for a typed instruction, small enough to keep the relay cheap. */
export const AGENT_WORLD_INSTRUCTION_MAX_LENGTH = 4_000
