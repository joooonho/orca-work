import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import {
  INTAKE_ALL_SOURCES_UNSUPPORTED_ERROR_KIND,
  type IntakeConnectorCallResult,
  type IntakeSourceView,
  type IntakeSourcesView
} from '../../shared/intake-hub-types'
import { createDefaultIntakeSettings } from '../../shared/intake-settings'
import type { IntakeSettings } from '../../shared/intake-types'
import { INTAKE_ROUND_CONNECTOR_WAIT_MS } from '../../shared/intake-timeouts'
import type { ProjectGroup } from '../../shared/types'
import type { WorkLinkedSource } from '../../shared/work-linked-sources'
import { WORK_GROUP_ROOM_WARNING } from '../../shared/work-room-links'
import type {
  WorkRoomLinkJob,
  WorkRoomLoadStart,
  WorkRoomResult
} from '../../shared/work-room-types'
import type { IntakeConnectorCallOptions } from '../intake/intake-portal-access'
import { createGrantHarness, paneKeyOf } from './work-room-grant-test-doubles'
import type { WorkRoomGrantService } from './work-room-grant-service'
import { WorkRoomLinker } from './work-room-links'
import { resolveWorkRoomScope } from './work-room-scope'
import { createGate, linkedRoom, workWithRooms } from './work-room-test-doubles'

const FAKE_CONNECTOR = fileURLToPath(
  new URL('../intake/__fixtures__/fake-portal-connector.mjs', import.meta.url)
)

function view(ref: string, label: string, overrides: Partial<IntakeSourceView> = {}) {
  const kind = ref.startsWith('group-') ? 'group' : 'direct'
  return {
    ref,
    label,
    kind,
    source: 'messenger',
    hasNew: false,
    fetchKey: `${kind === 'group' ? 'room' : 'buddy'}:${ref.split('-')[1]}`,
    latest: null,
    counts: { pending: 0, registered: 0, excluded: 0 },
    ...overrides
  } satisfies IntakeSourceView
}

const KIM = view('direct-2291', '김민수')
const PORTAL_TF = view('group-88123', '샘플 결제 포털 TF')
const PORTAL_OPS = view('group-77001', '샘플 결제 포털 운영')
const MAILBOX = view('mailbox', '받은편지함', { kind: 'mailbox', source: 'mail', fetchKey: null })
const LISTED = [KIM, PORTAL_TF, PORTAL_OPS, MAILBOX]
// Why: rooms past the connector's recent 40, which only `sources --all` lists (43).
const OLD_PROJECT = view('group-901', '작년 프로젝트방')
const OLD_REVIEW_A = view('group-902', '코드리뷰 A팀')
const OLD_REVIEW_B = view('group-903', '코드리뷰 B팀')
const OLD_ROOMS = [OLD_PROJECT, OLD_REVIEW_A, OLD_REVIEW_B]

