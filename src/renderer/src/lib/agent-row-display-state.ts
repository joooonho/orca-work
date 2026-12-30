import type { AgentDotState } from '@/components/AgentStateDot'
import type { DashboardAgentRow } from '@/components/dashboard/useDashboardData'
import type { AgentStatusState } from '../../../shared/agent-status-types'

type AgentRowDisplayInput = Pick<DashboardAgentRow, 'entry' | 'state' | 'rowSource'> &
  Partial<Pick<DashboardAgentRow, 'agentExited' | 'agentSleeping' | 'heldMessageCount'>>

function asDotState(state: AgentStatusState | 'idle'): AgentDotState {
  switch (state) {
    case 'working':
    case 'blocked':
    case 'waiting':
    case 'done':
    case 'idle':
      return state
  }
  return 'idle'
}

/** Background Bash/Monitor/workflow tasks a finished Claude turn left running in this live pane. */
export function getAgentRowBackgroundTaskCount(agent: AgentRowDisplayInput): number {
  // Why: a retained row's pane is gone (closed or hibernated), and its background tasks died with the PTY.
  if (
    agent.state !== 'done' ||
    agent.rowSource === 'retained' ||
    agent.agentExited === true ||
    agent.agentSleeping === true
  ) {
    return 0
  }
  const count = agent.entry.backgroundTaskCount
  return typeof count === 'number' && count > 0 ? count : 0
}

/** One dot state per row, shared by the sidebar rows and their worktree summary. */
export function getAgentRowDotState(agent: AgentRowDisplayInput): AgentDotState {
  // Why (53): only a shell is left in the pane, so nothing will act on "done" or take new messages.
  if (agent.agentExited === true) {
    return 'exited'
  }
  if (agent.agentSleeping === true) {
    return 'sleeping'
  }
  if (agent.entry.interrupted === true) {
    return 'interrupted'
  }
  // Why (53): Claude reports done while a Monitor or background shell still runs; "done" would say the work is over.
  if (getAgentRowBackgroundTaskCount(agent) > 0) {
    return 'background'
  }
  return asDotState(agent.state)
}

/** Short fact that overrides the row's usual secondary text, or null when there is none. */
export function getAgentRowStatusNotice(agent: AgentRowDisplayInput): string | null {
  const held = agent.heldMessageCount ?? 0
  const heldText = held === 1 ? '1 message waiting' : `${held} messages waiting`
  if (agent.agentExited === true) {
    // Why: the held mail is delivered once an agent runs in this pane again, so say how to release it.
    return held > 0 ? `Agent exited · ${heldText} until an agent runs here again` : 'Agent exited'
  }
  if (held > 0) {
    return heldText
  }
  const background = getAgentRowBackgroundTaskCount(agent)
  if (background > 0) {
    return background === 1 ? '1 background task running' : `${background} background tasks running`
  }
  return null
}
