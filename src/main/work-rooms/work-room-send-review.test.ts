import { afterEach, describe, expect, it } from 'vitest'
import type { WorkRoomSendRecord } from '../../shared/work-room-send-types'
import { readIntakeFixture } from '../intake/intake-test-doubles'
import { createSendBench, settleSends, type SendBench } from './work-room-send-test-doubles'
import { createGate, linkedRoom, workWithRooms } from './work-room-test-doubles'

const GROUP = linkedRoom('group-88123', 'room:5678', { label: '샘플 결제 포털 TF' })

let bench: SendBench | null = null

afterEach(() => {
  bench?.cleanup()
  bench = null
})

async function withDraft(text = '내일 18시에 배포합니다') {
  bench = createSendBench([workWithRooms('w1', [GROUP])])
  const result = await bench.service.send({
    groupId: 'w1',
    room: 'group-88123',
    text,
    review: true
  })
  if (!result.ok) {
    throw new Error(result.message)
  }
  return { ...bench, draft: result.send }
}

function stateOf(env: SendBench, draft: WorkRoomSendRecord) {
  const status = env.service.status(draft.id)
  return status.ok ? status.send.state : status.reason
}

describe('sending a review draft (screen only)', () => {
  it('sends the draft as the PM wrote it, once', async () => {
    const env = await withDraft()

    const approved = await env.service.approve({ sendId: env.draft.id })
    await settleSends()

    expect(approved).toMatchObject({ ok: true, send: { state: 'sending', editedText: null } })
    expect(env.sender.sends()).toEqual([
      { key: 'room:5678', cmid: env.draft.cmid, stdin: '내일 18시에 배포합니다', dryRun: false }
    ])
    expect(env.service.status(env.draft.id)).toMatchObject({
      send: { state: 'sent', decidedAt: expect.any(Number), sentAt: expect.any(Number) }
    })
  })

  it('sends the same draft once when the user sends it twice at the same moment', async () => {
    const env = await withDraft()

    const [first, second] = await Promise.all([
      env.service.approve({ sendId: env.draft.id }),
      env.service.approve({ sendId: env.draft.id })
    ])
    await settleSends()

    expect([first.ok, second.ok].sort()).toEqual([false, true])
    expect([first, second].find((result) => !result.ok)).toMatchObject({
      reason: 'already-decided'
    })
    expect(env.sender.sends()).toHaveLength(1)
  })

  it('sends one edit only when two edited sends race through their dry-runs', async () => {
    const env = await withDraft()
    const gate = createGate()
    env.sender.script('dry-run', { gate }, { gate })

    const racing = [
      env.service.approve({ sendId: env.draft.id, text: '첫째 수정' }),
      env.service.approve({ sendId: env.draft.id, text: '둘째 수정' })
    ]
    gate.release()
    const results = await Promise.all(racing)
    await settleSends()

    expect(env.sender.runs.filter((entry) => entry.dryRun)).toHaveLength(3)
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.find((result) => !result.ok)).toMatchObject({ reason: 'already-decided' })
    expect(env.sender.sends()).toHaveLength(1)
  })

  it('checks an edit with a dry-run, then sends the edit and keeps the PM text beside it', async () => {
    const env = await withDraft()

    await env.service.approve({ sendId: env.draft.id, text: '내일 19시로 바뀌었습니다' })
    await settleSends()

    expect(env.sender.runs.map((entry) => [entry.dryRun, entry.stdin])).toEqual([
      [true, '내일 18시에 배포합니다'],
      [true, '내일 19시로 바뀌었습니다'],
      [false, '내일 19시로 바뀌었습니다']
    ])
    expect(env.service.status(env.draft.id)).toMatchObject({
      send: {
        state: 'sent',
        text: '내일 18시에 배포합니다',
        editedText: '내일 19시로 바뀌었습니다',
        sentText: '내일 19시로 바뀌었습니다\n\n[AI 작성]'
      }
    })
  })

  it('leaves the draft waiting when the edit is too long', async () => {
    const env = await withDraft()
    env.sender.script('dry-run', {
      stdout: JSON.parse(readIntakeFixture('send-too-long.json')),
      exitCode: 2
    })

    const result = await env.service.approve({ sendId: env.draft.id, text: '아주 긴 수정' })

    expect(result).toMatchObject({ ok: false, reason: 'too-long', limit: 4000 })
    expect(stateOf(env, env.draft)).toBe('pending-review')
    expect(env.sender.sends()).toEqual([])
  })

  it('checks the link right before sending and keeps the draft when the room is gone', async () => {
    const env = await withDraft()
    env.memory.groups[0].linkedSources = []

    const result = await env.service.approve({ sendId: env.draft.id })

    expect(result).toMatchObject({ ok: false, reason: 'room-not-linked' })
    expect(stateOf(env, env.draft)).toBe('pending-review')
    expect(env.sender.sends()).toEqual([])
  })

  it('sends under the fetchKey the room has when the user sends it', async () => {
    const env = await withDraft()
    env.memory.groups[0].linkedSources = [{ ...GROUP, fetchKey: 'room:7777' }]

    await env.service.approve({ sendId: env.draft.id })
    await settleSends()

    expect(env.sender.sends().map((entry) => entry.key)).toEqual(['room:7777'])
  })

  it('records the outcome without ever sending it again', async () => {
    const env = await withDraft()
    env.sender.script('send', {
      stdout: JSON.parse(readIntakeFixture('send-network-unknown.json')),
      exitCode: 1
    })

    await env.service.approve({ sendId: env.draft.id })
    await settleSends()
    const again = await env.service.approve({ sendId: env.draft.id })

    expect(stateOf(env, env.draft)).toBe('unknown')
    expect(again).toMatchObject({ ok: false, reason: 'already-decided' })
    expect(env.sender.sends()).toHaveLength(1)
  })
})

describe('discarding a review draft (screen only)', () => {
  it('discards a waiting draft once, after which it can be neither sent nor discarded', async () => {
    const env = await withDraft()

    expect(env.service.discard(env.draft.id)).toMatchObject({
      ok: true,
      send: { state: 'discarded', decidedAt: expect.any(Number) }
    })
    expect(env.service.discard(env.draft.id)).toMatchObject({ reason: 'already-decided' })
    expect(await env.service.approve({ sendId: env.draft.id })).toMatchObject({
      reason: 'already-decided'
    })
    expect(env.sender.sends()).toEqual([])
  })

  it('reports the new draft and its discard with the pending count', async () => {
    const env = await withDraft()

    env.service.discard(env.draft.id)

    expect(
      env.events.map((event) => [event.previousState, event.send.state, event.pendingCount])
    ).toEqual([
      [null, 'pending-review', 1],
      ['pending-review', 'discarded', 0]
    ])
  })

  it('answers not-found for a draft that does not exist', async () => {
    const env = await withDraft()

    expect(env.service.discard('nope')).toMatchObject({ reason: 'not-found' })
    expect(await env.service.approve({ sendId: 'nope' })).toMatchObject({ reason: 'not-found' })
  })
})