function setup(
  options: {
    groups?: ProjectGroup[]
    listed?: IntakeConnectorCallResult<IntakeSourcesView>
    /** `sources --all`; by default every room the recent list has plus OLD_ROOMS. */
    allListed?: IntakeConnectorCallResult<IntakeSourcesView>
    connectorPath?: string | null
    grants?: Pick<WorkRoomGrantService, 'grantFromLink'>
  } = {}
) {
  const groups = options.groups ?? [workWithRooms('w1', [])]
  const settings: IntakeSettings = {
    ...createDefaultIntakeSettings(),
    connectorPath: options.connectorPath === undefined ? FAKE_CONNECTOR : options.connectorPath
  }
  const answer: IntakeConnectorCallResult<IntakeSourcesView> = options.listed ?? {
    ok: true,
    sources: LISTED,
    errors: []
  }
  let listing = Promise.resolve(answer)
  const listRooms = vi.fn((_options: IntakeConnectorCallOptions) => listing)
  const allAnswer: IntakeConnectorCallResult<IntakeSourcesView> = options.allListed ?? {
    ok: true,
    sources: [...LISTED, ...OLD_ROOMS],
    errors: [],
    complete: true
  }
  const listAllRooms = vi.fn((_options: IntakeConnectorCallOptions) => Promise.resolve(allAnswer))
  const saves: { groupId: string; refs: string[] }[] = []
  // Why: like `projectGroup.update`, the fake writes before its promise settles.
  const saveLinkedSources = vi.fn((groupId: string, linkedSources: WorkLinkedSource[]) => {
    saves.push({ groupId, refs: linkedSources.map((source) => source.ref) })
    const group = groups.find((entry) => entry.id === groupId)
    if (group) {
      group.linkedSources = linkedSources
    }
    return Promise.resolve(group ?? null)
  })
  const load = vi.fn(
    (request: {
      groupId: string
      room: string
      days: number
    }): WorkRoomResult<WorkRoomLoadStart> => ({
      ok: true,
      alreadyRunning: false,
      job: {
        id: `load-${request.room}`,
        groupId: request.groupId,
        room: { ref: request.room, label: '', kind: 'direct' },
        days: request.days,
        state: 'running',
        startedAt: 1
      }
    })
  )
  let nextJob = 0
  const linker = new WorkRoomLinker({
    store: { getIntakeSettings: () => settings, getProjectGroups: () => groups },
    intake: { sources: listRooms, allSources: listAllRooms },
    ops: { setWorkLinkedSources: saveLinkedSources },
    rooms: { load },
    grants: options.grants,
    now: () => 4242,
    createJobId: () => `link-${++nextJob}`
  })
  const holdListing = () => {
    const gate = createGate()
    listing = gate.promise.then(() => answer)
    return gate
  }
  return { linker, groups, listRooms, listAllRooms, saveLinkedSources, saves, load, holdListing }
}

async function finished(
  linker: WorkRoomLinker,
  started: WorkRoomResult<{ job: WorkRoomLinkJob }>
): Promise<WorkRoomLinkJob> {
  if (!started.ok) {
    throw new Error(`refused: ${started.message}`)
  }
  let job = started.job
  await vi.waitFor(() => {
    const status = linker.linkStatus(started.job.id)
    if (!status.ok || status.job.state === 'running') {
      throw new Error('still running')
    }
    job = status.job
  })
  return job
}

