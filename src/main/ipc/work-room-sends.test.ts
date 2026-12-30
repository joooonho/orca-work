import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectGroup } from '../../shared/types'
import {
  createSendBench,
  settleSends,
  type SendBench
} from '../work-rooms/work-room-send-test-doubles'
import { linkedRoom, workWithRooms } from '../work-rooms/work-room-test-doubles'

const { handlers } = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, args?: unknown) => unknown>()
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, args?: unknown) => unknown) =>
      handlers.set(channel, handler),
    removeHandler: (channel: string) => handlers.delete(channel)
  }
}))

import { registerWorkRoomSendHandlers } from './work-room-sends'

const DIRECT = linkedRoom('direct-2291', 'buddy:1234')
const GROUP = linkedRoom('group-88123', 'room:5678')

function fakeSends() {
  return {
    list: vi.fn().mockReturnValue({ ok: true, pending: [], recent: [] }),
    listPending: vi.fn().mockReturnValue({ ok: true, drafts: [] }),
    approve: vi.fn().mockResolvedValue({ ok: true, send: { id: 'send-1', state: 'sending' } }),
    discard: vi.fn().mockReturnValue({ ok: true, send: { id: 'send-1', state: 'discarded' } })
  }
}

let sends: ReturnType<typeof fakeSends>
let intakeAvailable: boolean
let activeRuntimeEnvironmentId: string | null
let groups: ProjectGroup[]
let updateProjectGroup: ReturnType<typeof vi.fn>

function call(channel: string, args?: unknown): Promise<unknown> {
  return Promise.resolve().then(() => handlers.get(channel)!(null, args))
}

beforeEach(() => {
  handlers.clear()
  sends = fakeSends()
  intakeAvailable = true
  activeRuntimeEnvironmentId = null
  groups = [workWithRooms('w1', [DIRECT, GROUP])]
  updateProjectGroup = vi.fn(async (groupId: string, updates: Partial<ProjectGroup>) => {
    const group = groups.find((entry) => entry.id === groupId)!
    Object.assign(group, updates)
    return group
  })
  registerWorkRoomSendHandlers(
    {
      getSettings: () => ({ activeRuntimeEnvironmentId }),
      getProjectGroups: () => groups
    } as never,
    {
      getIntakeService: () => (intakeAvailable ? { workRoomSends: sends } : null),
      updateProjectGroup
    } as never
  )
})

describe('work room send IPC (screen only)', () => {
  it('registers the five screen calls', () => {
    expect([...handlers.keys()].sort()).toEqual([
      'workRoomSends:approve',
      'workRoomSends:discard',
      'workRoomSends:list',
      'workRoomSends:listPending',
      'workRoomSends:setDirectSend'
    ])
  })

  it("lists every Work's drafts for the review screen, taking no arguments", async () => {
    expect(await call('workRoomSends:listPending')).toEqual({ ok: true, drafts: [] })
    expect(sends.listPending).toHaveBeenCalledWith()
  })

  it('passes validated arguments to the send service', async () => {
    await call('workRoomSends:list', { groupId: 'w1' })
    await call('workRoomSends:approve', { sendId: 'send-1', text: '고친 본문' })
    await call('workRoomSends:approve', { sendId: 'send-2' })
    await call('workRoomSends:discard', { sendId: 'send-3' })

    expect(sends.list).toHaveBeenCalledWith({ groupId: 'w1', limit: 200 })
    expect(sends.approve.mock.calls).toEqual([
      [{ sendId: 'send-1', text: '고친 본문' }],
      [{ sendId: 'send-2' }]
    ])
    expect(sends.discard).toHaveBeenCalledWith('send-3')
  })

  it('turns one room direct sending on through the runtime, keeping the other rooms', async () => {
    expect(
      await call('workRoomSends:setDirectSend', { groupId: 'w1', room: 'group-88123', allow: true })
    ).toMatchObject({ ok: true, allowDirectSend: true })

    expect(updateProjectGroup).toHaveBeenCalledWith('w1', {
      linkedSources: [DIRECT, { ...GROUP, allowDirectSend: true }]
    })
  })

  it('answers not-available while a remote runtime is focused or without intake', async () => {
    activeRuntimeEnvironmentId = 'env-1'
    for (const [channel, args] of [
      ['workRoomSends:list', { groupId: 'w1' }],
      ['workRoomSends:listPending', undefined],
      ['workRoomSends:approve', { sendId: 'send-1' }],
      ['workRoomSends:discard', { sendId: 'send-1' }],
      ['workRoomSends:setDirectSend', { groupId: 'w1', room: 'direct-2291', allow: true }]
    ] as const) {
      expect(await call(channel, args)).toMatchObject({ ok: false, reason: 'not-available' })
    }
    activeRuntimeEnvironmentId = null
    intakeAvailable = false
    expect(await call('workRoomSends:approve', { sendId: 'send-1' })).toMatchObject({
      reason: 'not-available'
    })

    expect(sends.approve).not.toHaveBeenCalled()
    expect(updateProjectGroup).not.toHaveBeenCalled()
  })

  it('rejects malformed input with an error code only', async () => {
    await expect(call('workRoomSends:approve', { sendId: 'send-1', text: '  ' })).rejects.toThrow(
      'invalid_work_room_send_approve_args'
    )
    await expect(call('workRoomSends:discard', {})).rejects.toThrow(
      'invalid_work_room_send_discard_args'
    )
    await expect(
      call('workRoomSends:setDirectSend', { groupId: 'w1', room: '--x', allow: true })
    ).rejects.toThrow('invalid_work_room_direct_send_args')
    expect(sends.approve).not.toHaveBeenCalled()
  })
})

