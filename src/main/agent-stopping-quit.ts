export type AgentStoppingQuitDeps = {
  /** Asks the user; resolves true only for an explicit yes. */
  confirm: () => Promise<boolean>
  quitApp: () => void
  /** Ends the daemons and everything in them. Runs once the quit can no longer be cancelled. */
  stopAgents: () => Promise<void>
}

/**
 * "Quit and Stop All Agents": remembers that the quit in progress was asked to end the agents too.
 *
 * Why a state object and not a flag: a quit can be abandoned without main hearing about it (Cancel in
 * an unsaved-changes prompt), and a plain flag would then turn the next Cmd+Q into one that kills
 * every agent. The request therefore survives only the events of its own quit.
 */
export class AgentStoppingQuit {
  private prompting = false
  private requested = false
  private ownCloseSeen = false
  private callingQuit = false
  private stopping: Promise<void> | null = null

  constructor(private readonly deps: AgentStoppingQuitDeps) {}

  async prompt(): Promise<void> {
    if (this.prompting) {
      return
    }
    this.prompting = true
    try {
      if (!(await this.deps.confirm())) {
        return
      }
    } finally {
      this.prompting = false
    }
    this.requested = true
    this.ownCloseSeen = false
    this.continueQuit()
  }

  /** Quits on behalf of the quit already in progress, e.g. once its windows have closed. */
  continueQuit(): void {
    this.callingQuit = true
    try {
      // Electron emits before-quit synchronously from app.quit().
      this.deps.quitApp()
    } finally {
      this.callingQuit = false
    }
  }

  /** Any quit started elsewhere (Cmd+Q, tray, signal, logout) replaces the request. */
  onBeforeQuit(): void {
    if (!this.callingQuit) {
      this.requested = false
    }
  }

  /** One quit asks the window to close once; a second request means the first was abandoned. */
  onWindowCloseRequested(): void {
    if (this.ownCloseSeen) {
      this.requested = false
    }
    this.ownCloseSeen = true
  }

  onQuitAborted(): void {
    this.requested = false
  }

  /**
   * For will-quit: the running stop, or null when this quit keeps the agents.
   * Why remembered: will-quit can fire again meanwhile, and that pass must wait for the same stop.
   */
  stopIfRequested(): Promise<void> | null {
    if (!this.stopping && this.requested) {
      this.stopping = this.deps.stopAgents()
    }
    return this.stopping
  }
}
