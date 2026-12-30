/** A pane the renderer reports as hibernated (35); its agent can be resumed in place. */
export type SleepingAgentPane = { paneKey: string; worktreeId: string; agent?: string }

/** A handle whose pane was hibernated; kept so the same handle works again after the wake. */
export type DormantTerminalHandle = {
  handle: string
  paneKey: string
  worktreeId: string
  sleptAt: number
  /** The slept agent (from the renderer's sleeping record); its hook status is gone with the PTY. */
  agent?: string
}

export type TerminalSleepErrorCode =
  | 'terminal_sleeping'
  | 'terminal_wake_unavailable'
  | 'terminal_wake_timeout'

// Why: bounds memory if panes hibernate and are closed without ever waking.
const MAX_DORMANT_HANDLES = 500

export class TerminalSleepError extends Error {
  readonly code: TerminalSleepErrorCode
  readonly data: { handle: string; worktreeId: string }

  constructor(code: TerminalSleepErrorCode, dormant: DormantTerminalHandle, message: string) {
    super(message)
    this.name = 'TerminalSleepError'
    this.code = code
    this.data = { handle: dormant.handle, worktreeId: dormant.worktreeId }
  }
}

export function terminalSleepingError(dormant: DormantTerminalHandle): TerminalSleepError {
  return new TerminalSleepError(
    'terminal_sleeping',
    dormant,
    `Terminal ${dormant.handle} is asleep (agent hibernation). Its agent is not dead: ` +
      '`terminal send`, `terminal wait --for tui-idle` and `orchestration dispatch --inject` wake it ' +
      'and keep the same handle; `orchestration send` wakes it and delivers once it is idle.'
  )
}

/**
 * Remembers which panes are hibernated and which handle each one had, so a
 * resumed agent keeps its `term_…` handle (the pane key survives `live`
 * hibernation; only the PTY is replaced).
 */
export class SleepingTerminalHandles {
  private sleepingPanes = new Map<string, SleepingAgentPane>()
  private dormantByHandle = new Map<string, DormantTerminalHandle>()
  private dormantHandleByPaneKey = new Map<string, string>()

  setSleepingPanes(panes: readonly SleepingAgentPane[] | undefined): void {
    this.sleepingPanes = new Map((panes ?? []).map((pane) => [pane.paneKey, pane]))
  }

  getSleepingPane(paneKey: string): SleepingAgentPane | null {
    return this.sleepingPanes.get(paneKey) ?? null
  }

  /** Keep the retiring handle only when its pane is going to sleep, not when it closed or exited. */
  retire(handle: string, paneKey: string, now = Date.now()): boolean {
    const pane = this.sleepingPanes.get(paneKey)
    if (!pane) {
      return false
    }
    const previous = this.dormantHandleByPaneKey.get(paneKey)
    if (previous && previous !== handle) {
      this.dormantByHandle.delete(previous)
    }
    this.dormantByHandle.set(handle, {
      handle,
      paneKey,
      worktreeId: pane.worktreeId,
      sleptAt: now,
      ...(pane.agent ? { agent: pane.agent } : {})
    })
    this.dormantHandleByPaneKey.set(paneKey, handle)
    this.evictOverflow()
    return true
  }

  get(handle: string): DormantTerminalHandle | null {
    return this.dormantByHandle.get(handle) ?? null
  }

  getForPane(paneKey: string): DormantTerminalHandle | null {
    const handle = this.dormantHandleByPaneKey.get(paneKey)
    return handle ? (this.dormantByHandle.get(handle) ?? null) : null
  }

  list(): DormantTerminalHandle[] {
    return [...this.dormantByHandle.values()]
  }

  /** The woken pane's new PTY takes back its old handle. */
  takeForPane(paneKey: string): string | null {
    const handle = this.dormantHandleByPaneKey.get(paneKey)
    if (!handle) {
      return null
    }
    this.dormantHandleByPaneKey.delete(paneKey)
    this.dormantByHandle.delete(handle)
    return handle
  }

  /** Forget handles whose pane neither sleeps nor exists any more (closed while asleep). */
  prune(existingPaneKeys: ReadonlySet<string>): void {
    for (const dormant of this.dormantByHandle.values()) {
      if (!this.sleepingPanes.has(dormant.paneKey) && !existingPaneKeys.has(dormant.paneKey)) {
        this.dormantByHandle.delete(dormant.handle)
        this.dormantHandleByPaneKey.delete(dormant.paneKey)
      }
    }
  }

  private evictOverflow(): void {
    while (this.dormantByHandle.size > MAX_DORMANT_HANDLES) {
      const oldest = [...this.dormantByHandle.values()].sort((a, b) => a.sleptAt - b.sleptAt)[0]
      if (!oldest) {
        return
      }
      this.dormantByHandle.delete(oldest.handle)
      this.dormantHandleByPaneKey.delete(oldest.paneKey)
    }
  }
}