describe("an edited draft against Orca's 20,000-character limit (real send service)", () => {
  let bench: SendBench | null = null

  afterEach(() => {
    bench?.cleanup()
    bench = null
  })

  async function draftOnScreen() {
    const env = createSendBench([workWithRooms('w1', [DIRECT])])
    bench = env
    const created = await env.service.send({
      groupId: 'w1',
      room: 'direct-2291',
      text: '내일 18시에 배포합니다',
      review: true
    })
    if (!created.ok) {
      throw new Error(created.message)
    }
    registerWorkRoomSendHandlers(
      {
        getSettings: () => ({ activeRuntimeEnvironmentId: null }),
        getProjectGroups: () => env.memory.groups
      } as never,
      { getIntakeService: () => ({ workRoomSends: env.service }) } as never
    )
    return { env, draft: created.send }
  }

  function stateOf(env: SendBench, sendId: string) {
    const status = env.service.status(sendId)
    return status.ok ? { state: status.send.state, editedText: status.send.editedText } : status
  }

  it('answers too-long with the limit at 20,001 characters and leaves the draft waiting', async () => {
    const { env, draft } = await draftOnScreen()
    const runsBefore = env.sender.runs.length

    const refused = await call('workRoomSends:approve', {
      sendId: draft.id,
      text: '가'.repeat(20_001)
    })

    expect(refused).toMatchObject({
      ok: false,
      reason: 'too-long',
      errorKind: 'too-long',
      limit: 20_000
    })
    // Neither a dry-run nor a send ran for the refused edit.
    expect(env.sender.runs).toHaveLength(runsBefore)
    expect(stateOf(env, draft.id)).toEqual({ state: 'pending-review', editedText: null })

    const shortened = await call('workRoomSends:approve', { sendId: draft.id, text: '줄인 본문' })
    await settleSends()
    expect(shortened).toMatchObject({ ok: true, send: { state: 'sending' } })
    expect(env.sender.sends()).toHaveLength(1)
  })

  it('sends an edit of exactly 20,000 characters', async () => {
    const { env, draft } = await draftOnScreen()

    const approved = await call('workRoomSends:approve', {
      sendId: draft.id,
      text: '가'.repeat(20_000)
    })
    await settleSends()

    expect(approved).toMatchObject({ ok: true, send: { state: 'sending' } })
    expect(env.sender.sends().map((entry) => entry.stdin.length)).toEqual([20_000])
    expect(stateOf(env, draft.id)).toMatchObject({ state: 'sent' })
  })

  it('counts characters the way the CLI and the connector do, not UTF-16 units', async () => {
    const { draft } = await draftOnScreen()

    expect(
      await call('workRoomSends:approve', { sendId: draft.id, text: '😀'.repeat(20_000) })
    ).toMatchObject({ ok: true })
    await settleSends()
  })

  it('still refuses arguments that are wrong for any other reason', async () => {
    const { env, draft } = await draftOnScreen()

    for (const args of [
      { text: '본문' },
      { sendId: '', text: '본문' },
      { sendId: draft.id, text: '   ' },
      { sendId: draft.id, text: 'a\0b' },
      { sendId: draft.id, text: 42 },
      'send-1'
    ]) {
      await expect(call('workRoomSends:approve', args)).rejects.toThrow(
        'invalid_work_room_send_approve_args'
      )
    }
    expect(stateOf(env, draft.id)).toEqual({ state: 'pending-review', editedText: null })
  })
})