describe('WorkRoomLinker.link', () => {
  it('links the one room a query names, then starts its 14-day load', async () => {
    const { linker, groups, saves, load, listRooms } = setup()

    const job = await finished(linker, linker.link({ groupId: 'w1', query: ' 김민수 ' }))

    expect(job).toMatchObject({
      state: 'done',
      target: { query: ' 김민수 ' },
      result: {
        group: { id: 'w1', name: 'Work w1', status: 'in-progress' },
        room: { ref: 'direct-2291', label: '김민수', kind: 'direct' },
        alreadyLinked: false,
        linkedCount: 1,
        load: { jobId: 'load-direct-2291', days: 14, alreadyRunning: false },
        warnings: []
      }
    })
    expect(saves).toEqual([{ groupId: 'w1', refs: ['direct-2291'] }])
    expect(groups[0].linkedSources?.[0]).toEqual({
      connectorId: 'portal-connector',
      source: 'messenger',
      kind: 'direct',
      ref: 'direct-2291',
      label: '김민수',
      fetchKey: 'buddy:2291',
      allowDirectSend: false,
      linkedAt: 4242
    })
    expect(load).toHaveBeenCalledWith({ groupId: 'w1', room: 'direct-2291', days: 14 })
    // Why: the hub's own wait, so a link queues behind a hub command instead of failing as busy.
    expect(listRooms).toHaveBeenCalledWith({ waitMs: INTAKE_ROUND_CONNECTOR_WAIT_MS })
  })

  it("warns about a group room in the Work screen's own words", async () => {
    const { linker } = setup()

    const job = await finished(linker, linker.link({ groupId: 'w1', room: 'group-88123' }))

    expect(job.result?.warnings).toEqual([
      { kind: 'group-room', room: 'group-88123', message: WORK_GROUP_ROOM_WARNING }
    ])
    const ko = JSON.parse(
      readFileSync(
        fileURLToPath(new URL('../../renderer/src/i18n/locales/ko.json', import.meta.url)),
        'utf8'
      )
    )
    expect(WORK_GROUP_ROOM_WARNING).toBe(
      ko.auto.components.sidebar.WorkMessengerRoomsField.groupWarning
    )
  })

  it('adds to the list the Store holds when the link is saved, keeping a room the screen linked meanwhile', async () => {
    const screenRoom = linkedRoom('direct-1', 'buddy:1')
    const { linker, groups, holdListing } = setup()
    const gate = holdListing()

    const started = linker.link({ groupId: 'w1', query: '샘플 결제 포털 TF' })
    groups[0].linkedSources = [screenRoom]
    gate.release()
    const job = await finished(linker, started)

    expect(job.result?.linkedCount).toBe(2)
    expect(groups[0].linkedSources?.map((source) => source.ref)).toEqual([
      'direct-1',
      'group-88123'
    ])
  })

  it('answers alreadyLinked without saving, loading, or asking the connector', async () => {
    const linked = linkedRoom('direct-2291', 'buddy:2291', { label: '김민수' })
    const { linker, listRooms, saveLinkedSources, load } = setup({
      groups: [workWithRooms('w1', [linked])]
    })

    const byRef = linker.link({ groupId: 'w1', room: 'direct-2291' })
    expect(byRef).toMatchObject({
      ok: true,
      job: { state: 'done', result: { alreadyLinked: true, linkedCount: 1, load: null } }
    })
    expect(listRooms).not.toHaveBeenCalled()

    const byName = await finished(linker, linker.link({ groupId: 'w1', query: '김민수' }))
    expect(byName.result).toMatchObject({ alreadyLinked: true, warnings: [] })
    expect(saveLinkedSources).not.toHaveBeenCalled()
    expect(load).not.toHaveBeenCalled()
  })

  it('refuses a 31st room, at once and when the Work fills up while the rooms are listed', async () => {
    const thirty = Array.from({ length: 30 }, (_, index) =>
      linkedRoom(`direct-${index}`, `buddy:${index}`)
    )
    const full = setup({ groups: [workWithRooms('w1', thirty)] })
    expect(full.linker.link({ groupId: 'w1', query: '김민수' })).toMatchObject({
      ok: false,
      reason: 'limit-reached',
      errorKind: 'linked-rooms-full'
    })
    expect(full.listRooms).not.toHaveBeenCalled()

    const filling = setup({ groups: [workWithRooms('w1', thirty.slice(1))] })
    const gate = filling.holdListing()
    const started = filling.linker.link({ groupId: 'w1', query: '김민수' })
    filling.groups[0].linkedSources = thirty
    gate.release()
    const job = await finished(filling.linker, started)
    expect(job).toMatchObject({ state: 'failed', failure: { reason: 'limit-reached' } })
    expect(filling.saveLinkedSources).not.toHaveBeenCalled()
  })

  it('never links a mailbox or a room without a storable key', async () => {
    const broken = view('notice-5', '공지', { kind: 'notice', fetchKey: 'bad key' })
    const { linker, saveLinkedSources } = setup({
      listed: { ok: true, sources: [...LISTED, broken], errors: [] }
    })

    for (const [request, errorKind] of [
      [{ query: '받은편지함' }, 'mailbox'],
      [{ room: 'mailbox' }, 'mailbox'],
      [{ room: 'notice-5' }, 'invalid-room']
    ] as const) {
      const job = await finished(linker, linker.link({ groupId: 'w1', ...request }))
      expect(job).toMatchObject({ state: 'failed', failure: { reason: 'not-linkable', errorKind } })
    }
    expect(saveLinkedSources).not.toHaveBeenCalled()
  })

  it('matches names only: none fails, several list candidates, an exact name wins', async () => {
    const already = linkedRoom('group-77001', 'room:77001')
    const { linker, saveLinkedSources } = setup({ groups: [workWithRooms('w1', [already])] })

    const none = await finished(linker, linker.link({ groupId: 'w1', query: 'direct-2291' }))
    expect(none).toMatchObject({
      state: 'failed',
      failure: { reason: 'not-found', errorKind: 'room-not-found' }
    })

    const several = await finished(linker, linker.link({ groupId: 'w1', query: '샘플 결제 포털' }))
    expect(several).toMatchObject({
      state: 'failed',
      failure: {
        reason: 'ambiguous',
        errorKind: 'several-rooms-match',
        candidates: [
          { ref: 'group-88123', label: '샘플 결제 포털 TF', kind: 'group', linked: false },
          { ref: 'group-77001', label: '샘플 결제 포털 운영', kind: 'group', linked: true }
        ]
      }
    })
    expect(saveLinkedSources).not.toHaveBeenCalled()

    const exact = await finished(
      linker,
      linker.link({ groupId: 'w1', query: '샘플 결제  포털 tf' })
    )
    expect(exact.result?.room.ref).toBe('group-88123')
  })

  it('reports a missing ref, a failed listing, and a refused Work without saving', async () => {
    const { linker, saveLinkedSources } = setup()
    const missing = await finished(linker, linker.link({ groupId: 'w1', room: 'direct-404' }))
    expect(missing.failure).toMatchObject({ reason: 'not-found', errorKind: 'room-not-found' })

    const loggedOut = setup({
      listed: { ok: false, reason: 'auth-required', errorKind: 'x', message: 'm', exitCode: 10 }
    })
    const auth = await finished(
      loggedOut.linker,
      loggedOut.linker.link({ groupId: 'w1', query: 'a' })
    )
    expect(auth.failure).toMatchObject({ reason: 'auth-required' })
    expect(auth.failure?.message).toContain('연동 허브')

    expect(linker.link({ groupId: 'nope', query: 'a' })).toMatchObject({ reason: 'not-found' })
    expect(setup({ connectorPath: null }).linker.link({ groupId: 'w1', query: 'a' })).toMatchObject(
      { reason: 'not-configured' }
    )
    expect(linker.linkStatus('link-404')).toMatchObject({ reason: 'not-found' })
    expect(saveLinkedSources).not.toHaveBeenCalled()
  })

  it('keeps the link saved when its load cannot start, and links a completed Work like the edit screen', async () => {
    const { linker, groups, load } = setup({ groups: [workWithRooms('w1', [], 'completed')] })
    load.mockReturnValueOnce({
      ok: false,
      reason: 'failed',
      errorKind: 'connector-mismatch',
      message: 'other connector'
    })
    load.mockImplementationOnce(() => {
      throw new Error('boom')
    })

    const first = await finished(linker, linker.link({ groupId: 'w1', room: 'direct-2291' }))
    const second = await finished(linker, linker.link({ groupId: 'w1', room: 'group-88123' }))

    expect(first.result).toMatchObject({
      group: { status: 'completed' },
      load: null,
      loadFailure: { errorKind: 'connector-mismatch' }
    })
    expect(second.result).toMatchObject({ load: null, loadFailure: { errorKind: 'internal' } })
    expect(groups[0].linkedSources?.map((source) => source.ref)).toEqual([
      'direct-2291',
      'group-88123'
    ])
  })
})

