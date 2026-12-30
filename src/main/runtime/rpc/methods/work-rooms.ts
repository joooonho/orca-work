import type { z } from 'zod'
import type { WorkRoomFailure } from '../../../../shared/work-room-types'
import type { ConnectorRoomReadMode } from '../../../intake/connector-room-commands'
import type { WorkRoomGrantService } from '../../../work-rooms/work-room-grant-service'
import type { WorkRoomLinker } from '../../../work-rooms/work-room-links'
import type { WorkRoomService } from '../../../work-rooms/work-room-service'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { defineMethod, type RpcMethod } from '../core'
import {
  WorkRoomAttachArgs,
  WorkRoomConfigArgs,
  WorkRoomGrantArgs,
  WorkRoomGrantsArgs,
  WorkRoomLinkArgs,
  WorkRoomLinkStatusArgs,
  WorkRoomLoadArgs,
  WorkRoomLoadStatusArgs,
  WorkRoomReadArgs,
  WorkRoomRevokeArgs,
  WorkRoomSearchArgs,
  WorkRoomUnlinkArgs,
  WorkRoomsArgs
} from './work-room-schemas'

// Why (22 §4-3): the connector's credentials live in the desktop keychain, so a remote runtime has no rooms.
export const WORK_ROOMS_NOT_AVAILABLE: WorkRoomFailure = {
  ok: false,
  reason: 'not-available',
  errorKind: 'remote-runtime',
  message: 'Messenger rooms are read only by the desktop app, not by a remote runtime.'
}

function withRooms<T>(
  runtime: OrcaRuntimeService,
  call: (rooms: WorkRoomService) => T
): T | WorkRoomFailure {
  const intake = runtime.getIntakeService()
  return intake ? call(intake.workRooms) : WORK_ROOMS_NOT_AVAILABLE
}

function withLinks<T>(
  runtime: OrcaRuntimeService,
  call: (links: WorkRoomLinker) => T
): T | WorkRoomFailure {
  const intake = runtime.getIntakeService()
  return intake ? call(intake.workRoomLinks) : WORK_ROOMS_NOT_AVAILABLE
}

function withGrants<T>(
  runtime: OrcaRuntimeService,
  call: (grants: WorkRoomGrantService) => T
): T | WorkRoomFailure {
  const grants = runtime.getIntakeService()?.workRoomGrants
  return grants ? call(grants) : WORK_ROOMS_NOT_AVAILABLE
}

function readModeOf(params: z.infer<typeof WorkRoomReadArgs>): ConnectorRoomReadMode {
  if (params.around !== undefined) {
    return { around: params.around, context: params.context }
  }
  if (params.since !== undefined) {
    return { since: params.since, until: params.until, limit: params.limit }
  }
  return { before: params.before!, limit: params.limit }
}

/**
 * A Work's linked messenger rooms (23 R3). Each answers `{ ok: false, reason }`
 * instead of throwing, so the CLI can print why; `room-not-linked` is the scope guard.
 */
export const WORK_ROOM_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'work.rooms',
    params: WorkRoomsArgs,
    handler: (params, { runtime }) => withRooms(runtime, (rooms) => rooms.rooms(params.groupId))
  }),
  defineMethod({
    name: 'work.roomSearch',
    params: WorkRoomSearchArgs,
    handler: async (params, { runtime }) => withRooms(runtime, (rooms) => rooms.search(params))
  }),
  defineMethod({
    name: 'work.roomRead',
    params: WorkRoomReadArgs,
    handler: async (params, { runtime }) =>
      withRooms(runtime, (rooms) =>
        rooms.read({ groupId: params.groupId, room: params.room, mode: readModeOf(params) })
      )
  }),
  defineMethod({
    name: 'work.roomAttach',
    params: WorkRoomAttachArgs,
    handler: async (params, { runtime }) => withRooms(runtime, (rooms) => rooms.attach(params))
  }),
  defineMethod({
    name: 'work.roomLoad',
    params: WorkRoomLoadArgs,
    // Why: returns once the load starts; a big room's load outlives the 30 s socket idle limit.
    handler: (params, { runtime }) => withRooms(runtime, (rooms) => rooms.load(params))
  }),
  defineMethod({
    name: 'work.roomLoadStatus',
    params: WorkRoomLoadStatusArgs,
    handler: (params, { runtime }) => withRooms(runtime, (rooms) => rooms.loadStatus(params.jobId))
  }),
  defineMethod({
    name: 'work.roomLink',
    params: WorkRoomLinkArgs,
    // Why: returns a job at once; listing the connector's rooms may outlast the 30 s socket idle limit.
    handler: (params, { runtime }) => withLinks(runtime, (links) => links.link(params))
  }),
  defineMethod({
    name: 'work.roomLinkStatus',
    params: WorkRoomLinkStatusArgs,
    handler: (params, { runtime }) => withLinks(runtime, (links) => links.linkStatus(params.jobId))
  }),
  defineMethod({
    name: 'work.roomUnlink',
    params: WorkRoomUnlinkArgs,
    handler: async (params, { runtime }) => withLinks(runtime, (links) => links.unlink(params))
  }),
  defineMethod({
    name: 'work.roomConfig',
    params: WorkRoomConfigArgs,
    // Why (2026-11-05): the user decided the PM may turn direct sending on when told to, with no confirmation step.
    handler: async (params, { runtime }) => withLinks(runtime, (links) => links.configure(params))
  }),
  defineMethod({
    name: 'work.roomGrant',
    params: WorkRoomGrantArgs,
    // Why (36 decision 8): an agent grants itself when the user tells it to; no confirmation step.
    handler: (params, { runtime }) => withGrants(runtime, (grants) => grants.grant(params))
  }),
  defineMethod({
    name: 'work.roomRevoke',
    params: WorkRoomRevokeArgs,
    handler: (params, { runtime }) => withGrants(runtime, (grants) => grants.revoke(params))
  }),
  defineMethod({
    name: 'work.roomGrants',
    params: WorkRoomGrantsArgs,
    handler: (params, { runtime }) => withGrants(runtime, (grants) => grants.list(params))
  })
]
