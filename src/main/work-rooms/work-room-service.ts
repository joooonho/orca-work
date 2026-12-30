import { randomUUID } from 'node:crypto'
import { workRoomSettings } from '../../shared/work-room-config'
import type { WorkLinkedSource } from '../../shared/work-linked-sources'
import { getWorkStatus } from '../../shared/work-status'
import type {
  WorkRoomAttachView,
  WorkRoomFailure,
  WorkRoomLoadJob,
  WorkRoomLoadStart,
  WorkRoomReadView,
  WorkRoomResult,
  WorkRoomSearchView,
  WorkRoomsView,
  WorkRoomSyncReport
} from '../../shared/work-room-types'
import {
  WORK_ROOM_CATCH_UP_BUDGET_MS,
  WORK_ROOM_CATCH_UP_TIMEOUT_MS,
  WORK_ROOM_QUERY_TIMEOUT_MS
} from '../../shared/work-room-timeouts'
import type { WorkRoomMessage } from '../../shared/work-room-types'
import { resolveConnectorExecutable } from '../intake/connector-commands'
import type { ConnectorRunner } from '../intake/connector-process'
import {
  createConnectorRoomCommands,
  type ConnectorRoomReadMode,
  type ConnectorRoomSearchQuery
} from '../intake/connector-room-commands'
import type { IntakeCandidateStore } from '../intake/intake-workspace-ops'
import { attachWorkRoomFile, type WorkRoomAttachRequest } from './work-room-attach'
import { WorkRoomAttachmentFolders } from './work-room-attachments'
import type { WorkRoomCacheKey } from './work-room-cache-release'
import { WorkRoomLoadJobs } from './work-room-load-jobs'
import {
  connectorMismatchFailure,
  findWork,
  resolveWorkRoomScope,
  toWorkRoomFailure,
  workRoomFailure,
  workRoomIdentity,
  type WorkRoomScope
} from './work-room-scope'
import { WorkRoomSyncer } from './work-room-sync'

export type WorkRoomServiceDeps = {
  store: Pick<IntakeCandidateStore, 'getIntakeSettings' | 'getProjectGroups'>
  runConnector: ConnectorRunner
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  catchUpBudgetMs?: number
  createJobId?: () => string
  log?: (message: string) => void
  /** `<userData>/work-room-attachments`; without it room-attach answers not-available. */
  attachmentsRoot?: string
}

export type WorkRoomSearchRequest = { groupId: string; room?: string } & Omit<
  ConnectorRoomSearchQuery,
  'keys'
>
export type WorkRoomReadRequest = { groupId: string; room: string; mode: ConnectorRoomReadMode }
export type WorkRoomLoadRequest = { groupId: string; room: string; days: number }

export type WorkRoomRecent =
  | { ok: true; messages: WorkRoomMessage[] }
  | {
      ok: false
      /** `busy`: another sync or a load holds the room; not an error, just try later. */
      reason: 'not-configured' | 'auth-required' | 'busy' | 'failed'
      message: string
    }

type Ready = { scope: WorkRoomScope; usable: WorkLinkedSource[] }

/**
 * What a Work's agents may do with the messenger rooms the user linked to it
 * (23 R3). Every call is scoped to one Work: the connector only ever receives
 * the fetchKey of a room that Work links.
 */
export class WorkRoomService {
  private readonly now: () => number
  private readonly syncer: WorkRoomSyncer
  private readonly jobs: WorkRoomLoadJobs
  private readonly log: (message: string) => void
  readonly attachments: WorkRoomAttachmentFolders

  constructor(private readonly deps: WorkRoomServiceDeps) {
    this.now = deps.now ?? Date.now
    this.log = deps.log ?? ((message) => console.warn(`[work-rooms] ${message}`))
    this.attachments = new WorkRoomAttachmentFolders(deps.attachmentsRoot ?? null, this.log)
    this.syncer = new WorkRoomSyncer({
      commands: () => this.commands(),
      now: this.now,
      sleep: deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
    })
    this.jobs = new WorkRoomLoadJobs({
      now: this.now,
      createJobId: deps.createJobId ?? (() => randomUUID())
    })
  }

