import { randomUUID } from 'node:crypto'
import type { IntakeSettings } from '../../shared/intake-types'
import type { ProjectGroup } from '../../shared/types'
import {
  activeGrantsForRoom,
  grantAllowsSend,
  upsertWorkRoomGrant,
  type WorkRoomGrant,
  type WorkRoomGrantLevel,
  type WorkRoomGrantReceiver
} from '../../shared/work-room-grants'
import type {
  WorkRoomGrantChange,
  WorkRoomGrantView,
  WorkRoomGrantsView,
  WorkRoomRevokeView
} from '../../shared/work-room-grant-views'
import type { WorkRoomFailure, WorkRoomResult } from '../../shared/work-room-types'
import {
  agentSessionIdForPane,
  resolveGrantReceiver,
  type GrantReceiverProbe,
  type ResolvedGrantReceiver
} from './work-room-grant-receivers'
import { sweepWorkRoomGrants } from './work-room-grant-sweep'
import { resolveWorkRoomScope, workRoomFailure } from './work-room-scope'

export type WorkRoomGrantStore = {
  getProjectGroups: () => ProjectGroup[]
  getIntakeSettings: () => Pick<IntakeSettings, 'connectorId'>
  getWorkRoomGrants: () => WorkRoomGrant[]
  setWorkRoomGrants: (grants: readonly WorkRoomGrant[]) => void
}

export type WorkRoomGrantServiceDeps = {
  store: WorkRoomGrantStore
  probe: GrantReceiverProbe
  now?: () => number
  createId?: () => string
  /** A closed pane is ended only after it has stayed closed this long, so a restart's gap ends nothing. */
  closedGraceMs?: number
}

/** Which terminal a grant command is about: `--terminal`, else the caller's own `ORCA_PANE_KEY`. */
export type WorkRoomGrantTarget = { terminal?: string; callerPaneKey?: string }

export type WorkRoomGrantRequest = WorkRoomGrantTarget & {
  groupId: string
  room: string
  level: WorkRoomGrantLevel
  /** Epoch ms of `--until`. */
  until?: number
  purpose?: string
}

export type WorkRoomRevokeRequest = WorkRoomGrantTarget & {
  groupId: string
  room: string
  /** The screen revokes by id; the CLI by terminal. */
  grantId?: string
}

export type WorkRoomGrantsRequest = { groupId: string; room?: string }

const DEFAULT_CLOSED_GRACE_MS = 2 * 60_000

function noTerminal(target: WorkRoomGrantTarget): WorkRoomFailure {
  return target.terminal
    ? workRoomFailure(
        'not-found',
        'terminal-not-found',
        `No running terminal ${target.terminal}; pass a live handle from \`orca terminal list\`.`
      )
    : workRoomFailure(
        'not-found',
        'no-caller-terminal',
        'This command was not run inside an Orca terminal (ORCA_PANE_KEY is unset or its terminal is not running); pass --terminal <handle>.'
      )
}

/**
 * Grants on a Work's linked rooms (36): who hears about each room, and who may
 * send to it without review. Every change re-reads the Store and writes in the same tick.
 */
export class WorkRoomGrantService {
  private readonly now: () => number
  private readonly createId: () => string
  private readonly closedSince = new Map<string, number>()

  constructor(private readonly deps: WorkRoomGrantServiceDeps) {
    this.now = deps.now ?? Date.now
    this.createId = deps.createId ?? (() => randomUUID())
  }

  private receiverOf(target: WorkRoomGrantTarget): WorkRoomGrantReceiver | null {
    const terminal = target.terminal
      ? this.deps.probe.liveTerminal({ handle: target.terminal })
      : target.callerPaneKey
        ? this.deps.probe.liveTerminal({ paneKey: target.callerPaneKey })
        : null
    if (!terminal) {
      return null
    }
    return {
      paneKey: terminal.paneKey,
      handle: terminal.handle,
      agentSessionId: agentSessionIdForPane(this.deps.probe, terminal.paneKey),
      worktreeId: terminal.worktreeId
    }
  }

