import { afterEach, describe, expect, it } from 'vitest'
import { WORK_ROOM_SEND_PENDING_MAX } from '../../shared/work-room-send-types'
import { createSendBench, type SendBench } from './work-room-send-test-doubles'
import { createGate, linkedRoom, workWithRooms } from './work-room-test-doubles'

const DIRECT_ON = linkedRoom('direct-2291', 'buddy:1234', {
  label: '김민수',
  allowDirectSend: true
})
const GROUP_OFF = linkedRoom('group-88123', 'room:5678', { label: '샘플 결제 포털 TF' })
const OTHER = linkedRoom('direct-77', 'buddy:77', { label: '이서연' })

let bench: SendBench | null = null

function setup(): SendBench {
  bench = createSendBench([
    workWithRooms('w1', [DIRECT_ON, GROUP_OFF]),
    workWithRooms('w2', [OTHER])
  ])
  return bench
}

afterEach(() => {
  bench?.cleanup()
  bench = null
})

async function draft(service: SendBench['service'], groupId: string, room: string, text: string) {
  return service.send({ groupId, room, text, review: true })
}

describe(`WorkRoomSendService: at most ${WORK_ROOM_SEND_PENDING_MAX} drafts per Work`, () => {
  it('refuses another draft without running the connector, and lets direct sends and other Works through', async () => {
    const { service, sender, memory } = setup()
    for (let index = 0; index < WORK_ROOM_SEND_PENDING_MAX; index += 1) {
      expect(await draft(service, 'w1', 'group-88123', `초안 ${index}`)).toMatchObject({ ok: true })
    }
    const runsBefore = sender.runs.length

    // Both ways a draft is made: asked for review, and a send turned into one because direct sending is off.
    expect(await draft(service, 'w1', 'direct-2291', '하나 더')).toMatchObject({
      ok: false,
      reason: 'too-many-drafts',
      errorKind: 'too-many-drafts'
    })
    expect(
      await service.send({ groupId: 'w1', room: 'group-88123', text: '하나 더', review: false })
    ).toMatchObject({ ok: false, reason: 'too-many-drafts' })
    expect(sender.runs.length).toBe(runsBefore)
    expect(memory.sends.filter((record) => record.state === 'pending-review')).toHaveLength(
      WORK_ROOM_SEND_PENDING_MAX
    )

    expect(
      await service.send({ groupId: 'w1', room: 'direct-2291', text: '바로', review: false })
    ).toMatchObject({ ok: true, send: { mode: 'direct' } })
    expect(await draft(service, 'w2', 'direct-77', '다른 일')).toMatchObject({ ok: true })
  })

  it('takes a draft again once the user has sent or discarded one', async () => {
    const { service } = setup()
    const first = await draft(service, 'w1', 'group-88123', '첫 초안')
    for (let index = 1; index < WORK_ROOM_SEND_PENDING_MAX; index += 1) {
      await draft(service, 'w1', 'group-88123', `초안 ${index}`)
    }
    expect(await draft(service, 'w1', 'group-88123', '넘침')).toMatchObject({ ok: false })

    expect(service.discard(first.ok ? first.send.id : '')).toMatchObject({ ok: true })
    expect(await draft(service, 'w1', 'group-88123', '이제 됨')).toMatchObject({ ok: true })
  })

  it('counts drafts that landed while a dry-run was running', async () => {
    const { service, sender } = setup()
    for (let index = 0; index < WORK_ROOM_SEND_PENDING_MAX - 1; index += 1) {
      await draft(service, 'w1', 'group-88123', `초안 ${index}`)
    }
    const gate = createGate()
    sender.script('dry-run', { gate })
    const held = draft(service, 'w1', 'group-88123', '먼저 시작')
    expect(await draft(service, 'w1', 'direct-2291', '나중에 시작')).toMatchObject({ ok: true })
    gate.release()

    expect(await held).toMatchObject({ ok: false, reason: 'too-many-drafts' })
  })
})

describe('WorkRoomSendService.listPending', () => {
  it("lists every Work's drafts oldest first with the Work's name, leaving out decided records", async () => {
    const { service, memory } = setup()
    memory.groups = memory.groups.map((group) =>
      group.id === 'w2' ? { ...group, name: '다른 일' } : group
    )
    const a = await draft(service, 'w1', 'group-88123', '가')
    const b = await draft(service, 'w2', 'direct-77', '나')
    const c = await draft(service, 'w1', 'direct-2291', '다')
    await service.send({ groupId: 'w1', room: 'direct-2291', text: '바로', review: false })
    service.discard(c.ok ? c.send.id : '')

    const view = service.listPending()

    expect(view.ok).toBe(true)
    if (!view.ok) {
      return
    }
    expect(view.drafts.map((entry) => [entry.work, entry.send.id])).toEqual([
      [{ id: 'w1', name: memory.groups[0].name }, a.ok ? a.send.id : ''],
      [{ id: 'w2', name: '다른 일' }, b.ok ? b.send.id : '']
    ])
  })

  it('leaves out a draft whose Work no longer exists', async () => {
    const { service, memory } = setup()
    await draft(service, 'w2', 'direct-77', '나')
    memory.groups = memory.groups.filter((group) => group.id !== 'w2')

    expect(service.listPending()).toEqual({ ok: true, drafts: [] })
  })
})
