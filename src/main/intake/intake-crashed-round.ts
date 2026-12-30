import type { IntakeRound, IntakeRunningRound } from '../../shared/intake-types'
import type { IntakeCandidateStore } from './intake-workspace-ops'

// Why: nobody awaits a background round, so an unexpected throw must still land in `rounds`; never throws.
export function recordCrashedIntakeRound(
  deps: {
    store: Pick<IntakeCandidateStore, 'getIntakeState' | 'getIntakeSettings' | 'recordIntakeRound'>
    now: () => number
  },
  info: IntakeRunningRound,
  error: unknown
): IntakeRound {
  let recorded: IntakeRound | undefined
  let connectorId = ''
  try {
    recorded = deps.store.getIntakeState().rounds.find((entry) => entry.id === info.id)
    connectorId = deps.store.getIntakeSettings().connectorId
  } catch {
    // Fall back to what the service itself knows about the round.
  }
  const round: IntakeRound = {
    ...(recorded ?? {
      id: info.id,
      connectorId,
      trigger: info.trigger,
      ...(info.source ? { source: info.source } : {}),
      startedAt: info.startedAt,
      read: { rooms: 0, mails: 0 },
      counts: { candidates: 0, excluded: 0, registered: 0, pending: 0 }
    }),
    finishedAt: deps.now(),
    outcome: 'failed',
    acked: false,
    errors: [
      ...(recorded?.errors ?? []),
      { kind: 'internal', message: error instanceof Error ? error.message : String(error) }
    ]
  }
  try {
    deps.store.recordIntakeRound(round)
  } catch {
    // lastSettled still answers getRound for this id.
  }
  return round
}
