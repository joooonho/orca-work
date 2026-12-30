import { describe, expect, it, vi } from 'vitest'
import { fileURLToPath } from 'node:url'
import { createDefaultIntakeSettings } from '../../shared/intake-settings'
import type { ProjectGroup } from '../../shared/types'
import { IntakeService } from '../intake/intake-service'
import { createMemoryIntake, readIntakeFixture } from '../intake/intake-test-doubles'
import { WorkRoomService } from './work-room-service'
import {
  AUTH_REQUIRED,
  BUSY,
  coverage,
  createFakeRoomConnector,
  createGate,
  linkedRoom,
  syncReport,
  workWithRooms
} from './work-room-test-doubles'

const FAKE_CONNECTOR = fileURLToPath(
  new URL('../intake/__fixtures__/fake-portal-connector.mjs', import.meta.url)
)

const DIRECT = linkedRoom('direct-2291', 'buddy:1234', { label: '김민수' })
const GROUP = linkedRoom('group-88123', 'room:5678', { label: '샘플 결제 포털 TF' })

const EMPTY_SEARCH = {
  query: '인증서',
  hits: [],
  matched: 0,
  truncated: false,
  coverage: { 'buddy:1234': coverage(40), 'room:5678': coverage(182) }
}

function setup(options: { budgetMs?: number; groups?: ProjectGroup[] } = {}) {
  const groups = options.groups ?? [workWithRooms('w1', [DIRECT, GROUP])]
  const connector = createFakeRoomConnector()
  connector.script('room-search', { stdout: EMPTY_SEARCH })
  const settings = { ...createDefaultIntakeSettings(), connectorPath: FAKE_CONNECTOR }
  const sleeps: number[] = []
  let jobs = 0
  const service = new WorkRoomService({
    store: { getIntakeSettings: () => settings, getProjectGroups: () => groups },
    runConnector: connector.runner,
    now: () => 7000,
    sleep: async (ms) => {
      sleeps.push(ms)
    },
    catchUpBudgetMs: options.budgetMs ?? 5000,
    createJobId: () => `job-${(jobs += 1)}`,
    log: () => {}
  })
  const syncs = () => connector.commands().filter((line) => line.startsWith('room-sync'))
  return { service, connector, sleeps, syncs }
}

describe('catching rooms up before a search or read', () => {
  it('searches the cache it has when the room is busy, and says the catch-up was skipped', async () => {
    const { service, connector, syncs } = setup()
    connector.script('room-sync', BUSY)

    const result = await service.search({ groupId: 'w1', query: '인증서' })

    expect(result.ok && result.rooms[0].sync).toEqual({
      status: 'skipped',
      reason: 'busy',
      errorKind: 'busy',
      message: '같은 방의 room-sync(pid 4242)가 돌고 있습니다'
    })
    expect(result.ok && result.rooms[0].coverage).toEqual(coverage(40))
    // Why: busy means another sync of the room is already catching it up; a retry would only collide again.
    expect(syncs()).toHaveLength(2)
    expect(connector.commands().at(-1)).toContain('room-search')
  })

  it('calls room-sync once more after auth-required, since the hub may be rewriting the cookie file', async () => {
    const { service, connector, sleeps, syncs } = setup()
    connector.script('room-sync', AUTH_REQUIRED, { stdout: syncReport('buddy:1234') })

    const result = await service.search({ groupId: 'w1', query: '인증서', room: 'direct-2291' })

    expect(syncs()).toEqual([
      'room-sync --key buddy:1234 --days 14 --json',
      'room-sync --key buddy:1234 --days 14 --json'
    ])
    expect(sleeps).toEqual([500])
    expect(result.ok && result.rooms[0].sync).toMatchObject({ status: 'synced' })
  })

  it('stops after the second auth-required and tells the PM to log in again in the intake hub', async () => {
    const { service, connector, syncs } = setup()
    connector.script('room-sync', AUTH_REQUIRED)

    const result = await service.search({ groupId: 'w1', query: '인증서', room: 'direct-2291' })

    expect(syncs()).toHaveLength(2)
    expect(result.ok && result.rooms[0].sync).toMatchObject({
      status: 'skipped',
      reason: 'auth-required',
      message: expect.stringContaining('연동 허브')
    })
    expect(connector.commands().at(-1)).toContain('room-search')
  })

  it('stops waiting at the budget, searches the cache, and lets the next search join the same catch-up', async () => {
    const { service, connector, syncs } = setup({ budgetMs: 20 })
    const gate = createGate()
    connector.script('room-sync', { gate, next: { stdout: syncReport('buddy:1234') } })

    const first = await service.search({ groupId: 'w1', query: '인증서', room: 'direct-2291' })
    const second = await service.search({ groupId: 'w1', query: '인증서', room: 'direct-2291' })

    for (const result of [first, second]) {
      expect(result.ok && result.rooms[0].sync).toMatchObject({
        status: 'skipped',
        reason: 'budget'
      })
    }
    expect(syncs()).toHaveLength(1)
    expect(connector.commands().filter((line) => line.startsWith('room-search'))).toHaveLength(2)

    gate.release()
    await vi.waitFor(async () => {
      const third = await service.search({ groupId: 'w1', query: '인증서', room: 'direct-2291' })
      expect(third.ok && third.rooms[0].sync).toMatchObject({ status: 'synced' })
    })
  })

  it('catches different rooms up at the same time', async () => {
    const { service, connector, syncs } = setup()
    const gate = createGate()
    connector.script('room-sync', { gate, next: { stdout: syncReport('buddy:1234') } })

    const searching = service.search({ groupId: 'w1', query: '인증서' })

    await vi.waitFor(() => expect(syncs()).toHaveLength(2))
    expect(connector.commands().some((line) => line.startsWith('room-search'))).toBe(false)
    gate.release()
    const result = await searching
    expect(result.ok && result.rooms.map((room) => room.sync.status)).toEqual(['synced', 'synced'])
  })
})

