import { afterEach, describe, expect, it } from 'vitest'
import type { WorkRoomSendRecord } from '../../shared/work-room-send-types'
import { readIntakeFixture } from '../intake/intake-test-doubles'
import { createSendBench, settleSends, type SendBench } from './work-room-send-test-doubles'
import { createGate, linkedRoom, workWithRooms } from './work-room-test-doubles'

const DIRECT_ON = linkedRoom('direct-2291', 'buddy:1234', {
  label: '김민수',
  allowDirectSend: true
})
const GROUP_OFF = linkedRoom('group-88123', 'room:5678', { label: '샘플 결제 포털 TF' })
const OTHER_WORKS_ROOM = linkedRoom('group-999', 'room:999', { allowDirectSend: true })

let bench: SendBench | null = null

function setup(groups = [workWithRooms('w1', [DIRECT_ON, GROUP_OFF])], withSendBinary = true) {
  bench = createSendBench([...groups, workWithRooms('w2', [OTHER_WORKS_ROOM])], { withSendBinary })
  return bench
}

afterEach(() => {
  bench?.cleanup()
  bench = null
})

function sent(result: { ok: boolean }): WorkRoomSendRecord {
  if (!('send' in result)) {
    throw new Error(`expected a send, got ${JSON.stringify(result)}`)
  }
  return result.send as WorkRoomSendRecord
}

describe('WorkRoomSendService.send: scope', () => {
  it("refuses a room the Work does not link, another Work's room included, before any run", async () => {
    const { service, sender, memory } = setup()

    for (const room of ['group-999', 'direct-404']) {
      expect(
        await service.send({ groupId: 'w1', room, text: '안녕하세요', review: false })
      ).toMatchObject({
        ok: false,
        reason: 'room-not-linked'
      })
    }
    expect(sender.runs).toEqual([])
    expect(memory.sends).toEqual([])
  })

  it('answers send-unavailable when portal-connector-send is not next to the connector', async () => {
    const { service, sender } = setup(undefined, false)

    expect(
      await service.send({ groupId: 'w1', room: 'direct-2291', text: '안녕하세요', review: false })
    ).toMatchObject({ ok: false, reason: 'not-configured', errorKind: 'send-unavailable' })
    expect(sender.runs).toEqual([])
  })

  it('does not refuse a completed Work, like reading', async () => {
    const { service } = setup([workWithRooms('w1', [DIRECT_ON], 'completed')])

    expect(
      await service.send({
        groupId: 'w1',
        room: 'direct-2291',
        text: '마무리했습니다',
        review: false
      })
    ).toMatchObject({ ok: true })
  })
})

