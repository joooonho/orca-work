import { randomUUID } from 'node:crypto'
import { INTAKE_ROUND_CONNECTOR_WAIT_MS } from '../../shared/intake-timeouts'
import type { ProjectGroup } from '../../shared/types'
import { WORK_LINKED_SOURCES_MAX, type WorkLinkedSource } from '../../shared/work-linked-sources'
import {
  WORK_GROUP_ROOM_WARNING,
  findLinkedRoom,
  isLinkedSourcesFull,
  linkRoom,
  type LinkableRoom
} from '../../shared/work-room-links'
import { WORK_ROOM_CATCH_UP_DAYS } from '../../shared/work-room-timeouts'
import type {
  WorkRoomFailure,
  WorkRoomGroupSummary,
  WorkRoomLinkFailure,
  WorkRoomLinkJob,
  WorkRoomLinkView,
  WorkRoomResult,
  WorkRoomUnlinkView
} from '../../shared/work-room-types'
import { getWorkStatus } from '../../shared/work-status'
import { resolveConnectorExecutable } from '../intake/connector-commands'
import type { IntakeService } from '../intake/intake-service'
import type { IntakeCandidateStore, IntakeWorkspaceOps } from '../intake/intake-workspace-ops'
import { findReleasedWorkRooms } from './work-room-cache-release'
import type { WorkRoomConfigView } from '../../shared/work-room-config'
import { setWorkRoomConfig, type WorkRoomConfigRequest } from './work-room-config'
import { WorkRoomLinkJobs, linkRefused, type WorkRoomLinkOutcome } from './work-room-link-jobs'
import { allRoomsFailure, pickLinkTarget, roomListFailure } from './work-room-link-target'
import { findWork, toWorkRoomFailure, workRoomFailure, workRoomIdentity } from './work-room-scope'
import type { WorkRoomGrantService } from './work-room-grant-service'
import type { WorkRoomService } from './work-room-service'

export type WorkRoomLinkerDeps = {
  store: Pick<IntakeCandidateStore, 'getIntakeSettings' | 'getProjectGroups'>
  /** Must write the Store before its promise settles, as `projectGroup.update` does. */
  ops: Pick<IntakeWorkspaceOps, 'setWorkLinkedSources'>
  /** The Work screen picker's `sources`, then `allSources` only for a room that list lacks; both through the hub's lane. */
  intake: Pick<IntakeService, 'sources' | 'allSources'>
  rooms: Pick<WorkRoomService, 'load'>
  /** Absent in tests that do not care who hears about a link. */
  grants?: Pick<WorkRoomGrantService, 'grantFromLink'>
  now?: () => number
  createJobId?: () => string
}

/** `callerPaneKey`: the linking agent's `ORCA_PANE_KEY`; the screen never sends one, so its links grant nobody. */
export type WorkRoomLinkRequest = {
  groupId: string
  room?: string
  query?: string
  callerPaneKey?: string
}
export type WorkRoomUnlinkRequest = { groupId: string; room: string }

type LinkTarget = WorkRoomLinkJob['target']

function summaryOf(group: ProjectGroup): WorkRoomGroupSummary {
  return { id: group.id, name: group.name, status: getWorkStatus(group) }
}

function limitFailure(group: ProjectGroup): WorkRoomFailure {
  return workRoomFailure(
    'limit-reached',
    'linked-rooms-full',
    `Work "${group.name}" already links ${WORK_LINKED_SOURCES_MAX} rooms, the most a Work can link; nothing was linked. Ask the user which room to unlink first.`
  )
}

function alreadyLinkedView(group: ProjectGroup, room: WorkLinkedSource): WorkRoomLinkView {
  return {
    group: summaryOf(group),
    room: workRoomIdentity(room),
    alreadyLinked: true,
    linkedCount: group.linkedSources?.length ?? 0,
    load: null,
    warnings: []
  }
}

/**
 * Links and unlinks a Work's messenger rooms for `orca work room-link` and
 * `room-unlink`. Each change re-reads the Work and adds or removes one room,
 * never writing back a list read earlier, so a link made on the screen meanwhile survives.
 */
export class WorkRoomLinker {
  private readonly now: () => number
  private readonly jobs: WorkRoomLinkJobs

