import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IntakeCandidate, IntakeRound } from '../../shared/intake-types'
import type { RuntimeClient } from '../runtime-client'
import { formatIntakeCandidate, formatIntakeRound, formatStatus } from '../intake-format'
import {
  INTAKE_CONNECTOR_ACK_TIMEOUT_MS,
  INTAKE_CONNECTOR_PULL_TIMEOUT_MS,
  INTAKE_RUN_NOW_WAIT_DEFAULT_MS,
  INTAKE_STATUS_RPC_TIMEOUT_MS
} from '../../shared/intake-timeouts'
import { INTAKE_HANDLERS } from './intake'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  process.exitCode = undefined
})

const CANDIDATE: IntakeCandidate = {
  id: 'messenger:direct-2291:88213-88215',
  roundId: 'round-1',
  kind: 'work',
  title: '샘플 결제 포털 SSL 인증서 교체',
  due: { date: '2026-10-07', phrase: '다음 주 수요일까지' },
  origin: {
    connectorId: 'portal-connector',
    source: 'messenger',
    roomRef: 'direct-2291',
    roomLabel: '김민수',
    roomKind: 'direct',
    sender: '김민수',
    refs: ['88213'],
    excerpt: '교체 부탁드려요'
  },
  confidence: 'high',
  reviewReasons: ['duplicate'],
  duplicateOf: { kind: 'work', id: 'g1', title: '포털 인증서', basis: 'title' },
  state: 'pending',
  createdAt: 0,
  updatedAt: 0
}

function client(result: unknown) {
  const call = vi.fn().mockResolvedValue({ id: 'r', ok: true, result, _meta: { runtimeId: 'rt' } })
  return { call, client: { call } as unknown as RuntimeClient }
}

const ROUND: IntakeRound = {
  id: 'round-1',
  connectorId: 'portal-connector',
  trigger: 'manual',
  startedAt: new Date(2026, 9, 6, 10, 0).getTime(),
  finishedAt: new Date(2026, 9, 6, 10, 3).getTime(),
  outcome: 'ok',
  exitCode: 0,
  acked: true,
  read: { rooms: 5, mails: 20 },
  counts: { candidates: 13, excluded: 4, registered: 0, pending: 13 },
  costUsd: 0.1
}
const RUNNING = { id: 'round-1', trigger: 'manual', startedAt: ROUND.startedAt }

// Why: answers each RPC by method; `round` yields one lookup per poll, repeating the last.
function roundClient(run: { alreadyRunning: boolean }, lookups: unknown[]) {
  let poll = 0
  const call = vi.fn(async (method: string) => {
    const result =
      method === 'intake.runNow'
        ? { run: { ...RUNNING, ...run } }
        : lookups[Math.min(poll++, lookups.length - 1)]
    return { id: 'r', ok: true, result, _meta: { runtimeId: 'rt' } }
  })
  return { call, client: { call } as unknown as RuntimeClient }
}

function captureLog(): string[] {
  const lines: string[] = []
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
    lines.push(String(line))
  })
  return lines
}

describe('intake CLI formatting', () => {
  it('shows why a candidate waits and what it duplicates', () => {
    expect(formatIntakeCandidate(CANDIDATE)).toBe(
      '[pending] work  due 2026-10-07  샘플 결제 포털 SSL 인증서 교체  김민수 · 김민수 (direct)  review: duplicate  dup of work "포털 인증서" (title)  id:messenger:direct-2291:88213-88215'
    )
  })

  it('shows a round outcome with its errors', () => {
    const round: IntakeRound = {
      id: 'round-1',
      connectorId: 'portal-connector',
      trigger: 'manual',
      startedAt: new Date(2026, 8, 30, 13, 2).getTime(),
      outcome: 'partial',
      exitCode: 20,
      acked: true,
      read: { rooms: 3, mails: 2 },
      counts: { candidates: 3, excluded: 2, registered: 0, pending: 3 },
      errors: [{ roomLabel: '플랫폼 운영방', kind: 'server', message: '500' }],
      costUsd: 0.021
    }
    expect(formatIntakeRound(round)).toBe(
      '2026-09-30 13:02  partial  exit 20  acked  read 3 rooms/2 mails  candidates 3 · excluded 2 · pending 3  $0.021  id:round-1\n    ! server (플랫폼 운영방): 500'
    )
  })
})

describe('intake status output', () => {
  const base = {
    available: true as const,
    settings: {
      connectorId: 'portal-connector',
      connectorPath: '/bin/portal-connector',
      folderRule: { baseFolder: null, subPathFormat: '{title}', weekStartDay: 4 as const },
      undatedItem: 'review' as const
    },
    lastRound: null,
    counts: { pending: 0, registered: 0, attached: 0, dismissed: 0, reverted: 0, excluded: 0 }
  }

  it('says the session was not checked while a round runs', () => {
    const text = formatStatus({
      ...base,
      runningRound: RUNNING as never,
      probe: 'skipped-round-running',
      connector: null
    })
    expect(text).toContain('Session: not checked, because a round is running')
  })

  it('shows why the session is unknown when the connector was busy or slow', () => {
    const text = formatStatus({
      ...base,
      runningRound: null,
      probe: 'ran',
      connector: {
        ok: true,
        value: { state: 'unknown', error: { kind: 'busy', message: 'another command is running' } }
      }
    })
    expect(text).toContain('Session: unknown (busy: another command is running)')
  })
})