  private view(grant: WorkRoomGrant): WorkRoomGrantView {
    const resolved = resolveGrantReceiver(this.deps.probe, grant.receiver)
    return {
      id: grant.id,
      room: grant.roomRef,
      level: grant.level,
      origin: grant.origin,
      purpose: grant.purpose,
      paneKey: grant.receiver.paneKey,
      handle: resolved.state === 'live' ? resolved.terminal.handle : null,
      state: resolved.state,
      createdAt: grant.createdAt,
      expiresAt: grant.expiresAt
    }
  }

  /** `room-link` run by an agent: that agent hears about the room. Null when it ran outside a live terminal. */
  grantFromLink(request: {
    groupId: string
    room: string
    connectorId: string
    callerPaneKey?: string
  }): WorkRoomGrantView | null {
    const receiver = this.receiverOf({ callerPaneKey: request.callerPaneKey })
    if (!receiver) {
      return null
    }
    const upsert = upsertWorkRoomGrant(
      this.deps.store.getWorkRoomGrants(),
      {
        workId: request.groupId,
        connectorId: request.connectorId,
        roomRef: request.room,
        receiver,
        level: 'read',
        origin: 'link',
        purpose: null,
        expiresAt: null
      },
      { createId: this.createId, now: this.now() }
    )
    this.deps.store.setWorkRoomGrants(upsert.grants)
    return this.view(upsert.grant)
  }

  grant(request: WorkRoomGrantRequest): WorkRoomResult<WorkRoomGrantChange> {
    const scope = resolveWorkRoomScope(this.deps.store.getProjectGroups(), request)
    if ('ok' in scope) {
      return scope
    }
    const now = this.now()
    if (request.until !== undefined && request.until <= now) {
      return workRoomFailure('failed', 'until-in-past', '--until must be a time in the future.')
    }
    const receiver = this.receiverOf(request)
    if (!receiver) {
      return noTerminal(request)
    }
    const room = scope.rooms[0]
    const upsert = upsertWorkRoomGrant(
      this.deps.store.getWorkRoomGrants(),
      {
        workId: scope.group.id,
        connectorId: room.connectorId,
        roomRef: room.ref,
        receiver,
        level: request.level,
        origin: 'grant',
        purpose: request.purpose?.trim() || null,
        expiresAt: request.until ?? null
      },
      { createId: this.createId, now }
    )
    this.deps.store.setWorkRoomGrants(upsert.grants)
    return {
      ok: true,
      group: { id: scope.group.id, name: scope.group.name },
      room: room.ref,
      grant: this.view(upsert.grant),
      previousLevel: upsert.previous?.level ?? null
    }
  }

  revoke(request: WorkRoomRevokeRequest): WorkRoomResult<WorkRoomRevokeView> {
    const scope = resolveWorkRoomScope(this.deps.store.getProjectGroups(), request)
    if ('ok' in scope) {
      return scope
    }
    const room = scope.rooms[0]
    let paneKey: string | null = null
    if (!request.grantId) {
      const target = request.terminal
        ? this.deps.probe.liveTerminal({ handle: request.terminal })
        : null
      paneKey = target?.paneKey ?? (request.terminal ? null : (request.callerPaneKey ?? null))
      if (!paneKey) {
        return noTerminal(request)
      }
    }
    const grants = this.deps.store.getWorkRoomGrants()
    const roomKey = { workId: scope.group.id, connectorId: room.connectorId, roomRef: room.ref }
    const revoked = activeGrantsForRoom(grants, roomKey, this.now()).filter((grant) =>
      request.grantId ? grant.id === request.grantId : grant.receiver.paneKey === paneKey
    )
    if (revoked.length > 0) {
      const ids = new Set(revoked.map((grant) => grant.id))
      this.deps.store.setWorkRoomGrants(grants.filter((grant) => !ids.has(grant.id)))
    }
    return {
      ok: true,
      group: { id: scope.group.id, name: scope.group.name },
      room: room.ref,
      revoked: revoked.map((grant) => this.view(grant))
    }
  }