  constructor(private readonly deps: WorkRoomLinkerDeps) {
    this.now = deps.now ?? Date.now
    this.jobs = new WorkRoomLinkJobs({
      now: this.now,
      createJobId: deps.createJobId ?? (() => randomUUID())
    })
  }

  /** Returns at once; a link that needs the connector's room list finishes in the job. */
  link(request: WorkRoomLinkRequest): WorkRoomResult<{ job: WorkRoomLinkJob }> {
    const work = findWork(this.deps.store.getProjectGroups(), request.groupId)
    if ('ok' in work) {
      return work
    }
    const settings = this.deps.store.getIntakeSettings()
    const target: LinkTarget =
      request.room !== undefined ? { room: request.room } : { query: request.query ?? '' }
    const linked = work.linkedSources ?? []
    const existing =
      'room' in target
        ? linked.find(
            (source) => source.connectorId === settings.connectorId && source.ref === target.room
          )
        : undefined
    if (existing) {
      // Why (36 decision 5): linking an already-linked room again is how an agent starts hearing about it.
      const view = {
        ...alreadyLinkedView(work, existing),
        grant: this.grantLinker(work.id, existing, request.callerPaneKey)
      }
      return { ok: true, job: this.jobs.record({ groupId: work.id, target }, { ok: true, view }) }
    }
    if (isLinkedSourcesFull(linked)) {
      return limitFailure(work)
    }
    const executable = resolveConnectorExecutable(settings)
    if (!executable.ok) {
      return toWorkRoomFailure(executable)
    }
    const job = this.jobs.start({ groupId: work.id, target }, () =>
      this.listAndLink(work.id, target, request.callerPaneKey)
    )
    return { ok: true, job }
  }

  linkStatus(jobId: string): WorkRoomResult<{ job: WorkRoomLinkJob }> {
    const job = this.jobs.get(jobId)
    return job
      ? { ok: true, job }
      : workRoomFailure('not-found', 'job-not-found', `No room-link job ${jobId}`)
  }

  private grantLinker(
    groupId: string,
    room: Pick<WorkLinkedSource, 'connectorId' | 'ref'>,
    callerPaneKey: string | undefined
  ): WorkRoomLinkView['grant'] {
    if (!this.deps.grants) {
      return null
    }
    try {
      return this.deps.grants.grantFromLink({
        groupId,
        room: room.ref,
        connectorId: room.connectorId,
        callerPaneKey
      })
    } catch (error) {
      // Why: the link is saved either way; a failed grant only means nobody hears about the room yet.
      console.warn('[work-rooms] link grant failed:', error)
      return null
    }
  }

  private async listAndLink(
    groupId: string,
    target: LinkTarget,
    callerPaneKey?: string
  ): Promise<WorkRoomLinkOutcome> {
    const listed = await this.deps.intake.sources({ waitMs: INTAKE_ROUND_CONNECTOR_WAIT_MS })
    if (!listed.ok) {
      return linkRefused(roomListFailure(listed))
    }
    const work = findWork(this.deps.store.getProjectGroups(), groupId)
    if ('ok' in work) {
      return linkRefused(work)
    }
    const { connectorId } = this.deps.store.getIntakeSettings()
    const picked = pickLinkTarget(listed.sources, target, work.linkedSources ?? [], connectorId)
    if (picked.ok) {
      return this.commit(work, picked.room, connectorId, callerPaneKey)
    }
    // Why (43): only a room missing from the recent list is worth every room; several matches stay a question.
    return picked.failure.errorKind === 'room-not-found'
      ? this.linkFromAllRooms(groupId, target, picked.failure, callerPaneKey)
      : picked
  }

  private async linkFromAllRooms(
    groupId: string,
    target: LinkTarget,
    recentMiss: WorkRoomLinkFailure,
    callerPaneKey?: string
  ): Promise<WorkRoomLinkOutcome> {
    const all = await this.deps.intake.allSources({ waitMs: INTAKE_ROUND_CONNECTOR_WAIT_MS })
    if (!all.ok) {
      return linkRefused(allRoomsFailure(all, recentMiss))
    }
    const work = findWork(this.deps.store.getProjectGroups(), groupId)
    if ('ok' in work) {
      return linkRefused(work)
    }
    const { connectorId } = this.deps.store.getIntakeSettings()
    const picked = pickLinkTarget(all.sources, target, work.linkedSources ?? [], connectorId, {
      scope: 'all',
      complete: all.complete ?? true
    })
    return picked.ok ? this.commit(work, picked.room, connectorId, callerPaneKey) : picked
  }

