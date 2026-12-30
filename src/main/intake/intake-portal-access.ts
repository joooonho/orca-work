import type {
  IntakeConnectorCallFailure,
  IntakeConnectorCallResult,
  IntakeLoginView,
  IntakeReadView,
  IntakeSessionSnapshot,
  IntakeSessionState,
  IntakeSourcesView
} from '../../shared/intake-hub-types'
import { INTAKE_STATUS_PROBE_CAP_MS } from '../../shared/intake-timeouts'
import type { IntakeRound } from '../../shared/intake-types'
import { createConnectorCommands } from './connector-commands'
import type { ConnectorSourcesReport } from './connector-hub-output'
import type { ConnectorFailure, ConnectorOutcome, ConnectorStatusReport } from './connector-output'
import type { ConnectorRunner } from './connector-process'
import {
  INTAKE_CONNECTOR_BUSY_ERROR_KIND,
  INTAKE_ROUND_RUNNING_ERROR_KIND,
  intakeLaneFailure,
  settleWithin,
  type IntakeConnectorLane
} from './intake-connector-lane'
import { buildIntakeSourcesView } from './intake-sources-view'
import type { IntakeCandidateStore } from './intake-workspace-ops'

const MAX_CACHED_READS = 20
const BUSY_KINDS = new Set([INTAKE_CONNECTOR_BUSY_ERROR_KIND, INTAKE_ROUND_RUNNING_ERROR_KIND])
// Why: these end a probe without the connector saying anything about the session.
const UNANSWERED_PROBE_KINDS = new Set([...BUSY_KINDS, 'internal', 'timeout'])

export type IntakeConnectorCallOptions = {
  /** How long a queued command waits for its turn before answering busy. */
  waitMs: number
  /** The connector's own time limit. */
  timeoutMs?: number
}

export type IntakePortalAccessDeps = {
  lane: IntakeConnectorLane
  store: Pick<IntakeCandidateStore, 'getIntakeSettings' | 'getIntakeState'>
  runConnector: ConnectorRunner
  now: () => number
  onSessionChanged?: () => void
  /** How long a probe's own run may take before it reads as unknown. */
  probeCapMs?: number
}

export function toIntakeCallFailure(failure: ConnectorFailure): IntakeConnectorCallFailure {
  const reason: IntakeConnectorCallFailure['reason'] = BUSY_KINDS.has(failure.errorKind)
    ? 'busy'
    : failure.exitClass === 'auth-required'
      ? 'auth-required'
      : failure.errorKind === 'not-configured' || failure.errorKind === 'connector-missing'
        ? 'not-configured'
        : 'failed'
  return {
    ok: false,
    reason,
    errorKind: failure.errorKind,
    message: failure.message,
    exitCode: failure.exitCode
  }
}

/** The hub's direct connector calls; each waits its turn in the lane, so it never races a round. */
export class IntakePortalAccess {
  private session: IntakeSessionSnapshot | null = null
  private readonly reads = new Map<string, IntakeReadView>()

  constructor(private readonly deps: IntakePortalAccessDeps) {}

  private commands() {
    return createConnectorCommands(this.deps.store.getIntakeSettings(), this.deps.runConnector)
  }

  getSession(): IntakeSessionSnapshot | null {
    return this.session
  }

  private noteSession(
    state: IntakeSessionState,
    learnedFrom: IntakeSessionSnapshot['learnedFrom'],
    detail: { account?: string | null; errorKind?: string } = {}
  ): void {
    const previous = this.session
    this.session = {
      state,
      account: detail.account !== undefined ? detail.account : (previous?.account ?? null),
      checkedAt: this.deps.now(),
      ...(detail.errorKind ? { errorKind: detail.errorKind } : {}),
      learnedFrom
    }
    if (previous?.state !== state || previous.account !== this.session.account) {
      this.deps.onSessionChanged?.()
    }
  }

  private noteFailure(
    failure: ConnectorFailure,
    learnedFrom: IntakeSessionSnapshot['learnedFrom']
  ) {
    if (failure.exitClass === 'auth-required') {
      this.noteSession('loggedout', learnedFrom, { errorKind: failure.errorKind })
    }
  }

  noteRound(round: IntakeRound): void {
    if (round.outcome === 'auth-required') {
      this.noteSession('loggedout', 'round', { errorKind: 'auth-required' })
    } else if (round.outcome !== 'failed') {
      this.noteSession('authenticated', 'round')
    }
  }

