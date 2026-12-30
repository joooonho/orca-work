import type { PtyIncarnationId } from '../../shared/pty-incarnation'
import type { AgentSessionOwnerBinding } from '../../shared/agent-session-host-authority'

export type PtyProcessInfo = {
  id: string
  incarnationId?: PtyIncarnationId
  cwd: string
  title: string
  /** Owning worktree when the provider can report it authoritatively. */
  worktreeId?: string
  /** Trusted ORCA_TERMINAL_HANDLE exported into this PTY, when known. */
  terminalHandle?: string
  /** ORCA_PANE_KEY exported into this PTY, when known. */
  paneKey?: string
  agentSessionOwners?: AgentSessionOwnerBinding[]
}