  private async commit(
    work: ProjectGroup,
    room: LinkableRoom,
    connectorId: string,
    callerPaneKey: string | undefined
  ): Promise<WorkRoomLinkOutcome> {
    const current = work.linkedSources ?? []
    const existing = findLinkedRoom(current, room, connectorId)
    if (existing) {
      return {
        ok: true,
        view: {
          ...alreadyLinkedView(work, existing),
          grant: this.grantLinker(work.id, existing, callerPaneKey)
        }
      }
    }
    if (isLinkedSourcesFull(current)) {
      return linkRefused(limitFailure(work))
    }
    // Why: `work` was read in this same tick, so no other Work update lands between that read and this write.
    const saved = await this.deps.ops.setWorkLinkedSources(
      work.id,
      linkRoom(current, room, connectorId, this.now())
    )
    const source = saved ? findLinkedRoom(saved.linkedSources ?? [], room, connectorId) : undefined
    if (!saved || !source) {
      return linkRefused({
        reason: 'failed',
        errorKind: 'link-not-saved',
        message: `The Work update did not keep room ${room.ref}.`
      })
    }
    return {
      ok: true,
      view: {
        group: summaryOf(saved),
        room: workRoomIdentity(source),
        alreadyLinked: false,
        linkedCount: saved.linkedSources?.length ?? 0,
        ...this.startLoad(saved.id, source),
        warnings:
          source.kind === 'group'
            ? [{ kind: 'group-room', room: source.ref, message: WORK_GROUP_ROOM_WARNING }]
            : [],
        grant: this.grantLinker(saved.id, source, callerPaneKey)
      }
    }
  }

  /** The screen's prefetch: a failed start leaves the link saved, and the first search catches the room up. */
  private startLoad(
    groupId: string,
    room: WorkLinkedSource
  ): Pick<WorkRoomLinkView, 'load' | 'loadFailure'> {
    try {
      const started = this.deps.rooms.load({
        groupId,
        room: room.ref,
        days: WORK_ROOM_CATCH_UP_DAYS
      })
      if (started.ok) {
        const { job, alreadyRunning } = started
        return { load: { jobId: job.id, days: job.days, alreadyRunning } }
      }
      const { reason, errorKind, message } = started
      return { load: null, loadFailure: { reason, errorKind, message } }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { load: null, loadFailure: { reason: 'failed', errorKind: 'internal', message } }
    }
  }

  /** One linked room's direct sending and notices, written through the same Work update as a link. */
  configure(request: WorkRoomConfigRequest): Promise<WorkRoomResult<WorkRoomConfigView>> {
    return setWorkRoomConfig(this.deps, request)
  }

  /** E2 runs in the Store's update hook, so unlinking here clears the cache like unlinking on the screen. */
  async unlink(request: WorkRoomUnlinkRequest): Promise<WorkRoomResult<WorkRoomUnlinkView>> {
    const work = findWork(this.deps.store.getProjectGroups(), request.groupId)
    if ('ok' in work) {
      return work
    }
    const current = work.linkedSources ?? []
    const removed = current.filter((source) => source.ref === request.room)
    if (removed.length === 0) {
      return {
        ok: true,
        group: summaryOf(work),
        room: { ref: request.room },
        alreadyUnlinked: true,
        linkedCount: current.length,
        cacheReleased: false
      }
    }
    const saved = await this.deps.ops.setWorkLinkedSources(
      work.id,
      current.filter((source) => source.ref !== request.room)
    )
    if (!saved) {
      return workRoomFailure('not-found', 'work-not-found', `No Work with id ${request.groupId}`)
    }
    return {
      ok: true,
      group: summaryOf(saved),
      room: workRoomIdentity(removed[0]),
      alreadyUnlinked: false,
      linkedCount: saved.linkedSources?.length ?? 0,
      cacheReleased: findReleasedWorkRooms(removed, this.deps.store.getProjectGroups()).length > 0
    }
  }
}
