import { randomUUID } from 'node:crypto'
import { isWorkGroup } from '../../shared/project-groups'
import type {
  IntakeRound,
  IntakeRoundOutcome,
  IntakeRoundSource,
  IntakeSettings
} from '../../shared/intake-types'
import type { Store } from '../persistence'
import type { ConnectorCommands } from './connector-commands'
import type { ConnectorExitClass, ConnectorFailure } from './connector-output'
import { planIntakeRound } from './intake-round-plan'

export type IntakeRegistrarStore = Pick<
  Store,
  | 'getIntakeState'
  | 'getIntakeSettings'
  | 'addIntakeCandidates'
  | 'removeIntakeCandidates'
  | 'recordIntakeRound'
  | 'flushOrThrow'
  | 'getProjectGroups'
  | 'getScheduleItems'
>

export type IntakeRegistrarDeps = {
  store: IntakeRegistrarStore
  connector: (settings: IntakeSettings) => ConnectorCommands
  now?: () => number
  createRoundId?: () => string
  onStderr?: (chunk: string) => void
}

function outcomeOf(exitClass: ConnectorExitClass): IntakeRoundOutcome {
  switch (exitClass) {
    case 'ok':
      return 'ok'
    case 'partial':
      return 'partial'
    case 'auth-required':
      return 'auth-required'
    case 'usage':
    case 'failed':
      return 'failed'
  }
}

const EMPTY_COUNTS = { candidates: 0, excluded: 0, registered: 0, pending: 0 }

function failedRound(base: IntakeRound, failure: ConnectorFailure, now: number): IntakeRound {
  // Why: a connector built before `pull --source` refuses the flag as a usage error.
  const hint =
    base.source && failure.exitClass === 'usage'
      ? ' (this connector may not support `pull --source` yet; update it, or check both sources)'
      : ''
  return {
    ...base,
    finishedAt: now,
    outcome: outcomeOf(failure.exitClass),
    exitCode: failure.exitCode,
    acked: false,
    errors: [{ kind: failure.errorKind, message: `${failure.message}${hint}` }]
  }
}

/** Pull, compare, store, then ack; why last: ack advances the watermark, so unsaved candidates would be lost. */
export async function runIntakeRound(
  deps: IntakeRegistrarDeps,
  trigger: IntakeRound['trigger'],
  source?: IntakeRoundSource
): Promise<IntakeRound> {
  const now = deps.now ?? Date.now
  const settings = deps.store.getIntakeSettings()
  const base: IntakeRound = {
    id: deps.createRoundId?.() ?? randomUUID(),
    connectorId: settings.connectorId,
    trigger,
    ...(source ? { source } : {}),
    startedAt: now(),
    outcome: 'failed',
    read: { rooms: 0, mails: 0 },
    counts: EMPTY_COUNTS
  }
  const commands = deps.connector(settings)
  const pull = await commands.pull({ source, onStderr: deps.onStderr })
  if (!pull.ok) {
    const round = failedRound(base, pull, now())
    deps.store.recordIntakeRound(round)
    return round
  }

  const report = pull.value
  const plan = planIntakeRound({
    roundId: base.id,
    connectorId: settings.connectorId,
    now: now(),
    state: deps.store.getIntakeState(),
    report,
    works: deps.store.getProjectGroups().filter(isWorkGroup),
    scheduleItems: deps.store.getScheduleItems(),
    undatedItem: settings.undatedItem
  })
  const empty = report.candidates.length === 0 && report.excluded.length === 0
  const saved: IntakeRound = {
    ...base,
    outcome:
      pull.exitCode === 1
        ? 'failed'
        : pull.exitCode === 20
          ? 'partial'
          : empty
            ? 'nothing-new'
            : 'ok',
    exitCode: pull.exitCode,
    acked: false,
    read: report.read,
    ...(report.deferred ? { deferredRooms: report.deferred.rooms } : {}),
    counts: plan.counts,
    ...(report.usage?.costUsd !== undefined ? { costUsd: report.usage.costUsd } : {})
  }
  const errors: NonNullable<IntakeRound['errors']> = [
    ...(report.errors ?? []).map((error) => ({
      ...(error.roomLabel ? { roomLabel: error.roomLabel } : {}),
      ...(error.kind ? { kind: error.kind } : {}),
      message: error.message
    })),
    ...plan.malformed.map((message) => ({ kind: 'invalid-output', message }))
  ]

  try {
    deps.store.removeIntakeCandidates(plan.removeIds)
    deps.store.addIntakeCandidates(plan.add)
    deps.store.recordIntakeRound({ ...saved, ...(errors.length ? { errors } : {}) })
    // Why: in memory is not saved; a crash after ack but before the debounced write would lose them.
    deps.store.flushOrThrow()
  } catch (error) {
    const round: IntakeRound = {
      ...saved,
      finishedAt: now(),
      outcome: 'failed',
      errors: [
        ...errors,
        {
          kind: 'io',
          message: `candidates were not saved, so the connector was not acked: ${String(error)}`
        }
      ]
    }
    deps.store.recordIntakeRound(round)
    return round
  }

  if (pull.exitCode === 1) {
    // Why: exit 1 means no source finished, so its cursor holds nothing worth advancing.
    const round: IntakeRound = { ...saved, finishedAt: now(), ...(errors.length ? { errors } : {}) }
    deps.store.recordIntakeRound(round)
    return round
  }
  const ack = await commands.ack(report.cursor)
  const acked = ack.ok && ack.value.acked
  if (!acked) {
    errors.push({
      kind: ack.ok ? 'ack' : ack.errorKind,
      message: ack.ok ? 'connector did not accept the cursor' : `ack failed: ${ack.message}`
    })
  }
  const round: IntakeRound = {
    ...saved,
    finishedAt: now(),
    acked,
    ...(errors.length ? { errors } : {})
  }
  deps.store.recordIntakeRound(round)
  return round
}