describe('WorkRoomLinker.link past the recent rooms (43)', () => {
  it('never lists every room when the recent list decides: one match, several, or an unlinkable one', async () => {
    const { linker, listAllRooms } = setup()

    const one = await finished(linker, linker.link({ groupId: 'w1', query: '김민수' }))
    const several = await finished(linker, linker.link({ groupId: 'w1', query: '샘플 결제 포털' }))
    const byRef = await finished(linker, linker.link({ groupId: 'w1', room: 'group-77001' }))
    const mailbox = await finished(linker, linker.link({ groupId: 'w1', query: '받은편지함' }))

    expect(one.state).toBe('done')
    expect(several.failure).toMatchObject({ reason: 'ambiguous', candidates: [{}, {}] })
    expect(byRef.state).toBe('done')
    expect(mailbox.failure).toMatchObject({ reason: 'not-linkable', errorKind: 'mailbox' })
    expect(listAllRooms).not.toHaveBeenCalled()
  })

  it('links a room only every room has, by name or by ref, with its key and 14-day load', async () => {
    const { linker, groups, listRooms, listAllRooms, load } = setup()

    const byName = await finished(linker, linker.link({ groupId: 'w1', query: '작년 프로젝트' }))
    const byRef = await finished(linker, linker.link({ groupId: 'w1', room: 'group-902' }))

    expect(byName).toMatchObject({
      state: 'done',
      result: { room: { ref: 'group-901', label: '작년 프로젝트방' }, alreadyLinked: false }
    })
    expect(byRef.result?.room.ref).toBe('group-902')
    expect(groups[0].linkedSources?.map((source) => [source.ref, source.fetchKey])).toEqual([
      ['group-901', 'room:901'],
      ['group-902', 'room:902']
    ])
    expect(load).toHaveBeenCalledWith({ groupId: 'w1', room: 'group-901', days: 14 })
    expect(listRooms).toHaveBeenCalledTimes(2)
    expect(listAllRooms).toHaveBeenCalledTimes(2)
    expect(listAllRooms).toHaveBeenCalledWith({ waitMs: INTAKE_ROUND_CONNECTOR_WAIT_MS })
  })

  it('lists the candidates when several of every room match, and links nothing', async () => {
    const { linker, saveLinkedSources } = setup()

    const job = await finished(linker, linker.link({ groupId: 'w1', query: '코드리뷰' }))

    expect(job.failure).toMatchObject({
      reason: 'ambiguous',
      errorKind: 'several-rooms-match',
      candidates: [
        { ref: 'group-902', label: '코드리뷰 A팀', linked: false },
        { ref: 'group-903', label: '코드리뷰 B팀', linked: false }
      ]
    })
    expect(saveLinkedSources).not.toHaveBeenCalled()
  })

  it('says how many rooms it checked when none matches, and when the list stopped short', async () => {
    const whole = setup()
    const none = await finished(
      whole.linker,
      whole.linker.link({ groupId: 'w1', query: '없는 방' })
    )
    expect(none.failure).toMatchObject({ reason: 'not-found', errorKind: 'room-not-found' })
    expect(none.failure?.message).toContain('among all 6 rooms the connector lists')
    expect(none.failure?.message).not.toContain('page limit')

    const cut = setup({
      allListed: { ok: true, sources: [...LISTED, ...OLD_ROOMS], errors: [], complete: false }
    })
    const partial = await finished(
      cut.linker,
      cut.linker.link({ groupId: 'w1', room: 'direct-404' })
    )
    expect(partial.failure).toMatchObject({ reason: 'not-found', errorKind: 'room-not-found' })
    expect(partial.failure?.message).toContain('No room direct-404 is among all 6 rooms')
    expect(partial.failure?.message).toContain('stopped at its page limit')
    expect(whole.saveLinkedSources).not.toHaveBeenCalled()
  })

  it('keeps the not-found answer and names an outdated connector that cannot list every room', async () => {
    const { linker, saveLinkedSources } = setup({
      allListed: {
        ok: false,
        reason: 'failed',
        errorKind: INTAKE_ALL_SOURCES_UNSUPPORTED_ERROR_KIND,
        message: 'the connector is too old to list every room',
        exitCode: 2
      }
    })

    const job = await finished(linker, linker.link({ groupId: 'w1', query: '작년 프로젝트' }))

    expect(job.failure).toMatchObject({ reason: 'not-found', errorKind: 'room-not-found' })
    expect(job.failure?.message).toContain("is in the connector's list of recent rooms")
    expect(job.failure?.message).toContain('too old to list every room')
    expect(saveLinkedSources).not.toHaveBeenCalled()
  })

  it('passes on why every room could not be listed, so a busy connector can be retried', async () => {
    const { linker } = setup({
      allListed: {
        ok: false,
        reason: 'busy',
        errorKind: 'busy',
        message: 'another connector command is still running',
        exitCode: null
      }
    })

    const job = await finished(linker, linker.link({ groupId: 'w1', room: 'group-901' }))

    expect(job.failure).toMatchObject({ reason: 'busy', errorKind: 'busy' })
    expect(job.failure?.message).toContain('No room group-901')
    expect(job.failure?.message).toContain('another connector command is still running')
  })
})