describe('WorkRoomSendService.send: direct or review', () => {
  it.each([
    { allow: true, review: false, mode: 'direct', state: 'sending', reason: null },
    { allow: true, review: true, mode: 'review', state: 'pending-review', reason: 'requested' },
    {
      allow: false,
      review: false,
      mode: 'review',
      state: 'pending-review',
      reason: 'direct-send-off'
    },
    { allow: false, review: true, mode: 'review', state: 'pending-review', reason: 'requested' }
  ])(
    'allowDirectSend $allow × review $review → $mode ($reason)',
    async ({ allow, review, mode, state, reason }) => {
      const room = linkedRoom('group-88123', 'room:5678', { allowDirectSend: allow })
      const { service, sender } = setup([workWithRooms('w1', [room])])

      const record = sent(
        await service.send({ groupId: 'w1', room: 'group-88123', text: '확인했습니다', review })
      )

      expect(record).toMatchObject({ mode, state, reviewReason: reason, text: '확인했습니다' })
      await settleSends()
      expect(sender.sends()).toHaveLength(mode === 'direct' ? 1 : 0)
      expect(sender.runs.filter((entry) => entry.dryRun)).toHaveLength(mode === 'review' ? 1 : 0)
    }
  )

  it('checks a draft with --dry-run under its cmid and keeps the text the connector would send', async () => {
    const { service, sender } = setup()

    const draft = sent(
      await service.send({
        groupId: 'w1',
        room: 'group-88123',
        text: '내일 배포합니다',
        review: true
      })
    )

    expect(sender.runs).toEqual([
      { key: 'room:5678', cmid: draft.cmid, stdin: '내일 배포합니다', dryRun: true }
    ])
    expect(draft).toMatchObject({
      sentText: '내일 배포합니다\n\n[AI 작성]',
      decidedAt: null,
      room: { ref: 'group-88123', label: '샘플 결제 포털 TF', kind: 'group' }
    })
  })

  it('queues nothing when the dry-run says the text is too long', async () => {
    const { service, sender, memory } = setup()
    sender.script('dry-run', {
      stdout: JSON.parse(readIntakeFixture('send-too-long.json')),
      exitCode: 2
    })

    const result = await service.send({
      groupId: 'w1',
      room: 'group-88123',
      text: '길다',
      review: true
    })

    expect(result).toMatchObject({
      ok: false,
      reason: 'too-long',
      errorKind: 'too-long',
      limit: 4000
    })
    expect(result.ok ? '' : result.message).toContain('4000 characters')
    expect(memory.sends).toEqual([])
    expect(sender.sends()).toEqual([])
  })

  it('gives every record its own cmid', async () => {
    const { service } = setup()

    const first = sent(
      await service.send({ groupId: 'w1', room: 'direct-2291', text: 'a', review: true })
    )
    const second = sent(
      await service.send({ groupId: 'w1', room: 'direct-2291', text: 'b', review: true })
    )

    expect(second.cmid).toBeGreaterThan(first.cmid)
  })
})

describe('WorkRoomSendService: how a direct send ends', () => {
  async function directSend(answer?: Parameters<SendBench['sender']['script']>[1]) {
    const env = setup()
    if (answer) {
      env.sender.script('send', answer)
    }
    const started = sent(
      await env.service.send({
        groupId: 'w1',
        room: 'direct-2291',
        text: '확인 부탁드립니다',
        review: false
      })
    )
    await settleSends()
    return { ...env, record: env.service.status(started.id) }
  }

  it('records a sent message with the text, portal answer, and times', async () => {
    const { record, sender } = await directSend()

    expect(sender.sends()).toEqual([
      { key: 'buddy:1234', cmid: expect.any(Number), stdin: '확인 부탁드립니다', dryRun: false }
    ])
    expect(record).toMatchObject({
      ok: true,
      send: {
        state: 'sent',
        sentText: '확인 부탁드립니다\n\n[AI 작성]',
        portal: { status: 200, messageId: expect.stringMatching(/^\d+$/) },
        attemptedAt: expect.any(Number),
        sentAt: expect.any(Number),
        error: null
      }
    })
  })

  it('records a refused send as failed and never runs it again', async () => {
    const { record, sender } = await directSend({
      stdout: JSON.parse(readIntakeFixture('send-server-code.json')),
      exitCode: 1
    })

    expect(record).toMatchObject({
      ok: true,
      send: {
        state: 'failed',
        error: { kind: 'server', delivered: 'no' },
        portal: { status: 200, code: 'E1001' }
      }
    })
    expect(sender.sends()).toHaveLength(1)
  })

  it('records a 5xx as unknown, since the portal may have stored the message first', async () => {
    const { record, sender } = await directSend({
      stdout: JSON.parse(readIntakeFixture('send-server-5xx.json')),
      exitCode: 1
    })

    expect(record).toMatchObject({
      ok: true,
      send: {
        state: 'unknown',
        error: { kind: 'server', delivered: 'unknown' },
        portal: { status: 502, bodyTruncated: true, body: expect.stringContaining('502') }
      }
    })
    expect(sender.sends()).toHaveLength(1)
  })

  it('records a send that got no answer as unknown and never runs it again', async () => {
    const { record, sender } = await directSend({
      stdout: JSON.parse(readIntakeFixture('send-network-unknown.json')),
      exitCode: 1
    })

    expect(record).toMatchObject({
      ok: true,
      send: { state: 'unknown', error: { kind: 'network', delivered: 'unknown' } }
    })
    expect(sender.sends()).toHaveLength(1)
  })

  it('reports each state change, with the state it left and the pending count', async () => {
    const { events } = await directSend()

    expect(events.map((event) => [event.previousState, event.send.state])).toEqual([
      [null, 'sending'],
      ['sending', 'sent']
    ])
    expect(events[0]).toMatchObject({ groupId: 'w1', pendingCount: 0 })
  })
})

