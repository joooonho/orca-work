import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeClient } from '../runtime-client'
import { WORK_GROUP_ID_ENV } from './work-group-resolution'
import { WORK_ROOM_HANDLERS } from './work-rooms'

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
    await WORK_ROOM_HANDLERS[command]({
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

const RUNNING_JOB = {
  id: 'job-1',
  groupId: 'w1',
  room: { ref: 'group-88123', label: '샘플 결제 포털 TF', kind: 'group' },
  days: 30,
  state: 'running',
  startedAt: 1
}

describe('orca work room commands', () => {
  beforeEach(() => {
    vi.stubEnv(WORK_GROUP_ID_ENV, 'w-env')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.useRealTimers()
    process.exitCode = undefined
  })

  it('resolves the Work from the PM session env and lists its rooms', async () => {
    const { client, call } = clientWith({
      'work.rooms': () => ({
        ok: true,
        group: { id: 'w-env', name: '인증서', status: 'in-progress' },
        rooms: []
      })
    })

    const output = await run('work rooms', {}, client)

    expect(call).toHaveBeenCalledWith('work.rooms', { groupId: 'w-env' })
    expect(output).toContain('No messenger rooms are linked to this Work')
    expect(process.exitCode).toBeUndefined()
  })

  it('prints a refused call and exits 1', async () => {
    const refusal = {
      ok: false,
      reason: 'room-not-linked',
      errorKind: 'room-not-linked',
      message: 'Room group-999 is not linked to Work "인증서". Linked rooms: direct-2291.'
    }
    const { client } = clientWith({ 'work.roomSearch': () => refusal })

    const output = await run('work room-search', { query: '인증서', room: 'group-999' }, client)

    expect(output).toBe(
      'room-not-linked (room-not-linked): Room group-999 is not linked to Work "인증서". Linked rooms: direct-2291.'
    )
    expect(process.exitCode).toBe(1)
    process.exitCode = undefined
    const json = JSON.parse(
      await run('work room-search', { query: '인증서', room: 'group-999' }, client, true)
    ) as { result: unknown }
    expect(json.result).toEqual(refusal)
    expect(process.exitCode).toBe(1)
  })

  it('sends the search flags with the long room-call timeout and echoes an explicit --group', async () => {
    const { client, call } = clientWith({
      'work.roomSearch': () => ({
        ok: true,
        query: '인증서',
        rooms: [],
        hits: [],
        matched: 0,
        truncated: false
      })
    })

    await run(
      'work room-search',
      {
        group: 'w1',
        query: '인증서',
        room: 'group-88123',
        since: '2026-10-01',
        context: '2',
        limit: '5'
      },
      client
    )

    expect(call).toHaveBeenCalledWith(
      'work.roomSearch',
      {
        groupId: 'w1',
        query: '인증서',
        room: 'group-88123',
        since: '2026-10-01',
        until: undefined,
        context: 2,
        limit: 5
      },
      { timeoutMs: 30000 }
    )
  })

  it('refuses room-read without exactly one mode before calling the runtime', async () => {
    const { client, call } = clientWith({})

    const modes: Record<string, string>[] = [
      { room: 'group-88123' },
      { room: 'group-88123', around: '5', before: '9' }
    ]
    for (const flags of modes) {
      await expect(run('work room-read', flags, client)).rejects.toThrow(
        'Pass exactly one of --around <id>, --since <YYYY-MM-DD>, or --before <id>'
      )
    }
    expect(call).not.toHaveBeenCalled()
  })

  it('marks the --around message in room-read output', async () => {
    const { client, call } = clientWith({
      'work.roomRead': () => ({
        ok: true,
        room: {
          ref: 'group-88123',
          label: '샘플 결제 포털 TF',
          kind: 'group',
          coverage: null,
          sync: { status: 'synced', added: { newer: 0, older: 0 }, durationMs: 1 }
        },
        messages: [
          { id: '4', at: null, senderSeq: null, sender: 'a', mine: false, text: 'x' },
          { id: '5', at: null, senderSeq: null, sender: 'b', mine: false, text: 'y' }
        ],
        truncated: false,
        nextBefore: null
      })
    })

    const output = await run('work room-read', { room: 'group-88123', around: '5' }, client)

    expect(call.mock.calls[0][1]).toMatchObject({
      groupId: 'w-env',
      room: 'group-88123',
      around: '5'
    })
    expect(output).toContain('  4 ??-?? ??:?? a: x\n> 5 ??-?? ??:?? b: y')
  })

  it('keeps neighbouring 19-digit ids apart in room-read (--around, --before, the Older line)', async () => {
    const [first, second] = ['1000000000000000001', '1000000000000000002']
    const { client, call } = clientWith({
      'work.roomRead': () => ({
        ok: true,
        room: {
          ref: 'group-88123',
          label: '샘플 결제 포털 TF',
          kind: 'group',
          coverage: null,
          sync: { status: 'synced', added: { newer: 0, older: 0 }, durationMs: 1 }
        },
        messages: [
          { id: first, at: null, senderSeq: null, sender: 'a', mine: false, text: 'x' },
          { id: second, at: null, senderSeq: null, sender: 'b', mine: false, text: 'y' }
        ],
        truncated: false,
        nextBefore: first
      })
    })

    const output = await run('work room-read', { room: 'group-88123', around: second }, client)
    await run('work room-read', { room: 'group-88123', before: second }, client)

    expect(call.mock.calls[0][1]).toMatchObject({ around: second })
    expect(call.mock.calls[1][1]).toMatchObject({ before: second })
    expect(output).toContain(`  ${first} ??-?? ??:?? a: x\n> ${second} ??-?? ??:?? b: y`)
    expect(output).toContain(`--before ${first}`)
  })

  it('returns the room-load job at once without --wait', async () => {
    const { client, call } = clientWith({
      'work.roomLoad': () => ({ ok: true, alreadyRunning: false, job: RUNNING_JOB })
    })

    const output = await run('work room-load', { room: 'group-88123', days: '30' }, client)

    expect(call).toHaveBeenCalledTimes(1)
    expect(call).toHaveBeenCalledWith('work.roomLoad', {
      groupId: 'w-env',
      room: 'group-88123',
      days: 30
    })
    expect(output).toContain('job job-1')
  })

  it('polls the load with --wait until it finishes', async () => {
    vi.useFakeTimers()
    const done = {
      ...RUNNING_JOB,
      state: 'done',
      finishedAt: 2,
      result: {
        coverage: {
          from: '2026-09-12T10:00:00+09:00',
          to: '2026-10-12T15:00:00+09:00',
          count: 494,
          reachedPortalEnd: false
        },
        added: { newer: 0, older: 312 },
        durationMs: 4100
      }
    }
    const { client, call } = clientWith({
      'work.roomLoad': () => ({ ok: true, alreadyRunning: false, job: RUNNING_JOB }),
      'work.roomLoadStatus': [
        () => ({ ok: true, job: RUNNING_JOB }),
        () => ({ ok: true, job: done })
      ]
    })

    const running = run('work room-load', { room: 'group-88123', days: '30', wait: true }, client)
    await vi.advanceTimersByTimeAsync(2000)
    const output = await running

    expect(call.mock.calls.map(([method]) => method)).toEqual([
      'work.roomLoad',
      'work.roomLoadStatus',
      'work.roomLoadStatus'
    ])
    expect(output).toBe(
      [
        'Loading 30 days of 샘플 결제 포털 TF (room=group-88123) in the app: job job-1',
        'Loaded 샘플 결제 포털 TF (room=group-88123): 312 older, 0 new in 4.1 s',
        'cached 2026-09-12 → 2026-10-12, 494 messages'
      ].join('\n')
    )
    expect(process.exitCode).toBeUndefined()
  })

  it('exits 1 when the waited load failed', async () => {
    const failed = {
      ...RUNNING_JOB,
      state: 'failed',
      failure: { reason: 'auth-required', errorKind: 'auth-required', message: 'Log in again.' }
    }
    const { client } = clientWith({
      'work.roomLoad': () => ({ ok: true, alreadyRunning: true, job: RUNNING_JOB }),
      'work.roomLoadStatus': () => ({ ok: true, job: failed })
    })

    const output = await run(
      'work room-load',
      { room: 'group-88123', days: '30', wait: true },
      client
    )

    expect(output).toContain('failed: auth-required (auth-required): Log in again.')
    expect(process.exitCode).toBe(1)
  })
})