describe('WorkRoomLinker.unlink', () => {
  it('removes one room, says whether its cache is released, and answers alreadyUnlinked', async () => {
    const direct = linkedRoom('direct-2291', 'buddy:2291', { label: '김민수' })
    const group = linkedRoom('group-88123', 'room:88123')
    const { linker, groups, saves } = setup({
      groups: [workWithRooms('w1', [direct, group]), workWithRooms('w2', [group])]
    })

    expect(await linker.unlink({ groupId: 'w1', room: 'direct-2291' })).toMatchObject({
      ok: true,
      room: { ref: 'direct-2291', label: '김민수', kind: 'direct' },
      alreadyUnlinked: false,
      linkedCount: 1,
      cacheReleased: true
    })
    expect(await linker.unlink({ groupId: 'w1', room: 'group-88123' })).toMatchObject({
      cacheReleased: false
    })
    expect(await linker.unlink({ groupId: 'w1', room: 'group-88123' })).toMatchObject({
      ok: true,
      room: { ref: 'group-88123' },
      alreadyUnlinked: true,
      linkedCount: 0
    })
    expect(saves).toEqual([
      { groupId: 'w1', refs: ['group-88123'] },
      { groupId: 'w1', refs: [] }
    ])
    expect(groups[1].linkedSources).toEqual([group])
    expect(await linker.unlink({ groupId: 'nope', room: 'direct-1' })).toMatchObject({
      reason: 'not-found'
    })
  })
})