  /** Never rejects or hangs (R4-2, R4-3): an unanswered probe reads as an unknown session. */
  async probe(
    options: IntakeConnectorCallOptions
  ): Promise<ConnectorOutcome<ConnectorStatusReport>> {
    const outcome = await settleWithin(
      this.deps.lane.probe(() => this.commands().status(options.timeoutMs), options),
      options.waitMs + (this.deps.probeCapMs ?? INTAKE_STATUS_PROBE_CAP_MS),
      () => intakeLaneFailure('timeout', 'the session probe did not answer in time')
    )
    if (outcome.ok) {
      const { state, account, error } = outcome.value
      if (!(state === 'unknown' && error && BUSY_KINDS.has(error.kind))) {
        this.noteSession(state, 'probe', { account: account ?? undefined, errorKind: error?.kind })
      }
      return outcome
    }
    if (!UNANSWERED_PROBE_KINDS.has(outcome.errorKind)) {
      this.noteFailure(outcome, 'probe')
      return outcome
    }
    if (!BUSY_KINDS.has(outcome.errorKind)) {
      this.noteSession('unknown', 'probe', { errorKind: outcome.errorKind })
    }
    return {
      ok: true,
      exitCode: 1,
      value: {
        state: 'unknown',
        sources: [],
        error: { kind: outcome.errorKind, message: outcome.message }
      }
    }
  }

  sources(
    options: IntakeConnectorCallOptions
  ): Promise<IntakeConnectorCallResult<IntakeSourcesView>> {
    return this.listSources(() => this.commands().sources(options.timeoutMs), options)
  }

  /** `sources --all`: only when a person asks for a room past the connector's default list. */
  allSources(
    options: IntakeConnectorCallOptions
  ): Promise<IntakeConnectorCallResult<IntakeSourcesView>> {
    return this.listSources(() => this.commands().allSources(options.timeoutMs), options)
  }

  private async listSources(
    list: () => Promise<ConnectorOutcome<ConnectorSourcesReport>>,
    options: IntakeConnectorCallOptions
  ): Promise<IntakeConnectorCallResult<IntakeSourcesView>> {
    const outcome = await this.deps.lane.run(list, options)
    if (!outcome.ok) {
      this.noteFailure(outcome, 'sources')
      return toIntakeCallFailure(outcome)
    }
    this.noteSession('authenticated', 'sources')
    const { candidates } = this.deps.store.getIntakeState()
    const { connectorId } = this.deps.store.getIntakeSettings()
    return { ok: true, ...buildIntakeSourcesView(outcome.value, candidates, connectorId) }
  }

  async read(
    roomRef: string,
    options: IntakeConnectorCallOptions
  ): Promise<IntakeConnectorCallResult<IntakeReadView>> {
    const outcome = await this.deps.lane.run(
      () => this.commands().read(roomRef, options.timeoutMs),
      options
    )
    if (!outcome.ok) {
      this.noteFailure(outcome, 'read')
      return toIntakeCallFailure(outcome)
    }
    this.noteSession('authenticated', 'read')
    const view: IntakeReadView = { ...outcome.value, readAt: this.deps.now() }
    // Why keep it: a candidate made from this conversation takes its excerpt from here, not the renderer.
    this.reads.delete(view.room.ref)
    this.reads.set(view.room.ref, view)
    for (const key of this.reads.keys()) {
      if (this.reads.size <= MAX_CACHED_READS) {
        break
      }
      this.reads.delete(key)
    }
    return { ok: true, ...view }
  }

  lastRead(roomRef: string): IntakeReadView | undefined {
    return this.reads.get(roomRef)
  }

  /** D3: Orca keeps neither the id nor the password; both go to the connector's stdin only. */
  async login(
    credentials: { username: string; password: string },
    options: IntakeConnectorCallOptions
  ): Promise<IntakeConnectorCallResult<IntakeLoginView>> {
    const outcome = await this.deps.lane.run(
      () => this.commands().login(credentials, options.timeoutMs),
      options
    )
    if (!outcome.ok) {
      this.noteFailure(outcome, 'login')
      return toIntakeCallFailure(outcome)
    }
    const { account, credentialSaved } = outcome.value
    this.noteSession('authenticated', 'login', { account })
    return { ok: true, state: 'authenticated', account, credentialSaved }
  }
}
