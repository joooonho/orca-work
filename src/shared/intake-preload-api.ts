import type {
  IntakeAcceptRequest,
  IntakeAcceptResult,
  IntakeCandidateTab,
  IntakeChangedEvent,
  IntakeConnectorCallResult,
  IntakeConversationCandidateResult,
  IntakeFolderPreview,
  IntakeLoginView,
  IntakeReadView,
  IntakeRevertOutcome,
  IntakeRevertResult,
  IntakeSourcesView,
  IntakeStatusView
} from './intake-hub-types'
import type {
  IntakeCandidate,
  IntakeCandidateState,
  IntakeRound,
  IntakeRoundLookup,
  IntakeRoundSource,
  IntakeRunningRound,
  IntakeRunNowResult,
  IntakeSettings
} from './intake-types'
import type { WorkRoomLoadStart, WorkRoomResult } from './work-room-types'

/** The hub's intake calls; every one except status rejects with `intake_unavailable` on a remote runtime. */
export type IntakePreloadApi = {
  /** `probe` asks the connector for its session (skipped while a round runs). */
  status: (args?: { probe?: boolean }) => Promise<IntakeStatusView>
  settings: () => Promise<IntakeSettings>
  rounds: (args?: {
    limit?: number
  }) => Promise<{ rounds: IntakeRound[]; running: IntakeRunningRound | null }>
  round: (args: { roundId: string }) => Promise<IntakeRoundLookup>
  /** `tab` wins over `state`; without either, the pending tab. */
  list: (args?: {
    tab?: IntakeCandidateTab
    state?: IntakeCandidateState | 'all'
    roundId?: string
  }) => Promise<IntakeCandidate[]>
  /** Returns at once; the round's end arrives as an `intake:changed` event. Without `source`, both sources. */
  runNow: (args?: { source?: IntakeRoundSource }) => Promise<IntakeRunNowResult>
  accept: (args: IntakeAcceptRequest) => Promise<IntakeAcceptResult>
  dismiss: (args: { candidateId: string }) => Promise<IntakeCandidate>
  revert: (args: {
    candidateId?: string
    roundId?: string
    force?: boolean
  }) => Promise<IntakeRevertOutcome>
  detach: (args: { candidateId: string }) => Promise<IntakeRevertResult>
  sources: () => Promise<IntakeConnectorCallResult<IntakeSourcesView>>
  /** `sources --all`: every room, not just the recent ones; only on a person's explicit request. */
  allSources: () => Promise<IntakeConnectorCallResult<IntakeSourcesView>>
  read: (args: { roomRef: string }) => Promise<IntakeConnectorCallResult<IntakeReadView>>
  /** The password goes to the connector's stdin only; Orca stores neither field. */
  login: (args: {
    username: string
    password: string
  }) => Promise<IntakeConnectorCallResult<IntakeLoginView>>
  /** Needs a `read` of the room first; the excerpt comes from that read, not from the caller. */
  createFromConversation: (args: {
    roomRef: string
    refs: string[]
  }) => Promise<IntakeConversationCandidateResult>
  previewFolder: (args: { candidateId: string; title?: string }) => Promise<IntakeFolderPreview>
  /** Starts loading `days` of a room the Work links; answers not-available on a remote runtime instead of rejecting. */
  loadWorkRoom: (args: {
    groupId: string
    room: string
    days: number
  }) => Promise<WorkRoomResult<WorkRoomLoadStart>>
  onChanged: (callback: (event: IntakeChangedEvent) => void) => () => void
}
