import { randomUUID } from 'node:crypto'
import {
  INTAKE_CANDIDATE_TABS,
  type IntakeAvailableStatus,
  type IntakeCandidateTab,
  type IntakeChangedEvent,
  type IntakeConnectorCallResult,
  type IntakeConversationCandidateResult,
  type IntakeFolderPreview,
  type IntakeLoginView,
  type IntakeReadView,
  type IntakeSourcesView,
  type IntakeStatusProbe
} from '../../shared/intake-hub-types'
import type { IntakeSettingsUpdate } from '../../shared/intake-settings'
import { INTAKE_ROUND_CONNECTOR_WAIT_MS } from '../../shared/intake-timeouts'
import {
  INTAKE_CANDIDATE_STATES,
  type IntakeCandidate,
  type IntakeCandidateState,
  type IntakeRound,
  type IntakeRoundLookup,
  type IntakeRoundSource,
  type IntakeRunningRound,
  type IntakeRunNowResult,
  type IntakeSettings
} from '../../shared/intake-types'
import { todayIsoDate } from '../../shared/work-schedule'
import { createConnectorCommands } from './connector-commands'
import type { ConnectorRunner } from './connector-process'
import type { IntakeAcceptRequest, IntakeAcceptResult } from './intake-accept'
import { IntakeCandidateActions, type IntakeRoundRevertResult } from './intake-candidate-actions'
import { IntakeConnectorLane } from './intake-connector-lane'
import { IntakePortalAccess, type IntakeConnectorCallOptions } from './intake-portal-access'
import { recordCrashedIntakeRound } from './intake-crashed-round'
import { runIntakeRound } from './intake-registrar'
import type { IntakeRevertResult } from './intake-revert'
import type { IntakeCandidateStore, IntakeWorkspaceOps } from './intake-workspace-ops'
import { WorkRoomLinker } from '../work-rooms/work-room-links'
import { WorkRoomService } from '../work-rooms/work-room-service'
import { WorkRoomSendService } from '../work-rooms/work-room-send-service'
import type { WorkRoomGrantService } from '../work-rooms/work-room-grant-service'
import type { WorkRoomSendChangedEvent } from '../../shared/work-room-send-types'

export type IntakeServiceDeps = {
  store: IntakeCandidateStore
  ops: IntakeWorkspaceOps
  runConnector: ConnectorRunner
  now?: () => number
  today?: () => string
  onConnectorStderr?: (chunk: string) => void
  /** Pending count and round changes, for the hub badge; a throwing listener never breaks an action. */
  onChanged?: (event: IntakeChangedEvent) => void
  onWorkRoomSendsChanged?: (event: WorkRoomSendChangedEvent) => void
  /** How long a round waits for hub commands already queued on the connector (R4-3). */
  roundConnectorWaitMs?: number
  statusProbeCapMs?: number
  /** Where room-attach saves files; the desktop passes `<userData>/work-room-attachments`. */
  workRoomAttachmentsRoot?: string
  /** Who hears about and may send to each linked room (36); the desktop builds it over the runtime. */
  workRoomGrants?: WorkRoomGrantService
}

export type IntakeStatus = IntakeAvailableStatus

/** The desktop-local intake surface behind `orca intake` and the hub; one round at a time. */
export class IntakeService {
  private running: { info: IntakeRunningRound; done: Promise<IntakeRound> } | null = null
  private lastSettled: IntakeRound | null = null
  private readonly now: () => number
  private readonly today: () => string
  private readonly lane = new IntakeConnectorLane(() => this.running !== null)
  private readonly portal: IntakePortalAccess
  private readonly candidates: IntakeCandidateActions
  /** Room commands skip the lane: they take no connector lock, so a round never blocks them. */
  readonly workRooms: WorkRoomService
  /** Linking lists rooms through the lane, like the Work screen's room picker. */
  readonly workRoomLinks: WorkRoomLinker
  /** Sends skip the lane as well: portal-connector-send takes no state-folder lock (contract §4). */
  readonly workRoomSends: WorkRoomSendService
  readonly workRoomGrants: WorkRoomGrantService | null