  private commands() {
    return createConnectorRoomCommands(this.deps.store.getIntakeSettings(), this.deps.runConnector)
  }

  /** Scope first, so an unlinked room is refused even when the connector is missing. */
  private prepare(request: { groupId: string; room?: string }): Ready | WorkRoomFailure {
    const scope = resolveWorkRoomScope(this.deps.store.getProjectGroups(), request)
    if ('ok' in scope) {
      return scope
    }
    const settings = this.deps.store.getIntakeSettings()
    const executable = resolveConnectorExecutable(settings)
    if (!executable.ok) {
      return toWorkRoomFailure(executable)
    }
    const usable = scope.rooms.filter((room) => room.connectorId === settings.connectorId)
    return { scope, usable }
  }

  /** Asks nothing of the connector; coverage is what this app last saw. */
  rooms(groupId: string): WorkRoomResult<WorkRoomsView> {
    const group = findWork(this.deps.store.getProjectGroups(), groupId)
    if ('ok' in group) {
      return group
    }
    return {
      ok: true,
      group: { id: group.id, name: group.name, status: getWorkStatus(group) },
      rooms: (group.linkedSources ?? []).map((source) => {
        const seen = this.syncer.coverageOf(source.fetchKey)
        return {
          ...workRoomIdentity(source),
          linkedAt: source.linkedAt,
          ...workRoomSettings(source),
          coverage: seen?.coverage ?? null,
          coverageSeenAt: seen?.at ?? null
        }
      })
    }
  }

  private catchUp(rooms: readonly WorkLinkedSource[]): Promise<Map<string, WorkRoomSyncReport>> {
    return this.syncer.catchUpWithin(
      rooms.map((room) => room.fetchKey),
      this.deps.catchUpBudgetMs ?? WORK_ROOM_CATCH_UP_BUDGET_MS
    )
  }

  /** Catches the rooms up within the budget, then searches the local cache. */
  async search(request: WorkRoomSearchRequest): Promise<WorkRoomResult<WorkRoomSearchView>> {
    const ready = this.prepare({ groupId: request.groupId, room: request.room })
    if ('ok' in ready) {
      return ready
    }
    const syncs = await this.catchUp(ready.usable)
    const keys = [...new Set(ready.usable.map((room) => room.fetchKey))]
    const { query, since, until, context, limit } = request
    const outcome =
      keys.length > 0
        ? await this.commands().roomSearch(
            { keys, query, since, until, context, limit },
            WORK_ROOM_QUERY_TIMEOUT_MS
          )
        : null
    if (outcome && !outcome.ok) {
      return toWorkRoomFailure(outcome)
    }
    const report = outcome?.value
    const refByKey = new Map(ready.usable.toReversed().map((room) => [room.fetchKey, room.ref]))
    return {
      ok: true,
      query: report?.query ?? request.query.trim(),
      rooms: ready.scope.rooms.map((room) => {
        const usable = ready.usable.includes(room)
        const coverage = usable ? (report?.coverage[room.fetchKey] ?? null) : null
        this.syncer.noteCoverage(room.fetchKey, coverage)
        return {
          ...workRoomIdentity(room),
          coverage,
          sync: (usable && syncs.get(room.fetchKey)) || mismatchReport(room)
        }
      }),
      hits: (report?.hits ?? []).map(({ key, ...hit }) => ({
        room: refByKey.get(key) ?? key,
        ...hit
      })),
      matched: report?.matched ?? 0,
      truncated: report?.truncated ?? false
    }
  }

  async read(request: WorkRoomReadRequest): Promise<WorkRoomResult<WorkRoomReadView>> {
    const ready = this.prepare({ groupId: request.groupId, room: request.room })
    if ('ok' in ready) {
      return ready
    }
    const room = ready.scope.rooms[0]
    if (ready.usable.length === 0) {
      return connectorMismatchFailure(room)
    }
    const sync = (await this.catchUp([room])).get(room.fetchKey)!
    const outcome = await this.commands().roomRead(
      room.fetchKey,
      request.mode,
      WORK_ROOM_QUERY_TIMEOUT_MS
    )
    if (!outcome.ok) {
      return toWorkRoomFailure(outcome)
    }
    const { coverage, messages, truncated, nextBefore } = outcome.value
    this.syncer.noteCoverage(room.fetchKey, coverage)
    return {
      ok: true,
      room: { ...workRoomIdentity(room), coverage, sync },
      messages,
      truncated,
      nextBefore
    }
  }