  list(request: WorkRoomGrantsRequest): WorkRoomResult<WorkRoomGrantsView> {
    const scope = resolveWorkRoomScope(this.deps.store.getProjectGroups(), request)
    if ('ok' in scope) {
      // Why: a Work with no linked rooms simply has no grants to list.
      if (scope.errorKind === 'no-linked-rooms' && !request.room) {
        const group = this.deps.store.getProjectGroups().find((g) => g.id === request.groupId)
        return group ? { ok: true, group: { id: group.id, name: group.name }, grants: [] } : scope
      }
      return scope
    }
    const now = this.now()
    const grants = scope.rooms.flatMap((room) =>
      activeGrantsForRoom(
        this.deps.store.getWorkRoomGrants(),
        { workId: scope.group.id, connectorId: room.connectorId, roomRef: room.ref },
        now
      )
    )
    return {
      ok: true,
      group: { id: scope.group.id, name: scope.group.name },
      grants: grants.map((grant) => this.view(grant))
    }
  }

  /** The running terminal behind a caller's pane key, for the send record. */
  callerTerminal(paneKey: string): { paneKey: string; handle: string } | null {
    const terminal = this.deps.probe.liveTerminal({ paneKey })
    return terminal ? { paneKey: terminal.paneKey, handle: terminal.handle } : null
  }

  /** The caller's `send` grant on the room, if it has one now. */
  sendGrantFor(request: {
    groupId: string
    connectorId: string
    room: string
    callerPaneKey?: string
  }): WorkRoomGrant | null {
    if (!request.callerPaneKey) {
      return null
    }
    const caller = this.deps.probe.liveTerminal({ paneKey: request.callerPaneKey })
    const paneKeys = new Set([request.callerPaneKey, ...(caller ? [caller.paneKey] : [])])
    return (
      activeGrantsForRoom(
        this.deps.store.getWorkRoomGrants(),
        { workId: request.groupId, connectorId: request.connectorId, roomRef: request.room },
        this.now()
      ).find((grant) => grantAllowsSend(grant) && paneKeys.has(grant.receiver.paneKey)) ?? null
    )
  }

  /** A room's grants still in force and where each agent is now, for the watcher (which sweeps first). */
  receivers(room: { workId: string; connectorId: string; roomRef: string }): {
    grant: WorkRoomGrant
    resolved: ResolvedGrantReceiver
  }[] {
    return activeGrantsForRoom(this.deps.store.getWorkRoomGrants(), room, this.now()).map(
      (grant) => ({ grant, resolved: resolveGrantReceiver(this.deps.probe, grant.receiver) })
    )
  }

  /** Ends what has run out and moves receivers a wake re-opened elsewhere; see `sweepWorkRoomGrants`. */
  sweep(): void {
    const next = sweepWorkRoomGrants(this.deps.store.getWorkRoomGrants(), {
      probe: this.deps.probe,
      now: this.now(),
      closedSince: this.closedSince,
      closedGraceMs: this.deps.closedGraceMs ?? DEFAULT_CLOSED_GRACE_MS
    })
    if (next) {
      this.deps.store.setWorkRoomGrants(next)
    }
  }

  /** `worker_done` from a pane ends every grant that pane held: the task it was given them for is over. */
  releaseForPane(paneKey: string | null | undefined): number {
    if (!paneKey) {
      return 0
    }
    const grants = this.deps.store.getWorkRoomGrants()
    const kept = grants.filter((grant) => grant.receiver.paneKey !== paneKey)
    if (kept.length !== grants.length) {
      this.deps.store.setWorkRoomGrants(kept)
    }
    return grants.length - kept.length
  }
}
