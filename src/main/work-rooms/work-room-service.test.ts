import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { createDefaultIntakeSettings } from '../../shared/intake-settings'
import type { ProjectGroup } from '../../shared/types'
import { WorkRoomService } from './work-room-service'
import {
  BUSY,
  coverage,
  createFakeRoomConnector,
  linkedRoom,
  message,
  syncReport,
  workWithRooms
} from './work-room-test-doubles'

const FAKE_CONNECTOR = fileURLToPath(
  new URL('../intake/__fixtures__/fake-portal-connector.mjs', import.meta.url)
)

const DIRECT = linkedRoom('direct-2291', 'buddy:1234', { label: '김민수' })
const GROUP = linkedRoom('group-88123', 'room:5678', { label: '샘플 결제 포털 TF' })
const OTHER_WORKS_ROOM = linkedRoom('group-999', 'room:999')

function setup(
  groups: ProjectGroup[] = [
    workWithRooms('w1', [DIRECT, GROUP]),
    workWithRooms('w2', [OTHER_WORKS_ROOM])
  ],
  connectorPath: string | null = FAKE_CONNECTOR
) {
  const connector = createFakeRoomConnector()
  const settings = { ...createDefaultIntakeSettings(), connectorPath }
  const logs: string[] = []
  const service = new WorkRoomService({
    store: { getIntakeSettings: () => settings, getProjectGroups: () => groups },
    runConnector: connector.runner,
    now: () => 5000,
    sleep: async () => {},
    log: (line) => logs.push(line)
  })
  return { service, connector, logs }
}

function searchReport(hitKey = 'room:5678') {
  return {
    query: '인증서',
    hits: [
      {
        key: hitKey,
        message: message(88201, '인증서가 10/2 에 만료됩니다'),
        before: [message(88199, '다음 주 일정')],
        after: [message(88202, '확인했습니다', { mine: true })]
      }
    ],
    matched: 1,
    truncated: false,
    coverage: { 'buddy:1234': coverage(40), 'room:5678': coverage(182) }
  }
}

