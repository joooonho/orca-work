import { buildConversationCandidate } from '../../shared/intake-conversation-candidate'
import type {
  IntakeConversationCandidateResult,
  IntakeFolderPreview,
  IntakeReadView,
  IntakeRoundRevertResult
} from '../../shared/intake-hub-types'
import { intakeRefKey } from '../../shared/intake-state'
import type { IntakeCandidate, IntakeCandidateState } from '../../shared/intake-types'
import { isWorkGroup } from '../../shared/project-groups'
import {
  acceptIntakeCandidate,
  findIntakeCandidate,
  type IntakeAcceptRequest,
  type IntakeAcceptResult
} from './intake-accept'
import { findEvidenceDuplicate } from './intake-evidence-match'
import {
  IntakeRevertNeedsConfirmationError,
  revertIntakeCandidate,
  type IntakeRevertResult
} from './intake-revert'
import { planIntakeWorkFolder, previewIntakeWorkFolder } from './intake-work-folder'
import type { IntakeCandidateStore, IntakeWorkspaceOps } from './intake-workspace-ops'

export type { IntakeRoundRevertResult }

export type IntakeCandidateActionDeps = {
  store: IntakeCandidateStore
  ops: IntakeWorkspaceOps
  now: () => number
  today: () => string
  onChanged: () => void
}

const DISMISSABLE_STATES = new Set<IntakeCandidateState>(['pending', 'reverted', 'excluded'])
// Why: a row a person may make again from the same messages; a registered one must be reverted first.
const REPLACEABLE_STATES = new Set<IntakeCandidateState>(['dismissed', 'reverted', 'excluded'])

/** What a person does to candidates; one change per candidate at a time. */
export class IntakeCandidateActions {
  // Why: two concurrent accepts of one candidate would both pass the state check and make two Works.
  private readonly busyCandidates = new Set<string>()

  constructor(private readonly deps: IntakeCandidateActionDeps) {}

  accept(request: IntakeAcceptRequest): Promise<IntakeAcceptResult> {
    return this.change(request.candidateId, () => acceptIntakeCandidate(this.deps, request))
  }

  /** Dismissed evidence is not judged again (22 §4-5 layer 4). */
  dismiss(candidateId: string): IntakeCandidate {
    this.assertIdle(candidateId)
    const candidate = findIntakeCandidate(this.deps.store, candidateId)
    if (!DISMISSABLE_STATES.has(candidate.state)) {
      throw new Error(`intake_candidate_not_dismissable: ${candidate.id} is ${candidate.state}`)
    }
    this.deps.store.addDismissedIntakeRefs(
      candidate.origin.refs.map((ref) => intakeRefKey(candidate.origin, ref))
    )
    const updated = this.deps.store.updateIntakeCandidate(candidate.id, { state: 'dismissed' })
    this.deps.onChanged()
    return updated ?? candidate
  }

  revert(request: { candidateId: string; force?: boolean }): Promise<IntakeRevertResult> {
    return this.change(request.candidateId, () => revertIntakeCandidate(this.deps, request))
  }

  /** [떼기]: only an original attached to a Work; anything else is a revert. */
  detach(candidateId: string): Promise<IntakeRevertResult> {
    const candidate = findIntakeCandidate(this.deps.store, candidateId)
    if (candidate.state !== 'attached') {
      throw new Error(`intake_candidate_not_attached: ${candidate.id} is ${candidate.state}`)
    }
    return this.revert({ candidateId })
  }

  async revertRound(roundId: string, force = false): Promise<IntakeRoundRevertResult> {
    const result: IntakeRoundRevertResult = { reverted: [], failed: [] }
    const targets = this.deps.store
      .getIntakeState()
      .candidates.filter(
        (candidate) =>
          candidate.roundId === roundId &&
          (candidate.state === 'registered' || candidate.state === 'attached')
      )
    for (const candidate of targets) {
      try {
        result.reverted.push(await this.revert({ candidateId: candidate.id, force }))
      } catch (error) {
        result.failed.push({
          candidateId: candidate.id,
          message: error instanceof Error ? error.message : String(error),
          ...(error instanceof IntakeRevertNeedsConfirmationError
            ? { needsConfirmation: error.reasons }
            : {})
        })
      }
    }
    return result
  }

  /** [일로 만들기] in the hub: the evidence comes only from the connector's last read of that room. */
  createFromConversation(
    read: IntakeReadView | undefined,
    request: { roomRef: string; refs: readonly string[] }
  ): IntakeConversationCandidateResult {
    if (!read) {
      throw new Error(`intake_read_required: read ${request.roomRef} before making a candidate`)
    }
    const built = buildConversationCandidate(read, request.refs, {
      connectorId: this.deps.store.getIntakeSettings().connectorId,
      now: this.deps.now()
    })
    this.assertIdle(built.id)
    const rows = this.deps.store.getIntakeState().candidates
    const existing = rows.find((row) => row.id === built.id)
    if (existing?.state === 'pending') {
      return { candidate: existing, created: false }
    }
    if (existing && !REPLACEABLE_STATES.has(existing.state)) {
      throw new Error(`intake_candidate_exists: ${existing.id} is ${existing.state}`)
    }
    const duplicateOf = findEvidenceDuplicate(
      built,
      rows.filter((row) => row.id !== built.id),
      {
        works: this.deps.ops.getProjectGroups().filter(isWorkGroup),
        scheduleItems: this.deps.ops.getScheduleItems()
      }
    )
    const candidate: IntakeCandidate = duplicateOf
      ? { ...built, duplicateOf, reviewReasons: ['duplicate'] }
      : built
    if (existing) {
      this.deps.store.removeIntakeCandidates([existing.id])
    }
    this.deps.store.addIntakeCandidates([candidate])
    this.deps.onChanged()
    return { candidate, created: true }
  }

  previewFolder(request: { candidateId: string; title?: string }): IntakeFolderPreview {
    const candidate = findIntakeCandidate(this.deps.store, request.candidateId)
    const title = request.title?.trim() || candidate.title
    return previewIntakeWorkFolder(
      planIntakeWorkFolder(
        this.deps.store.getIntakeSettings().folderRule,
        { ...candidate, title },
        this.deps.today()
      )
    )
  }

  private assertIdle(candidateId: string): void {
    if (this.busyCandidates.has(candidateId)) {
      throw new Error(`intake_candidate_busy: ${candidateId} is being changed; try again`)
    }
  }

  private async change<T>(candidateId: string, change: () => Promise<T>): Promise<T> {
    this.assertIdle(candidateId)
    this.busyCandidates.add(candidateId)
    try {
      return await change()
    } finally {
      this.busyCandidates.delete(candidateId)
      this.deps.onChanged()
    }
  }
}
