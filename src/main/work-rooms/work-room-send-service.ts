import { randomUUID } from 'node:crypto'
import {
  WORK_ROOM_SEND_TEXT_MAX_CHARS,
  countWorkRoomSendChars,
  type WorkRoomSendApproveRequest,
  type WorkRoomSendChangedEvent,
  type WorkRoomSendChanges,
  type WorkRoomSendRecord,
  type WorkRoomPendingDraftsView,
  type WorkRoomSendStart,
  type WorkRoomSendState,
  type WorkRoomSendsView
} from '../../shared/work-room-send-types'
import type { WorkRoomFailure, WorkRoomResult } from '../../shared/work-room-types'
import type { ConnectorRunner } from '../intake/connector-process'
import type { ConnectorSendOutcome } from '../intake/connector-send-output'
import type { IntakeCandidateStore } from '../intake/intake-workspace-ops'
import {
  sendAuthority,
  type SendGrants,
  type WorkRoomSendRequest
} from './work-room-send-authority'
import { findWork, workRoomIdentity } from './work-room-scope'
import {
  listPendingWorkRoomDrafts,
  listWorkRoomSends,
  pendingDraftLimitFailure,
  type WorkRoomSendsRequest
} from './work-room-send-listing'
import {
  WorkRoomSendLanes,
  alreadyDecided,
  editTooLongFailure,
  notFound,
  resolveWorkRoomSendTarget,
  sendCheckFailure,
  type WorkRoomSendTarget
} from './work-room-send-target'

export type WorkRoomSendServiceDeps = {
  store: Pick<
    IntakeCandidateStore,
    | 'getIntakeSettings'
    | 'getProjectGroups'
    | 'getWorkRoomSends'
    | 'addWorkRoomSend'
    | 'updateWorkRoomSend'
  >
  runConnector: ConnectorRunner
  /** Who may send without review besides the room's own setting (36); absent in tests that do not care. */
  grants?: SendGrants
  now?: () => number
  createId?: () => string
  /** A throwing listener never breaks a send. */
  onChanged?: (event: WorkRoomSendChangedEvent) => void
}

export type { WorkRoomSendRequest } from './work-room-send-authority'

/**
 * Sends a Work's messages to the rooms it links (23 S2). The PM asks through
 * the runtime RPC; only the user's screen may send or discard a review draft,
 * so those two never get an RPC.
 */
export class WorkRoomSendService {
  private readonly now: () => number
  private readonly createId: () => string
  private readonly lanes = new WorkRoomSendLanes()
  private lastCmid = 0

  constructor(private readonly deps: WorkRoomSendServiceDeps) {
    this.now = deps.now ?? Date.now
    this.createId = deps.createId ?? (() => randomUUID())
  }

  private target(groupId: string, room: string): WorkRoomSendTarget | WorkRoomFailure {
    return resolveWorkRoomSendTarget(
      this.deps.store.getProjectGroups(),
      this.deps.store.getIntakeSettings(),
      { groupId, room },
      this.deps.runConnector
    )
  }

  private find(sendId: string): WorkRoomSendRecord | undefined {
    return this.deps.store.getWorkRoomSends().find((record) => record.id === sendId)
  }

  // Why: the portal takes cmid as the message's client id, so two records must never share one.
  private nextCmid(): number {
    const used = this.deps.store
      .getWorkRoomSends()
      .reduce((max, record) => Math.max(max, record.cmid), this.lastCmid)
    this.lastCmid = Math.max(this.now(), used + 1)
    return this.lastCmid
  }

  private emit(record: WorkRoomSendRecord, previousState: WorkRoomSendState | null): void {
    if (!this.deps.onChanged) {
      return
    }
    try {
      const pendingCount = this.deps.store
        .getWorkRoomSends()
        .filter(
          (entry) => entry.workId === record.workId && entry.state === 'pending-review'
        ).length
      this.deps.onChanged({ groupId: record.workId, send: record, previousState, pendingCount })
    } catch (error) {
      console.warn('[work-rooms] send change listener failed:', error)
    }
  }

  private add(record: WorkRoomSendRecord): void {
    this.deps.store.addWorkRoomSend(record)
    this.emit(record, null)
  }

  private update(
    sendId: string,
    expected: WorkRoomSendState,
    changes: WorkRoomSendChanges
  ): WorkRoomSendRecord | null {
    const updated = this.deps.store.updateWorkRoomSend(sendId, expected, changes)
    if (updated && updated.previousState !== updated.record.state) {
      this.emit(updated.record, updated.previousState)
    }
    return updated?.record ?? null
  }