describe('WorkRoomService scope', () => {
  it('refuses a room the Work does not link, before the connector is even looked up', async () => {
    for (const connectorPath of [FAKE_CONNECTOR, null]) {
      const { service, connector } = setup(undefined, connectorPath)

      const search = await service.search({ groupId: 'w1', query: '인증서', room: 'group-999' })
      const read = await service.read({ groupId: 'w1', room: 'group-999', mode: { before: '10' } })
      const load = service.load({ groupId: 'w1', room: 'group-999', days: 30 })

      for (const refused of [search, read, load]) {
        expect(refused).toMatchObject({ ok: false, reason: 'room-not-linked' })
      }
      expect(search.ok === false && search.message).toContain('direct-2291, group-88123')
      expect(connector.calls).toEqual([])
    }
  })

  it('hands the connector only the fetchKeys of the rooms the Work links', async () => {
    const { service, connector } = setup()
    connector.script('room-sync', { stdout: syncReport('buddy:1234') })
    connector.script('room-search', { stdout: searchReport() })

    const result = await service.search({ groupId: 'w1', query: '인증서' })

    expect(connector.commands().toSorted()).toEqual([
      'room-search --keys buddy:1234,room:5678 --query=인증서 --json',
      'room-sync --key buddy:1234 --days 14 --json',
      'room-sync --key room:5678 --days 14 --json'
    ])
    // Why: refs are Orca's names for rooms; the connector must never be asked by ref or about another Work's room.
    for (const argv of connector.calls) {
      expect(argv.join(' ')).not.toMatch(/direct-2291|group-88123|group-999|room:999/)
    }
    expect(result).toMatchObject({
      ok: true,
      query: '인증서',
      matched: 1,
      truncated: false,
      rooms: [
        { ref: 'direct-2291', label: '김민수', kind: 'direct', coverage: coverage(40) },
        { ref: 'group-88123', kind: 'group', coverage: coverage(182) }
      ]
    })
    expect(result.ok && result.rooms.map((room) => room.sync.status)).toEqual(['synced', 'synced'])
    expect(result.ok && result.hits[0]).toMatchObject({
      room: 'group-88123',
      message: { id: '88201' },
      after: [{ id: '88202', mine: true }]
    })
  })

  it('catches up and searches only the room --room names', async () => {
    const { service, connector } = setup()
    connector.script('room-sync', { stdout: syncReport('buddy:1234') })
    connector.script('room-search', { stdout: searchReport('buddy:1234') })

    const result = await service.search({
      groupId: 'w1',
      query: '인증서',
      room: 'direct-2291',
      since: '2026-10-01',
      context: 2,
      limit: 5
    })

    expect(connector.commands()).toEqual([
      'room-sync --key buddy:1234 --days 14 --json',
      'room-search --keys buddy:1234 --query=인증서 --since 2026-10-01 --context 2 --limit 5 --json'
    ])
    expect(result.ok && result.rooms.map((room) => room.ref)).toEqual(['direct-2291'])
  })

  it('refuses a Work with no linked rooms, an unknown Work, and a folder group', async () => {
    const folderGroup = { ...workWithRooms('scan', [DIRECT]), parentPath: '/code' }
    const { service, connector } = setup([workWithRooms('empty', []), folderGroup])

    expect(await service.search({ groupId: 'empty', query: 'x' })).toMatchObject({
      ok: false,
      reason: 'room-not-linked',
      errorKind: 'no-linked-rooms'
    })
    expect(await service.search({ groupId: 'missing', query: 'x' })).toMatchObject({
      ok: false,
      reason: 'not-found'
    })
    expect(service.rooms('scan')).toMatchObject({ ok: false, reason: 'not-found' })
    expect(connector.calls).toEqual([])
  })

  it('searches, reads and loads the rooms of a completed Work like any other', async () => {
    const { service, connector } = setup([workWithRooms('done', [DIRECT], 'completed')])
    connector.script('room-sync', { stdout: syncReport('buddy:1234') })
    connector.script('room-search', { stdout: searchReport('buddy:1234') })
    connector.script('room-read', {
      stdout: {
        key: 'buddy:1234',
        coverage: coverage(40),
        messages: [],
        truncated: false,
        nextBefore: null
      }
    })

    expect(await service.search({ groupId: 'done', query: '인증서' })).toMatchObject({ ok: true })
    expect(
      await service.read({ groupId: 'done', room: 'direct-2291', mode: { before: '10' } })
    ).toMatchObject({ ok: true })
    expect(service.load({ groupId: 'done', room: 'direct-2291', days: 30 })).toMatchObject({
      ok: true
    })
    expect(service.rooms('done')).toMatchObject({
      ok: true,
      group: { status: 'completed' },
      rooms: [
        { ref: 'direct-2291', allowDirectSend: false, notify: 'mentions', notifyKeywords: [] }
      ]
    })
    // Why: E2 cleared the cache on completion, so the first catch-up fetches 14 days afresh.
    expect(connector.commands()[0]).toBe('room-sync --key buddy:1234 --days 14 --json')
  })

  it("lists each room's notice settings as they act, the default filled in", () => {
    const loud = linkedRoom('group-88123', 'room:5678', {
      allowDirectSend: true,
      notify: 'all',
      notifyKeywords: ['배포']
    })
    const { service } = setup([workWithRooms('w1', [DIRECT, loud])])

    expect(service.rooms('w1')).toMatchObject({
      ok: true,
      rooms: [
        { ref: 'direct-2291', allowDirectSend: false, notify: 'mentions', notifyKeywords: [] },
        { ref: 'group-88123', allowDirectSend: true, notify: 'all', notifyKeywords: ['배포'] }
      ]
    })
  })

  it('answers not-configured, as the intake hub does, when no connector is set', async () => {
    const { service } = setup(undefined, null)

    expect(await service.search({ groupId: 'w1', query: 'x' })).toMatchObject({
      ok: false,
      reason: 'not-configured',
      errorKind: 'not-configured'
    })
  })

  it('never hands a room linked through another connector to this one', async () => {
    const foreign = linkedRoom('direct-7', 'buddy:7', { connectorId: 'other-portal' })
    const { service, connector } = setup([workWithRooms('w1', [DIRECT, foreign])])
    connector.script('room-sync', { stdout: syncReport('buddy:1234') })
    connector.script('room-search', { stdout: searchReport('buddy:1234') })

    const search = await service.search({ groupId: 'w1', query: '인증서' })
    const read = await service.read({ groupId: 'w1', room: 'direct-7', mode: { before: '5' } })

    expect(connector.commands().join('\n')).not.toContain('buddy:7')
    expect(search.ok && search.rooms[1]).toMatchObject({
      ref: 'direct-7',
      coverage: null,
      sync: { status: 'skipped', reason: 'failed', errorKind: 'connector-mismatch' }
    })
    expect(read).toMatchObject({ ok: false, reason: 'failed', errorKind: 'connector-mismatch' })
  })
})

