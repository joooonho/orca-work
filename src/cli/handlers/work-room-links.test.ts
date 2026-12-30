import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WORK_GROUP_ROOM_WARNING } from '../../shared/work-room-links'
import type { RuntimeClient } from '../runtime-client'
import { WORK_GROUP_ID_ENV } from './work-group-resolution'
import { WORK_ROOM_LINK_HANDLERS } from './work-room-links'

type Answer = (params: Record<string, unknown>) => unknown

function clientWith(answers: Record<string, Answer | Answer[]>) {
  const queues = new Map(
    Object.entries(answers).map(([method, answer]) => [method, [answer].flat()])
  )
  const call = vi.fn(async (method: string, params?: unknown) => {
    const queue = queues.get(method)
    if (!queue) {
      throw new Error(`unexpected method ${method}`)
    }
    const answer = queue.length > 1 ? queue.shift()! : queue[0]
    return {
      id: 'r',
      ok: true,
      result: answer((params ?? {}) as Record<string, unknown>),
      _meta: {}
    }
  })
  return { client: { call, isRemote: false } as unknown as RuntimeClient, call }
}

async function run(
  command: string,
  flags: Record<string, string | boolean>,
  client: RuntimeClient,
  json = false
): Promise<string> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    await WORK_ROOM_LINK_HANDLERS[command]({
      flags: new Map(Object.entries(flags)),
      client,
      cwd: '/elsewhere',
      json,
      rawArgs: []
    })
    return log.mock.calls.map((entry) => String(entry[0])).join('\n')
  } finally {
    log.mockRestore()
  }
}

const GROUP = { id: 'w-env', name: '인증서', status: 'in-progress' }
const RUNNING = {
  id: 'link-1',
  groupId: 'w-env',
  target: { query: '샘플 결제 포털' },
  state: 'running',
  startedAt: 1
}
const LINKED_VIEW = {
  group: GROUP,
  room: { ref: 'group-88123', label: '샘플 결제 포털 TF', kind: 'group' },
  alreadyLinked: false,
  linkedCount: 2,
  load: { jobId: 'load-1', days: 14, alreadyRunning: false },
  warnings: [{ kind: 'group-room', room: 'group-88123', message: WORK_GROUP_ROOM_WARNING }]
}
const AMBIGUOUS = {
  reason: 'ambiguous',
  errorKind: 'several-rooms-match',
  message: '2 rooms match "샘플 결제 포털"; nothing was linked.',
  candidates: [
    { ref: 'group-88123', label: '샘플 결제 포털 TF', kind: 'group', linked: false },
    { ref: 'direct-2291', label: '샘플 결제 포털 김민수', kind: 'direct', linked: true }
  ]
}

