import { afterEach, describe, expect, it } from 'vitest'
import type { WorkRoomSendRecord } from '../../shared/work-room-send-types'
import { createGrantHarness, paneKeyOf } from './work-room-grant-test-doubles'
import { createSendBench, settleSends, type SendBench } from './work-room-send-test-doubles'
import { linkedRoom, workWithRooms } from './work-room-test-doubles'

const ROOM_OFF = linkedRoom('group-88123', 'room:5678', { label: '샘플 결제 포털 TF' })
const ROOM_ON = linkedRoom('direct-2291', 'buddy:1234', { allowDirectSend: true })

let bench: SendBench | null = null

afterEach(() => {
  bench?.cleanup()
  bench = null
})

function setup() {
  let now = 1_792_030_000_000
  const groups = [workWithRooms('w1', [ROOM_OFF, ROOM_ON])]
  const grants = createGrantHarness(groups, { now: () => now })
  grants.probe.start(paneKeyOf(1), 'term_pm')
  grants.probe.start(paneKeyOf(2), 'term_worker')
  bench = createSendBench(groups, { grants: grants.service })
  return { ...bench, grants, advance: (ms: number) => (now += ms) }
}

function record(result: unknown): WorkRoomSendRecord {
  return (result as { send: WorkRoomSendRecord }).send
}

const ask = (callerPaneKey?: string, overrides: { room?: string; review?: boolean } = {}) => ({
  groupId: 'w1',
  room: overrides.room ?? 'group-88123',
  text: '확인했습니다',
  review: overrides.review ?? false,
  ...(callerPaneKey ? { callerPaneKey } : {})
})

describe('WorkRoomSendService with send grants (36)', () => {
  it('sends directly for an agent with a send grant even though the room is set to review', async () => {
    const { service, sender, grants } = setup()
    const granted = grants.service.grant({
      groupId: 'w1',
      room: 'group-88123',
      level: 'send',
      callerPaneKey: paneKeyOf(2)
    })

    const sent = record(await service.send(ask(paneKeyOf(2))))

    expect(sent).toMatchObject({
      mode: 'direct',
      state: 'sending',
      sentBy: {
        paneKey: paneKeyOf(2),
        handle: 'term_worker',
        grantId: granted.ok ? granted.grant.id : 'x'
      }
    })
    await settleSends()
    expect(sender.sends()).toHaveLength(1)
  })

  it('makes a draft for an agent without one, and records who asked', async () => {
    const { service, sender, grants } = setup()
    grants.service.grant({
      groupId: 'w1',
      room: 'group-88123',
      level: 'read',
      callerPaneKey: paneKeyOf(1)
    })

    const draft = record(await service.send(ask(paneKeyOf(1))))

    expect(draft).toMatchObject({
      mode: 'review',
      reviewReason: 'direct-send-off',
      sentBy: { paneKey: paneKeyOf(1), handle: 'term_pm', grantId: null }
    })
    await settleSends()
    expect(sender.sends()).toHaveLength(0)
  })

  it('makes a draft once the send grant has expired', async () => {
    const { service, grants, advance } = setup()
    grants.service.grant({
      groupId: 'w1',
      room: 'group-88123',
      level: 'send',
      callerPaneKey: paneKeyOf(2),
      until: 1_792_030_060_000
    })
    advance(60_000)

    expect(record(await service.send(ask(paneKeyOf(2))))).toMatchObject({ mode: 'review' })
  })

  it("still follows the room's own direct sending, and --review still asks for review", async () => {
    const { service, grants } = setup()
    grants.service.grant({
      groupId: 'w1',
      room: 'group-88123',
      level: 'send',
      callerPaneKey: paneKeyOf(2)
    })

    expect(record(await service.send(ask(undefined, { room: 'direct-2291' })))).toMatchObject({
      mode: 'direct'
    })
    expect(record(await service.send(ask(undefined, { room: 'direct-2291' }))).sentBy).toBe(
      undefined
    )
    expect(record(await service.send(ask(paneKeyOf(2), { review: true })))).toMatchObject({
      mode: 'review',
      reviewReason: 'requested'
    })
  })

  it('never lets one agent use another agent’s send grant', async () => {
    const { service, grants } = setup()
    grants.service.grant({
      groupId: 'w1',
      room: 'group-88123',
      level: 'send',
      callerPaneKey: paneKeyOf(2)
    })

    expect(record(await service.send(ask(paneKeyOf(1))))).toMatchObject({ mode: 'review' })
  })
})