  /** No catch-up: the id came from a read or search, so the message is cached already. */
  async attach(request: WorkRoomAttachRequest): Promise<WorkRoomResult<WorkRoomAttachView>> {
    const ready = this.prepare({ groupId: request.groupId, room: request.room })
    if ('ok' in ready) {
      return ready
    }
    const room = ready.scope.rooms[0]
    if (ready.usable.length === 0) {
      return connectorMismatchFailure(room)
    }
    return attachWorkRoomFile({
      commands: this.commands(),
      folders: this.attachments,
      groupId: request.groupId,
      room,
      id: request.id
    })
  }

  /**
   * Room watcher: catches the room up through the same per-room queue the CLI
   * uses (so it never overlaps another sync of that room), then reads the
   * newest `limit` messages since the KST day `since`.
   */
  async recent(fetchKey: string, since: string, limit: number): Promise<WorkRoomRecent> {
    const executable = resolveConnectorExecutable(this.deps.store.getIntakeSettings())
    if (!executable.ok) {
      return { ok: false, reason: 'not-configured', message: executable.message }
    }
    const sync = (await this.syncer.catchUpWithin([fetchKey], WORK_ROOM_CATCH_UP_TIMEOUT_MS)).get(
      fetchKey
    )
    if (sync?.status === 'skipped' && sync.reason !== 'budget') {
      return { ok: false, reason: sync.reason, message: sync.message }
    }
    const outcome = await this.commands().roomRead(
      fetchKey,
      { since, limit },
      WORK_ROOM_QUERY_TIMEOUT_MS
    )
    if (!outcome.ok) {
      const reason = outcome.exitClass === 'auth-required' ? 'auth-required' : 'failed'
      return { ok: false, reason, message: outcome.message }
    }
    this.syncer.noteCoverage(fetchKey, outcome.value.coverage)
    return { ok: true, messages: outcome.value.messages }
  }

  /** Returns at once with a job; `loadStatus` reports how it ended. */
  load(request: WorkRoomLoadRequest): WorkRoomResult<WorkRoomLoadStart> {
    const ready = this.prepare({ groupId: request.groupId, room: request.room })
    if ('ok' in ready) {
      return ready
    }
    const room = ready.scope.rooms[0]
    if (ready.usable.length === 0) {
      return connectorMismatchFailure(room)
    }
    const started = this.jobs.start(
      {
        groupId: request.groupId,
        room: workRoomIdentity(room),
        key: room.fetchKey,
        days: request.days
      },
      () => this.syncer.load(room.fetchKey, request.days)
    )
    return { ok: true, ...started }
  }

  loadStatus(jobId: string): WorkRoomResult<{ job: WorkRoomLoadJob }> {
    const job = this.jobs.get(jobId)
    return job
      ? { ok: true, job }
      : workRoomFailure('not-found', 'job-not-found', `No room-load job ${jobId}`)
  }

  /** E2; never rejects, since a failed cleanup must not undo the Work update that released the rooms. */
  async forget(rooms: readonly WorkRoomCacheKey[]): Promise<void> {
    const settings = this.deps.store.getIntakeSettings()
    const executable = resolveConnectorExecutable(settings)
    if (!executable.ok) {
      this.log(`left ${rooms.length} room cache(s) in place: ${executable.message}`)
      return
    }
    await Promise.all(
      rooms.map(async ({ connectorId, fetchKey }) => {
        if (connectorId !== settings.connectorId) {
          this.log(`left the ${connectorId} cache of ${fetchKey}: not the configured connector`)
          return
        }
        const outcome = await this.syncer.forget(fetchKey)
        if (!outcome.ok) {
          this.log(`room-forget ${fetchKey} failed (${outcome.errorKind}): ${outcome.message}`)
        }
      })
    )
  }
}

function mismatchReport(room: WorkLinkedSource): WorkRoomSyncReport {
  const { errorKind, message } = connectorMismatchFailure(room)
  return { status: 'skipped', reason: 'failed', errorKind, message }
}