  constructor(private readonly deps: IntakeServiceDeps) {
    this.now = deps.now ?? Date.now
    this.today = deps.today ?? (() => todayIsoDate())
    this.workRooms = new WorkRoomService({
      store: deps.store,
      runConnector: deps.runConnector,
      now: this.now,
      attachmentsRoot: deps.workRoomAttachmentsRoot
    })
    this.portal = new IntakePortalAccess({
      lane: this.lane,
      store: deps.store,
      runConnector: deps.runConnector,
      now: this.now,
      onSessionChanged: () => this.emit('session-changed'),
      probeCapMs: deps.statusProbeCapMs
    })
    this.workRoomGrants = deps.workRoomGrants ?? null
    this.workRoomLinks = new WorkRoomLinker({
      ...deps,
      rooms: this.workRooms,
      intake: this,
      grants: deps.workRoomGrants
    })
    this.workRoomSends = new WorkRoomSendService({
      ...deps,
      grants: deps.workRoomGrants,
      now: this.now,
      onChanged: deps.onWorkRoomSendsChanged
    })
    this.candidates = new IntakeCandidateActions({
      store: deps.store,
      ops: deps.ops,
      now: this.now,
      today: this.today,
      onChanged: () => this.emit('candidates-changed')
    })
  }

  private emit(reason: IntakeChangedEvent['reason'], round?: IntakeRound): void {
    if (!this.deps.onChanged) {
      return
    }
    try {
      const pendingCount = this.deps.store
        .getIntakeState()
        .candidates.filter((candidate) => candidate.state === 'pending').length
      this.deps.onChanged({
        reason,
        pendingCount,
        runningRound: this.running?.info ?? null,
        ...(round ? { round } : {})
      })
    } catch (error) {
      console.warn('[intake] change listener failed:', error)
    }
  }

  async status(options: { probe?: boolean; waitMs?: number } = {}): Promise<IntakeStatus> {
    const state = this.deps.store.getIntakeState()
    const settings = this.deps.store.getIntakeSettings()
    const counts = Object.fromEntries(INTAKE_CANDIDATE_STATES.map((key) => [key, 0])) as Record<
      IntakeCandidateState,
      number
    >
    for (const candidate of state.candidates) {
      counts[candidate.state] += 1
    }
    const tabCounts = Object.fromEntries(
      Object.entries(INTAKE_CANDIDATE_TABS).map(([tab, states]) => [
        tab,
        states.reduce((sum, key) => sum + counts[key], 0)
      ])
    ) as Record<IntakeCandidateTab, number>
    const probe: IntakeStatusProbe = !options.probe
      ? 'not-requested'
      : !settings.connectorPath
        ? 'not-configured'
        : this.running
          ? 'skipped-round-running'
          : 'ran'
    const connector =
      probe === 'ran' ? await this.portal.probe({ waitMs: options.waitMs ?? 0 }) : null
    return {
      available: true,
      settings,
      runningRound: this.running?.info ?? null,
      lastRound: state.rounds.at(-1) ?? null,
      counts,
      tabCounts,
      probe,
      connector,
      session: this.portal.getSession()
    }
  }

  getSettings(): IntakeSettings {
    return this.deps.store.getIntakeSettings()
  }

  updateSettings(update: IntakeSettingsUpdate): IntakeSettings {
    return this.deps.store.updateIntakeSettings(update)
  }

  listRounds(limit = 10): IntakeRound[] {
    return this.deps.store.getIntakeState().rounds.slice(-Math.max(1, limit)).toReversed()
  }

  listCandidates(
    filter: {
      state?: IntakeCandidateState | 'all'
      tab?: IntakeCandidateTab
      roundId?: string
    } = {}
  ): IntakeCandidate[] {
    const states: readonly IntakeCandidateState[] | 'all' = filter.tab
      ? INTAKE_CANDIDATE_TABS[filter.tab]
      : filter.state === 'all'
        ? 'all'
        : [filter.state ?? 'pending']
    return this.deps.store
      .getIntakeState()
      .candidates.filter(
        (candidate) =>
          (states === 'all' || states.includes(candidate.state)) &&
          (!filter.roundId || candidate.roundId === filter.roundId)
      )
  }