describe('room-not-linked guidance', () => {
  it('names both screen paths and, when the user asks, room-link', () => {
    const refused = resolveWorkRoomScope([workWithRooms('w1', [])], { groupId: 'w1' })

    expect(refused).toMatchObject({ ok: false, reason: 'room-not-linked' })
    const message = 'message' in refused ? refused.message : ''
    expect(message).toContain("the Work's edit form")
    expect(message).toContain('[Link this room to a Work] in the intake hub')
    expect(message).toContain('tells you to run `orca work room-link`')
  })
})

describe('WorkRoomLinker.link grants (36)', () => {
  function withGrants(rooms: WorkLinkedSource[] = []) {
    const groups = [workWithRooms('w1', rooms)]
    const harness = createGrantHarness(groups)
    harness.probe.start(paneKeyOf(1), 'term_pm', { sessionId: 'sess-pm' })
    return { ...setup({ groups, grants: harness.service }), harness }
  }

  it('gives the linking terminal a read grant when the CLI names it', async () => {
    const { linker, harness } = withGrants()

    const job = await finished(
      linker,
      linker.link({ groupId: 'w1', room: 'direct-2291', callerPaneKey: paneKeyOf(1) })
    )

    expect(job.result?.grant).toMatchObject({
      level: 'read',
      origin: 'link',
      paneKey: paneKeyOf(1),
      handle: 'term_pm',
      state: 'live'
    })
    expect(harness.grants()).toEqual([
      expect.objectContaining({
        workId: 'w1',
        roomRef: 'direct-2291',
        receiver: expect.objectContaining({ paneKey: paneKeyOf(1), agentSessionId: 'sess-pm' })
      })
    ])
  })

  it('grants nobody for a link made on the screen', async () => {
    const { linker, harness } = withGrants()

    const job = await finished(linker, linker.link({ groupId: 'w1', room: 'direct-2291' }))

    expect(job.state).toBe('done')
    expect(job.result?.grant).toBeNull()
    expect(harness.grants()).toEqual([])
  })

  it('grants nobody when ORCA_PANE_KEY names no running terminal', async () => {
    const { linker, harness } = withGrants()

    const job = await finished(
      linker,
      linker.link({ groupId: 'w1', room: 'direct-2291', callerPaneKey: paneKeyOf(9) })
    )

    expect(job.result?.grant).toBeNull()
    expect(harness.grants()).toEqual([])
  })

  it('lets an agent start hearing about a room linked before, without saving it again', async () => {
    const { linker, harness, saves } = withGrants([linkedRoom('direct-2291', 'buddy:2291')])

    const job = await finished(
      linker,
      linker.link({ groupId: 'w1', room: 'direct-2291', callerPaneKey: paneKeyOf(1) })
    )

    expect(job.result).toMatchObject({ alreadyLinked: true, grant: { level: 'read' } })
    expect(saves).toEqual([])
    expect(harness.grants()).toHaveLength(1)
  })
})