describe('WorkRoomService read and rooms', () => {
  it('catches the room up once, then reads it in the requested mode', async () => {
    const { service, connector } = setup()
    connector.script('room-sync', { stdout: syncReport('room:5678') })
    connector.script('room-read', {
      stdout: {
        key: 'room:5678',
        coverage: coverage(182),
        messages: [message(88199, '앞'), message(88200, '뒤')],
        truncated: true,
        nextBefore: 88199
      }
    })

    const result = await service.read({
      groupId: 'w1',
      room: 'group-88123',
      mode: { before: '88201', limit: 2 }
    })

    expect(connector.commands()).toEqual([
      'room-sync --key room:5678 --days 14 --json',
      'room-read --key room:5678 --before 88201 --limit 2 --json'
    ])
    expect(result).toMatchObject({
      ok: true,
      room: { ref: 'group-88123', coverage: coverage(182), sync: { status: 'synced' } },
      truncated: true,
      nextBefore: '88199'
    })
  })

  it('reports an --around message missing from the cache as not-found', async () => {
    const { service, connector } = setup()
    connector.script('room-sync', { stdout: syncReport('room:5678') })
    connector.script('room-read', {
      stdout: { error: { kind: 'not-found', message: '캐시에 메시지 5 가 없습니다' } },
      exitCode: 1
    })

    expect(
      await service.read({ groupId: 'w1', room: 'group-88123', mode: { around: '5' } })
    ).toMatchObject({ ok: false, reason: 'not-found', errorKind: 'not-found' })
  })

  it('lists the linked rooms without the connector, with the coverage this app last saw', async () => {
    const { service, connector } = setup()

    expect(service.rooms('w1')).toMatchObject({
      ok: true,
      group: { id: 'w1', status: 'in-progress' },
      rooms: [
        { ref: 'direct-2291', coverage: null, coverageSeenAt: null },
        { ref: 'group-88123', coverage: null, coverageSeenAt: null }
      ]
    })
    expect(connector.calls).toEqual([])

    connector.script('room-sync', { stdout: syncReport('buddy:1234', 41) })
    connector.script('room-search', { stdout: searchReport() })
    await service.search({ groupId: 'w1', query: '인증서' })
    const calls = connector.calls.length

    expect(service.rooms('w1')).toMatchObject({
      ok: true,
      rooms: [
        { ref: 'direct-2291', coverage: coverage(40), coverageSeenAt: 5000 },
        { ref: 'group-88123', coverage: coverage(182), coverageSeenAt: 5000 }
      ]
    })
    expect(connector.calls).toHaveLength(calls)
  })
})

describe('WorkRoomService.forget (E2)', () => {
  it('forgets each released room of this connector and only logs a failure', async () => {
    const { service, connector, logs } = setup()
    connector.script('room-forget', { stdout: { key: 'buddy:1234', removed: true } })

    await service.forget([
      { connectorId: 'portal-connector', fetchKey: 'buddy:1234' },
      { connectorId: 'other-portal', fetchKey: 'buddy:9' }
    ])

    expect(connector.commands()).toEqual(['room-forget --key buddy:1234 --json'])
    expect(logs).toEqual([expect.stringContaining('not the configured connector')])

    const failing = setup()
    failing.connector.script('room-forget', BUSY)
    await expect(
      failing.service.forget([{ connectorId: 'portal-connector', fetchKey: 'room:5678' }])
    ).resolves.toBeUndefined()
    expect(failing.logs).toEqual([expect.stringContaining('room-forget room:5678 failed (busy)')])
  })

  it('leaves the caches in place, with a log line, when no connector is set', async () => {
    const { service, connector, logs } = setup(undefined, null)

    await service.forget([{ connectorId: 'portal-connector', fetchKey: 'buddy:1234' }])

    expect(connector.calls).toEqual([])
    expect(logs).toEqual([expect.stringContaining('left 1 room cache(s) in place')])
  })
})