  getRunningRound(): IntakeRunningRound | null {
    return this.running?.info ?? null
  }

  getRound(roundId: string): IntakeRoundLookup {
    if (this.running?.info.id === roundId) {
      return { state: 'running', running: this.running.info }
    }
    const round =
      this.deps.store.getIntakeState().rounds.find((entry) => entry.id === roundId) ??
      (this.lastSettled?.id === roundId ? this.lastSettled : undefined)
    if (!round) {
      throw new Error(`intake_round_not_found: ${roundId}`)
    }
    return { state: 'finished', round }
  }

  /** Starts a round and returns at once; one at a time, whatever its source, so two rounds never race on the cursor. */
  runNow(request: { source?: IntakeRoundSource } = {}): IntakeRunNowResult {
    if (this.running) {
      return { ...this.running.info, alreadyRunning: true }
    }
    const info: IntakeRunningRound = {
      id: randomUUID(),
      trigger: 'manual',
      ...(request.source ? { source: request.source } : {}),
      startedAt: this.now()
    }
    // Why: a pull started while a hub command holds the connector would find it busy and fail the round.
    const done = this.lane
      .settled(this.deps.roundConnectorWaitMs ?? INTAKE_ROUND_CONNECTOR_WAIT_MS)
      .then(() =>
        runIntakeRound(
          {
            store: this.deps.store,
            connector: (settings) => createConnectorCommands(settings, this.deps.runConnector),
            now: this.now,
            createRoundId: () => info.id,
            onStderr: this.deps.onConnectorStderr
          },
          info.trigger,
          info.source
        )
      )
      .catch((error: unknown) =>
        recordCrashedIntakeRound({ store: this.deps.store, now: this.now }, info, error)
      )
      .then((round) => {
        this.lastSettled = round
        this.running = null
        this.portal.noteRound(round)
        this.emit('round-finished', round)
        return round
      })
    this.running = { info, done }
    this.emit('round-started')
    return { ...info, alreadyRunning: false }
  }

  /** Resolves with the running round once it settles, or null when none is running. */
  waitForRunningRound(): Promise<IntakeRound | null> {
    return this.running?.done ?? Promise.resolve(null)
  }

  accept(request: IntakeAcceptRequest): Promise<IntakeAcceptResult> {
    return this.candidates.accept(request)
  }

  dismiss(candidateId: string): IntakeCandidate {
    return this.candidates.dismiss(candidateId)
  }

  revert(request: { candidateId: string; force?: boolean }): Promise<IntakeRevertResult> {
    return this.candidates.revert(request)
  }

  detach(candidateId: string): Promise<IntakeRevertResult> {
    return this.candidates.detach(candidateId)
  }

  revertRound(roundId: string, force = false): Promise<IntakeRoundRevertResult> {
    return this.candidates.revertRound(roundId, force)
  }

  previewFolder(request: { candidateId: string; title?: string }): IntakeFolderPreview {
    return this.candidates.previewFolder(request)
  }

  createFromConversation(request: {
    roomRef: string
    refs: readonly string[]
  }): IntakeConversationCandidateResult {
    return this.candidates.createFromConversation(this.portal.lastRead(request.roomRef), request)
  }

  sources(
    options: IntakeConnectorCallOptions
  ): Promise<IntakeConnectorCallResult<IntakeSourcesView>> {
    return this.portal.sources(options)
  }

  /** Every room the portal has; never called by a round or the hub's own refresh. */
  allSources(
    options: IntakeConnectorCallOptions
  ): Promise<IntakeConnectorCallResult<IntakeSourcesView>> {
    return this.portal.allSources(options)
  }

  read(
    roomRef: string,
    options: IntakeConnectorCallOptions
  ): Promise<IntakeConnectorCallResult<IntakeReadView>> {
    return this.portal.read(roomRef, options)
  }

  login(
    credentials: { username: string; password: string },
    options: IntakeConnectorCallOptions
  ): Promise<IntakeConnectorCallResult<IntakeLoginView>> {
    return this.portal.login(credentials, options)
  }
}
