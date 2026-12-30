import type { AgentStatusIpcPayload } from '../../shared/agent-status-types'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { GrantReceiverProbe } from './work-room-grant-receivers'
import { WorkRoomGrantService, type WorkRoomGrantStore } from './work-room-grant-service'

type GrantStore = WorkRoomGrantStore & {
  listWorkspaceSessions: () => ReturnType<GrantReceiverProbe['workspaceSessions']>
}

/** The desktop's grant service: terminals from the runtime, agent sessions from the hook server, panes from the Store. */
export function createWorkRoomGrants(deps: {
  store: GrantStore
  runtime: Pick<OrcaRuntimeService, 'resolveRoomGrantTerminal'>
  hookStatuses: () => readonly AgentStatusIpcPayload[]
}): WorkRoomGrantService {
  const probe: GrantReceiverProbe = {
    liveTerminal: (ref) => deps.runtime.resolveRoomGrantTerminal(ref),
    agentSessions: () =>
      deps
        .hookStatuses()
        .flatMap((status) =>
          status.providerSession?.id
            ? [{ paneKey: status.paneKey, sessionId: status.providerSession.id }]
            : []
        ),
    workspaceSessions: () => deps.store.listWorkspaceSessions()
  }
  return new WorkRoomGrantService({ store: deps.store, probe })
}