describe('orca work room-link', () => {
  beforeEach(() => {
    vi.stubEnv(WORK_GROUP_ID_ENV, 'w-env')
    vi.stubEnv('ORCA_PANE_KEY', '')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.useRealTimers()
    process.exitCode = undefined
  })

  it('takes exactly one of --room and --query before calling the app', async () => {
    const { client, call } = clientWith({})

    const refused: Record<string, string | boolean>[] = [
      {},
      { room: 'group-88123', query: 'TF' },
      { room: true, query: 'TF' },
      { group: 'w1' }
    ]
    for (const flags of refused) {
      await expect(run('work room-link', flags, client)).rejects.toThrow(
        'Pass exactly one of --room <ref> or --query <room name>'
      )
    }
    await expect(run('work room-link', { room: true }, client)).rejects.toThrow(
      'Missing required --room'
    )
    expect(call).not.toHaveBeenCalled()
  })

  it('polls the link job and prints the room, the warning, and the load', async () => {
    vi.useFakeTimers()
    const { client, call } = clientWith({
      'work.roomLink': () => ({ ok: true, job: RUNNING }),
      'work.roomLinkStatus': [
        () => ({ ok: true, job: RUNNING }),
        () => ({ ok: true, job: { ...RUNNING, state: 'done', result: LINKED_VIEW } })
      ]
    })

    const running = run('work room-link', { query: '샘플 결제 포털' }, client)
    await vi.advanceTimersByTimeAsync(4000)
    const output = await running

    expect(call.mock.calls).toEqual([
      ['work.roomLink', { groupId: 'w-env', query: '샘플 결제 포털' }],
      ['work.roomLinkStatus', { jobId: 'link-1' }],
      ['work.roomLinkStatus', { jobId: 'link-1' }]
    ])
    expect(output).toBe(
      [
        'Linked 샘플 결제 포털 TF (group, room=group-88123) to Work "인증서" (w-env): 2 rooms linked.',
        `Warning (tell the user as is): ${WORK_GROUP_ROOM_WARNING}`,
        'Fetching its last 14 days in the app: job load-1. Wait for it: orca work room-load --room group-88123 --days 14 --wait',
        'Search it: orca work room-search --query <words> --room group-88123'
      ].join('\n')
    )
    expect(process.exitCode).toBeUndefined()
  })

  it('sends the calling terminal so the server can grant it the room (36)', async () => {
    vi.stubEnv('ORCA_PANE_KEY', 'tab1:pane')
    const grant = { level: 'read', origin: 'link', handle: 'term_pm', paneKey: 'tab1:pane' }
    const done = { ...RUNNING, state: 'done', result: { ...LINKED_VIEW, warnings: [], grant } }
    const { client, call } = clientWith({ 'work.roomLink': () => ({ ok: true, job: done }) })

    const out = await run('work room-link', { room: 'group-88123', group: 'w1' }, client)

    expect(call).toHaveBeenCalledWith('work.roomLink', {
      groupId: 'w1',
      room: 'group-88123',
      callerPaneKey: 'tab1:pane'
    })
    expect(out).toContain('New messages in this room now reach this terminal (term_pm, read)')
  })

  it('says nobody hears about a room linked outside an Orca terminal', async () => {
    const done = {
      ...RUNNING,
      state: 'done',
      result: { ...LINKED_VIEW, warnings: [], grant: null }
    }
    const { client } = clientWith({ 'work.roomLink': () => ({ ok: true, job: done }) })

    const out = await run('work room-link', { room: 'group-88123', group: 'w1' }, client)

    expect(out).toContain('No agent hears about this room in real time')
  })

  it('prints the finished job flat under --json, so alreadyLinked and warnings[] sit at the top', async () => {
    const done = { ...RUNNING, state: 'done', result: { ...LINKED_VIEW, warnings: [] } }
    const { client, call } = clientWith({
      'work.roomLink': () => ({
        ok: true,
        job: { ...done, result: { ...done.result, alreadyLinked: true, load: null } }
      })
    })

    const json = JSON.parse(
      await run('work room-link', { room: 'group-88123', group: 'w1' }, client, true)
    ) as { result: Record<string, unknown> }

    expect(call).toHaveBeenCalledWith('work.roomLink', { groupId: 'w1', room: 'group-88123' })
    expect(json.result).toEqual({
      ok: true,
      jobId: 'link-1',
      ...LINKED_VIEW,
      alreadyLinked: true,
      load: null,
      warnings: []
    })
    expect(await run('work room-link', { room: 'group-88123', group: 'w1' }, client)).toContain(
      'is already linked to Work "인증서" (w-env); the link did not change.'
    )
  })

  it('lists the candidates of an ambiguous name, links nothing, and exits 1', async () => {
    const { client } = clientWith({
      'work.roomLink': () => ({ ok: true, job: RUNNING }),
      'work.roomLinkStatus': () => ({
        ok: true,
        job: { ...RUNNING, state: 'failed', failure: AMBIGUOUS }
      })
    })
    vi.useFakeTimers()

    const running = run('work room-link', { query: '샘플 결제 포털', group: 'w1' }, client)
    await vi.advanceTimersByTimeAsync(2000)
    expect(await running).toBe(
      [
        'ambiguous (several-rooms-match): 2 rooms match "샘플 결제 포털"; nothing was linked.',
        '  - 샘플 결제 포털 TF (group)  room=group-88123',
        '  - 샘플 결제 포털 김민수 (direct)  room=direct-2291  [already linked]',
        'Link the room the user picks: orca work room-link --room <ref> --group w1'
      ].join('\n')
    )
    expect(process.exitCode).toBe(1)

    process.exitCode = undefined
    const jsonRun = run('work room-link', { query: '샘플 결제 포털' }, client, true)
    await vi.advanceTimersByTimeAsync(2000)
    const json = JSON.parse(await jsonRun) as { result: unknown }
    expect(json.result).toEqual({ ok: false, jobId: 'link-1', ...AMBIGUOUS })
    expect(process.exitCode).toBe(1)
  })

  it('exits 1 on a refusal at once, and when the job outlasts the wait', async () => {
    const refusal = {
      ok: false,
      reason: 'limit-reached',
      errorKind: 'linked-rooms-full',
      message: 'Work "인증서" already links 30 rooms'
    }
    const refused = clientWith({ 'work.roomLink': () => refusal })
    expect(await run('work room-link', { room: 'group-88123' }, refused.client)).toBe(
      'limit-reached (linked-rooms-full): Work "인증서" already links 30 rooms'
    )
    expect(process.exitCode).toBe(1)

    process.exitCode = undefined
    vi.useFakeTimers()
    const stuck = clientWith({
      'work.roomLink': () => ({ ok: true, job: RUNNING }),
      'work.roomLinkStatus': () => ({ ok: true, job: RUNNING })
    })
    const running = run('work room-link', { query: '샘플 결제 포털' }, stuck.client, true)
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000)
    const json = JSON.parse(await running) as { result: Record<string, unknown> }
    expect(json.result).toMatchObject({
      ok: false,
      jobId: 'link-1',
      reason: 'busy',
      errorKind: 'link-still-running'
    })
    expect(process.exitCode).toBe(1)
  })
})

