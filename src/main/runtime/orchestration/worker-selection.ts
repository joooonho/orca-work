export type WorkerCandidate = {
  handle: string
  connected: boolean
  sleeping: boolean
  /** Orca hands it messages without typing (Claude). */
  takesMessages: boolean
  /** `starting`: Orca launched Claude in it and that Claude has not registered yet. `none`: a shell or another program. */
  agent: 'running' | 'starting' | 'none' | 'unknown'
  /** Its waiter hook polled at least once, so its Claude did start. */
  registered: boolean
  /** Orca knows which pane it is; without that, messages cannot be matched to its hooks. */
  paneKnown: boolean
}

export type WorkerSelection =
  | { kind: 'worker'; worker: WorkerCandidate }
  /** Terminals that may hold the worker; starting another could put two agents in the worktree. */
  | { kind: 'unidentified'; terminals: WorkerCandidate[] }
  | { kind: 'none' }

function isUsable(candidate: WorkerCandidate): boolean {
  if (candidate.sleeping) {
    return true
  }
  const hasAgent = candidate.agent === 'running' || candidate.agent === 'starting'
  return candidate.connected && candidate.paneKnown && hasAgent
}

/** The worktree's resident worker: its first usable Claude, else its first other agent. */
export function selectResidentWorker(
  candidates: readonly WorkerCandidate[],
  callerHandle: string | null
): WorkerSelection {
  // Why: a coordinator running in the same worktree must not hand the task to itself.
  const others = candidates.filter((candidate) => candidate.handle !== callerHandle)
  const usable = others.filter(isUsable)
  const worker = usable.find((candidate) => candidate.takesMessages) ?? usable[0]
  if (worker) {
    return { kind: 'worker', worker }
  }
  const terminals = others.filter((candidate) => candidate.connected && candidate.agent !== 'none')
  return terminals.length > 0 ? { kind: 'unidentified', terminals } : { kind: 'none' }
}