describe('intake CLI handlers', () => {
  it('run-now returns as soon as the round starts, without holding the socket open', async () => {
    const { call, client: runtime } = roundClient({ alreadyRunning: false }, [])
    const out = captureLog()

    await INTAKE_HANDLERS['intake run-now']({
      flags: new Map(),
      client: runtime,
      cwd: '/',
      json: false
    })

    expect(call).toHaveBeenCalledTimes(1)
    expect(call).toHaveBeenCalledWith('intake.runNow')
    expect(out.join('\n')).toContain('Started round id:round-1')
    expect(process.exitCode).toBeUndefined()
  })

  it('run-now reports the round that is already running instead of starting one', async () => {
    const { client: runtime } = roundClient({ alreadyRunning: true }, [])
    const out = captureLog()

    await INTAKE_HANDLERS['intake run-now']({
      flags: new Map(),
      client: runtime,
      cwd: '/',
      json: false
    })

    expect(out.join('\n')).toMatch(/already running since .*not starting another\.\s+id:round-1/)
  })

  it('run-now --source asks for a round over one source and says so', async () => {
    const { call, client: runtime } = roundClient({ alreadyRunning: false }, [])
    call.mockImplementationOnce(async () => ({
      id: 'r',
      ok: true,
      result: { run: { ...RUNNING, source: 'mail', alreadyRunning: false } },
      _meta: { runtimeId: 'rt' }
    }))
    const out = captureLog()

    await INTAKE_HANDLERS['intake run-now']({
      flags: new Map([['source', 'mail']]),
      client: runtime,
      cwd: '/',
      json: false
    })

    expect(call).toHaveBeenCalledWith('intake.runNow', { source: 'mail' })
    expect(out.join('\n')).toContain('Started round (mail only) id:round-1')
    expect(formatIntakeRound({ ...ROUND, source: 'messenger' })).toContain('  ok  messenger only  ')
  })

  it('run-now refuses a source other than messenger or mail before calling the app', async () => {
    const { call, client: runtime } = roundClient({ alreadyRunning: false }, [])

    await expect(
      INTAKE_HANDLERS['intake run-now']({
        flags: new Map([['source', 'jira']]),
        client: runtime,
        cwd: '/',
        json: false
      })
    ).rejects.toThrow('--source must be messenger or mail')
    expect(call).not.toHaveBeenCalled()
  })

  it('run-now --wait polls the round until it finishes and prints the result', async () => {
    vi.useFakeTimers()
    const { call, client: runtime } = roundClient({ alreadyRunning: false }, [
      { state: 'running', running: RUNNING },
      { state: 'running', running: RUNNING },
      { state: 'finished', round: ROUND }
    ])
    const out = captureLog()

    const done = INTAKE_HANDLERS['intake run-now']({
      flags: new Map([['wait', true]]),
      client: runtime,
      cwd: '/',
      json: false
    })
    await vi.advanceTimersByTimeAsync(10_000)
    await done

    const rounds = call.mock.calls.filter(([method]) => method === 'intake.round')
    expect(rounds).toHaveLength(3)
    expect(rounds[0]).toEqual(['intake.round', { roundId: 'round-1' }])
    // Why: each poll is a plain short call; none asks for a widened socket timeout.
    expect(call.mock.calls.every((args) => args.length <= 2)).toBe(true)
    expect(out.at(-1)).toBe(formatIntakeRound(ROUND))
    expect(process.exitCode).toBeUndefined()
  })

  it('run-now --wait gives up at --timeout-ms with the running round id and a failing exit', async () => {
    vi.useFakeTimers()
    const { call, client: runtime } = roundClient({ alreadyRunning: true }, [
      { state: 'running', running: RUNNING }
    ])
    const out = captureLog()

    const done = INTAKE_HANDLERS['intake run-now']({
      flags: new Map<string, string | boolean>([
        ['wait', true],
        ['timeout-ms', '5000']
      ]),
      client: runtime,
      cwd: '/',
      json: true
    })
    await vi.advanceTimersByTimeAsync(6000)
    await done

    expect(call.mock.calls.filter(([method]) => method === 'intake.round').length).toBeGreaterThan(
      1
    )
    expect(JSON.parse(out.at(-1)!)).toMatchObject({
      result: { run: { id: 'round-1', alreadyRunning: true }, state: 'running', running: RUNNING }
    })
    expect(process.exitCode).toBe(1)
  })

  it('run-now --wait waits by default at least as long as the app lets a pull and its ack run', () => {
    expect(INTAKE_RUN_NOW_WAIT_DEFAULT_MS).toBeGreaterThanOrEqual(
      INTAKE_CONNECTOR_PULL_TIMEOUT_MS + INTAKE_CONNECTOR_ACK_TIMEOUT_MS
    )
  })

  it('status gives up before the runtime socket drops an idle connection', async () => {
    const { call, client: runtime } = client({
      status: { available: false, reason: 'remote-runtime' }
    })
    captureLog()

    await INTAKE_HANDLERS['intake status']({
      flags: new Map(),
      client: runtime,
      cwd: '/',
      json: false
    })

    expect(call).toHaveBeenCalledWith(
      'intake.status',
      { probe: true },
      { timeoutMs: INTAKE_STATUS_RPC_TIMEOUT_MS }
    )
    expect(INTAKE_STATUS_RPC_TIMEOUT_MS).toBeLessThanOrEqual(30_000)
  })

  it('sources and read print each room with its judgement and a busy connector as busy', async () => {
    const sources = client({
      sources: {
        ok: true,
        sources: [
          {
            ref: 'direct-2291',
            label: '김민수',
            kind: 'direct',
            source: 'messenger',
            hasNew: true,
            latest: { state: 'excluded', excludedReason: 'ack-only', title: '' },
            counts: { pending: 0, registered: 1, excluded: 2 }
          }
        ],
        errors: [{ source: 'mail', kind: 'server', message: 'mail list returned 500' }]
      }
    })
    const log = captureLog()
    await INTAKE_HANDLERS['intake sources']({
      flags: new Map(),
      client: sources.client,
      cwd: '/',
      json: false
    })
    expect(sources.call).toHaveBeenCalledWith('intake.sources', undefined, {
      timeoutMs: INTAKE_STATUS_RPC_TIMEOUT_MS
    })
    expect(log.join('\n')).toContain(
      '* direct-2291  김민수 (direct)  pending 0 · registered 1 · excluded 2  latest excluded:ack-only'
    )
    expect(log.join('\n')).toContain('! mail server: mail list returned 500')

    const busy = client({
      read: { ok: false, reason: 'busy', errorKind: 'round-running', message: 'a round runs' }
    })
    await INTAKE_HANDLERS['intake read']({
      flags: new Map([['room', 'direct-2291']]),
      client: busy.client,
      cwd: '/',
      json: false
    })
    expect(busy.call).toHaveBeenCalledWith(
      'intake.read',
      { roomRef: 'direct-2291' },
      { timeoutMs: INTAKE_STATUS_RPC_TIMEOUT_MS }
    )
    expect(log.join('\n')).toContain('busy (round-running): a round runs')
    await expect(
      INTAKE_HANDLERS['intake read']({
        flags: new Map(),
        client: busy.client,
        cwd: '/',
        json: false
      })
    ).rejects.toThrow()
  })

  it('run-now --timeout-ms needs --wait', async () => {
    const { call, client: runtime } = roundClient({ alreadyRunning: false }, [])

    await expect(
      INTAKE_HANDLERS['intake run-now']({
        flags: new Map([['timeout-ms', '5000']]),
        client: runtime,
        cwd: '/',
        json: false
      })
    ).rejects.toThrow('--timeout-ms needs --wait')
    expect(call).not.toHaveBeenCalled()
  })

  it('rounds lists the running round on top', async () => {
    const { client: runtime } = client({ rounds: [ROUND], running: { ...RUNNING, id: 'round-2' } })
    const out = captureLog()

    await INTAKE_HANDLERS['intake rounds']({
      flags: new Map(),
      client: runtime,
      cwd: '/',
      json: false
    })

    expect(out[0].split('\n')).toEqual([
      '2026-10-06 10:00  running  manual  id:round-2',
      formatIntakeRound(ROUND)
    ])
  })

  it('maps accept flags onto the RPC and requires --id', async () => {
    const { call, client: runtime } = client({
      candidate: CANDIDATE,
      item: { id: 'i1', title: 't', date: '2026-10-05' }
    })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const flags = new Map<string, string | boolean>([
      ['id', CANDIDATE.id],
      ['as', 'attach'],
      ['work', 'g1'],
      ['date', '2026-10-05']
    ])

    await INTAKE_HANDLERS['intake accept']({ flags, client: runtime, cwd: '/', json: true })

    expect(call).toHaveBeenCalledWith('intake.accept', {
      candidateId: CANDIDATE.id,
      as: 'attach',
      workId: 'g1',
      date: '2026-10-05'
    })
    await expect(
      INTAKE_HANDLERS['intake accept']({ flags: new Map(), client: runtime, cwd: '/', json: true })
    ).rejects.toThrow('--id')
  })

  it('needs exactly one revert target and forwards --force', async () => {
    const { call, client: runtime } = client({
      candidate: { candidate: CANDIDATE, deletedFiles: [], returnedToReview: [] }
    })
    vi.spyOn(console, 'log').mockImplementation(() => {})

    await expect(
      INTAKE_HANDLERS['intake revert']({ flags: new Map(), client: runtime, cwd: '/', json: true })
    ).rejects.toThrow('exactly one')
    await INTAKE_HANDLERS['intake revert']({
      flags: new Map<string, string | boolean>([
        ['id', CANDIDATE.id],
        ['force', true]
      ]),
      client: runtime,
      cwd: '/',
      json: true
    })

    expect(call).toHaveBeenCalledWith('intake.revert', { candidateId: CANDIDATE.id, force: true })
  })
})