describe('orca work room-unlink', () => {
  beforeEach(() => {
    vi.stubEnv(WORK_GROUP_ID_ENV, 'w-env')
    vi.stubEnv('ORCA_PANE_KEY', '')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    process.exitCode = undefined
  })

  it('requires --room and prints the unlink, the cache, and an already unlinked room', async () => {
    const unlinked = {
      ok: true,
      group: GROUP,
      room: { ref: 'group-88123', label: '샘플 결제 포털 TF', kind: 'group' },
      alreadyUnlinked: false,
      linkedCount: 1,
      cacheReleased: true
    }
    const { client, call } = clientWith({
      'work.roomUnlink': [
        () => unlinked,
        () => ({ ...unlinked, cacheReleased: false }),
        () => ({ ...unlinked, room: { ref: 'group-88123' }, alreadyUnlinked: true }),
        () => unlinked
      ]
    })

    await expect(run('work room-unlink', {}, client)).rejects.toThrow('Missing required --room')
    expect(await run('work room-unlink', { room: 'group-88123' }, client)).toBe(
      'Unlinked 샘플 결제 포털 TF (group, room=group-88123) from Work "인증서" (w-env): 1 room linked. Its cache is being cleared.'
    )
    expect(await run('work room-unlink', { room: 'group-88123' }, client)).toContain(
      'Its cache stays: another unfinished Work still links the room.'
    )
    expect(await run('work room-unlink', { room: 'group-88123' }, client)).toBe(
      'Room group-88123 is not linked to Work "인증서" (w-env); nothing changed.'
    )
    const json = JSON.parse(
      await run('work room-unlink', { room: 'group-88123' }, client, true)
    ) as { result: unknown }
    expect(json.result).toEqual(unlinked)
    expect(call).toHaveBeenCalledWith('work.roomUnlink', { groupId: 'w-env', room: 'group-88123' })
    expect(process.exitCode).toBeUndefined()
  })

  it('prints a refused unlink and exits 1', async () => {
    const { client } = clientWith({
      'work.roomUnlink': () => ({
        ok: false,
        reason: 'not-available',
        errorKind: 'remote-runtime',
        message: 'Messenger rooms are read only by the desktop app, not by a remote runtime.'
      })
    })

    expect(await run('work room-unlink', { room: 'group-88123' }, client)).toBe(
      'not-available (remote-runtime): Messenger rooms are read only by the desktop app, not by a remote runtime.'
    )
    expect(process.exitCode).toBe(1)
  })
})