describe('room-load jobs', () => {
  it('returns a running job at once and reports the result when polled', async () => {
    const { service, connector, syncs } = setup()
    const gate = createGate()
    const loaded = {
      ...syncReport('room:5678', 494),
      coverage: coverage(494, { from: '2026-07-14T10:00:00+09:00' }),
      added: { newer: 0, older: 312 },
      durationMs: 13300
    }
    connector.script('room-sync', { gate, next: { stdout: loaded } })

    const started = service.load({ groupId: 'w1', room: 'group-88123', days: 30 })

    expect(started).toEqual({
      ok: true,
      alreadyRunning: false,
      job: {
        id: 'job-1',
        groupId: 'w1',
        room: { ref: 'group-88123', label: '샘플 결제 포털 TF', kind: 'group' },
        days: 30,
        state: 'running',
        startedAt: 7000
      }
    })
    await vi.waitFor(() => expect(syncs()).toEqual(['room-sync --key room:5678 --days 30 --json']))
    expect(service.loadStatus('job-1')).toMatchObject({ ok: true, job: { state: 'running' } })
    expect(service.load({ groupId: 'w1', room: 'group-88123', days: 90 })).toMatchObject({
      ok: true,
      alreadyRunning: true,
      job: { id: 'job-1', days: 30 }
    })

    // Why: a search during the load must not queue a catch-up behind a load that may take minutes.
    const search = await service.search({ groupId: 'w1', query: '인증서', room: 'group-88123' })
    expect(search.ok && search.rooms[0].sync).toMatchObject({
      status: 'skipped',
      reason: 'busy',
      errorKind: 'room-load-running'
    })
    expect(syncs()).toHaveLength(1)

    gate.release()
    await vi.waitFor(() =>
      expect(service.loadStatus('job-1')).toMatchObject({ ok: true, job: { state: 'done' } })
    )
    expect(service.loadStatus('job-1')).toMatchObject({
      job: {
        finishedAt: 7000,
        result: { coverage: loaded.coverage, added: { newer: 0, older: 312 }, durationMs: 13300 }
      }
    })
    expect(service.rooms('w1')).toMatchObject({
      ok: true,
      rooms: [{ coverage: null }, { coverage: loaded.coverage }]
    })
  })

  it('fails the job with the login hint when the session stays expired', async () => {
    const { service, connector, syncs } = setup()
    connector.script('room-sync', AUTH_REQUIRED)

    const started = service.load({ groupId: 'w1', room: 'direct-2291', days: 30 })
    const jobId = started.ok ? started.job.id : ''

    await vi.waitFor(() =>
      expect(service.loadStatus(jobId)).toMatchObject({ ok: true, job: { state: 'failed' } })
    )
    expect(service.loadStatus(jobId)).toMatchObject({
      job: { failure: { reason: 'auth-required', message: expect.stringContaining('연동 허브') } }
    })
    expect(syncs()).toHaveLength(2)
  })

  it('reports an unknown job as not-found', () => {
    expect(setup().service.loadStatus('nope')).toMatchObject({ ok: false, reason: 'not-found' })
  })
})

describe('room commands and the intake round', () => {
  it('runs a search while a round holds the connector, where a hub command is refused', async () => {
    const connector = createFakeRoomConnector()
    const pull = createGate()
    connector.script('pull', {
      gate: pull,
      next: { stdout: JSON.parse(readIntakeFixture('pull-partial.json')), exitCode: 20 }
    })
    connector.script('ack', { stdout: JSON.parse(readIntakeFixture('ack-advanced.json')) })
    connector.script('room-sync', { stdout: syncReport('buddy:1234') })
    connector.script('room-search', { stdout: EMPTY_SEARCH })
    const memory = createMemoryIntake({ connectorPath: FAKE_CONNECTOR })
    memory.groups.push(workWithRooms('w1', [DIRECT]))
    const intake = new IntakeService({ store: memory, ops: memory, runConnector: connector.runner })

    intake.runNow()
    await vi.waitFor(() => expect(connector.commands()).toContain('pull --json'))

    expect(await intake.sources({ waitMs: 0, timeoutMs: 1000 })).toMatchObject({
      ok: false,
      errorKind: 'round-running'
    })
    const result = await intake.workRooms.search({ groupId: 'w1', query: '인증서' })
    expect(result).toMatchObject({ ok: true, rooms: [{ sync: { status: 'synced' } }] })
    expect(connector.commands()).toContain('room-sync --key buddy:1234 --days 14 --json')
    expect(intake.getRunningRound()).not.toBeNull()

    pull.release()
    await intake.waitForRunningRound()
  })
})