describe('WorkRoomSendService: one send at a time per room', () => {
  it('starts the next send to a room only after the one before it settles', async () => {
    const { service, sender } = setup()
    const gate = createGate()
    sender.script('send', { gate })

    const first = sent(
      await service.send({ groupId: 'w1', room: 'direct-2291', text: '1', review: false })
    )
    const second = sent(
      await service.send({ groupId: 'w1', room: 'direct-2291', text: '2', review: false })
    )
    await settleSends()

    expect(sender.sends().map((entry) => entry.stdin)).toEqual(['1'])
    expect(service.status(second.id)).toMatchObject({
      send: { state: 'sending', attemptedAt: null }
    })

    gate.release()
    await settleSends()

    expect(sender.sends().map((entry) => entry.stdin)).toEqual(['1', '2'])
    expect(service.status(first.id)).toMatchObject({ send: { state: 'sent' } })
    expect(service.status(second.id)).toMatchObject({ send: { state: 'sent' } })
  })

  it('fails a queued send whose room was unlinked while it waited, without running it', async () => {
    const { service, sender, memory } = setup()
    const gate = createGate()
    sender.script('send', { gate })

    await service.send({ groupId: 'w1', room: 'direct-2291', text: '1', review: false })
    const second = sent(
      await service.send({ groupId: 'w1', room: 'direct-2291', text: '2', review: false })
    )
    memory.groups[0].linkedSources = [GROUP_OFF]
    gate.release()
    await settleSends()

    expect(sender.sends().map((entry) => entry.stdin)).toEqual(['1'])
    expect(service.status(second.id)).toMatchObject({
      send: { state: 'failed', error: { kind: 'room-not-linked', delivered: 'no' } }
    })
  })
})

describe('WorkRoomSendService: status and list', () => {
  it('lists pending drafts oldest first, then the rest newest first, for one Work', async () => {
    const { service } = setup()
    const draftA = sent(
      await service.send({ groupId: 'w1', room: 'group-88123', text: 'A', review: false })
    )
    const direct = sent(
      await service.send({ groupId: 'w1', room: 'direct-2291', text: 'B', review: false })
    )
    const draftC = sent(
      await service.send({ groupId: 'w1', room: 'direct-2291', text: 'C', review: true })
    )
    await service.send({ groupId: 'w2', room: 'group-999', text: 'D', review: false })
    await settleSends()
    service.discard(draftC.id)

    const view = service.list({ groupId: 'w1' })

    expect(view).toMatchObject({ ok: true, group: { id: 'w1', name: 'Work w1' } })
    expect(view.ok && view.pending.map((entry) => entry.id)).toEqual([draftA.id])
    expect(view.ok && view.recent.map((entry) => entry.id)).toEqual([draftC.id, direct.id])
    expect(service.list({ groupId: 'w1', room: 'direct-2291', limit: 1 })).toMatchObject({
      pending: [],
      recent: [{ id: draftC.id }]
    })
  })

  it('answers not-found for an unknown send or Work', () => {
    const { service } = setup()

    expect(service.status('nope')).toMatchObject({ ok: false, reason: 'not-found' })
    expect(service.list({ groupId: 'gone' })).toMatchObject({ ok: false, reason: 'not-found' })
  })
})
