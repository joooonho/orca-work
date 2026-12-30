/** Main → renderer notice that orchestration mail is waiting in a pane with no agent to take it. */
export type OrchestrationHeldMessagesPayload = {
  paneKey: string
  /** Undelivered messages still addressed to the pane; 0 retires the notice. */
  heldMessageCount: number
  /** True when a hibernated agent's resume never started, so only a shell is left in the pane. */
  resumeFailed: boolean
}