  /** Returns at once for a direct send, which finishes in the background; a draft is checked first. */
  async send(request: WorkRoomSendRequest): Promise<WorkRoomResult<WorkRoomSendStart>> {
    const target = this.target(request.groupId, request.room)
    if ('ok' in target) {
      return target
    }
    const now = this.now()
    const authority = sendAuthority(this.deps.grants, target, request)
    const base = {
      id: this.createId(),
      workId: target.group.id,
      room: workRoomIdentity(target.room),
      text: request.text,
      editedText: null,
      cmid: this.nextCmid(),
      createdAt: now,
      attemptedAt: null,
      sentAt: null,
      portal: null,
      error: null
    }
    if (!request.review && authority.direct) {
      const record: WorkRoomSendRecord = {
        ...base,
        ...authority.sentBy('direct'),
        mode: 'direct',
        reviewReason: null,
        state: 'sending',
        sentText: null,
        decidedAt: now
      }
      this.add(record)
      this.schedule(record)
      return { ok: true, send: record }
    }
    const full = pendingDraftLimitFailure(this.deps.store.getWorkRoomSends(), target.group)
    if (full) {
      return full
    }
    const checked = await target.send({
      fetchKey: target.room.fetchKey,
      text: request.text,
      cmid: base.cmid,
      dryRun: true
    })
    if (!checked.ok) {
      return sendCheckFailure(checked.error)
    }
    const work = findWork(this.deps.store.getProjectGroups(), target.group.id)
    if ('ok' in work) {
      return work
    }
    // Why: checked again after the dry-run's await, so drafts racing in meanwhile still stop at the limit.
    const fullNow = pendingDraftLimitFailure(this.deps.store.getWorkRoomSends(), work)
    if (fullNow) {
      return fullNow
    }
    const record: WorkRoomSendRecord = {
      ...base,
      ...authority.sentBy('review'),
      mode: 'review',
      reviewReason: request.review ? 'requested' : 'direct-send-off',
      state: 'pending-review',
      sentText: checked.report.sentText,
      decidedAt: null
    }
    this.add(record)
    return { ok: true, send: record }
  }

  status(sendId: string): WorkRoomResult<WorkRoomSendStart> {
    const record = this.find(sendId)
    return record ? { ok: true, send: record } : notFound(sendId)
  }

  list(request: WorkRoomSendsRequest): WorkRoomResult<WorkRoomSendsView> {
    return listWorkRoomSends(
      this.deps.store.getProjectGroups(),
      this.deps.store.getWorkRoomSends(),
      request
    )
  }

  /** Every Work's drafts at once; screen only. */
  listPending(): WorkRoomResult<WorkRoomPendingDraftsView> {
    return listPendingWorkRoomDrafts(
      this.deps.store.getProjectGroups(),
      this.deps.store.getWorkRoomSends()
    )
  }

  /** The user sends a draft, edited or not; screen only. */
  async approve(request: WorkRoomSendApproveRequest): Promise<WorkRoomResult<WorkRoomSendStart>> {
    const draft = this.find(request.sendId)
    if (!draft) {
      return notFound(request.sendId)
    }
    if (draft.state !== 'pending-review') {
      return alreadyDecided(draft)
    }
    const target = this.target(draft.workId, draft.room.ref)
    if ('ok' in target) {
      return target
    }
    const edited = request.text !== undefined && request.text !== draft.text ? request.text : null
    if (edited !== null && countWorkRoomSendChars(edited) > WORK_ROOM_SEND_TEXT_MAX_CHARS) {
      return editTooLongFailure()
    }
    let sentText = draft.sentText
    if (edited !== null) {
      // Why: an edit over the limit must leave the draft waiting, not fail it for good.
      const checked = await target.send({
        fetchKey: target.room.fetchKey,
        text: edited,
        cmid: draft.cmid,
        dryRun: true
      })
      if (!checked.ok) {
        return sendCheckFailure(checked.error)
      }
      sentText = checked.report.sentText
    }
    const claimed = this.update(draft.id, 'pending-review', {
      state: 'sending',
      decidedAt: this.now(),
      editedText: edited,
      sentText
    })
    if (!claimed) {
      const current = this.find(draft.id)
      return current ? alreadyDecided(current) : notFound(draft.id)
    }
    this.schedule(claimed)
    return { ok: true, send: claimed }
  }

  /** Screen only. */
  discard(sendId: string): WorkRoomResult<WorkRoomSendStart> {
    const discarded = this.update(sendId, 'pending-review', {
      state: 'discarded',
      decidedAt: this.now()
    })
    if (discarded) {
      return { ok: true, send: discarded }
    }
    const current = this.find(sendId)
    return current ? alreadyDecided(current) : notFound(sendId)
  }

  private schedule(record: WorkRoomSendRecord): void {
    void this.lanes.run(record.room.ref, () => this.deliver(record.id))
  }

  /** The one real send of a record; never retried, whatever it answers (contract §6). */
  private async deliver(sendId: string): Promise<void> {
    const record = this.find(sendId)
    if (!record || record.state !== 'sending') {
      return
    }
    const target = this.target(record.workId, record.room.ref)
    if ('ok' in target) {
      this.update(sendId, 'sending', {
        state: 'failed',
        error: { kind: target.errorKind, message: target.message, delivered: 'no' }
      })
      return
    }
    if (!this.update(sendId, 'sending', { attemptedAt: this.now() })) {
      return
    }
    let outcome: ConnectorSendOutcome
    try {
      outcome = await target.send({
        fetchKey: target.room.fetchKey,
        text: record.editedText ?? record.text,
        cmid: record.cmid,
        dryRun: false
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      outcome = {
        ok: false,
        error: { kind: 'internal', message, delivered: 'unknown' },
        portal: null
      }
    }
    if (outcome.ok) {
      const { sentText, portal } = outcome.report
      this.update(sendId, 'sending', { state: 'sent', sentText, portal, sentAt: this.now() })
      return
    }
    this.update(sendId, 'sending', {
      state: outcome.error.delivered === 'unknown' ? 'unknown' : 'failed',
      error: outcome.error,
      portal: outcome.portal
    })
  }
}
