import { describe, expect, it } from 'vitest'
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createProjectGroup } from '../../shared/project-groups'
import { intakeRefKey } from '../../shared/intake-state'
import { createConnectorCommands } from './connector-commands'
import { runConnectorProcess } from './connector-process'
import { runIntakeRound } from './intake-registrar'
import { createMemoryIntake, fixtureConnector, readIntakeFixture } from './intake-test-doubles'

type PullBody = {
  contractVersion: unknown
  candidates: Record<string, unknown>[]
  excluded: Record<string, unknown>[]
  errors?: unknown[]
  [key: string]: unknown
}

function fixturePull(): PullBody {
  return JSON.parse(readIntakeFixture('pull-partial.json')) as PullBody
}

function pullOf(body: PullBody, exitCode = 0) {
  return { stdout: JSON.stringify(body), exitCode }
}

let roundCounter = 0
function run(
  memory: ReturnType<typeof createMemoryIntake>,
  pull: { stdout: string; exitCode: number }
) {
  roundCounter += 1
  return runIntakeRound(
    {
      store: memory,
      connector: () => fixtureConnector(memory.events, pull),
      now: () => 5_000 + roundCounter,
      createRoundId: () => `round-${roundCounter}`
    },
    'manual'
  )
}

describe('runIntakeRound', () => {
  it('stores every candidate for review and acks only after the save is flushed', async () => {
    const memory = createMemoryIntake()
    const round = await run(memory, pullOf(fixturePull(), 20))

    expect(memory.events).toEqual([
      'remove',
      'add',
      'round',
      'flush',
      'ack c1.eyJtIjp7IjIyOTEiOjg4MjE1fSwiZSI6eyJJbmJveCI6MzE4OTR9fQ',
      'round'
    ])
    expect(round).toMatchObject({
      outcome: 'partial',
      exitCode: 20,
      acked: true,
      read: { rooms: 3, mails: 2 },
      deferredRooms: 1,
      costUsd: 0.021,
      counts: { candidates: 3, excluded: 2, registered: 0, pending: 3 },
      errors: [
        { roomLabel: '플랫폼 운영방', kind: 'server', message: 'history request returned 500' }
      ]
    })
    const rows = memory.state().candidates
    expect(rows.map((row) => [row.id, row.state, row.kind])).toEqual([
      ['messenger:direct-2291:88213-88215', 'pending', 'work'],
      ['messenger:direct-2291:88213-88215#item0', 'pending', 'item'],
      ['mail:mailbox-Inbox:31894#item0', 'pending', 'item'],
      ['messenger:group-12:90001#excluded', 'excluded', 'none']
    ])
    expect(rows[0]).toMatchObject({
      reviewReasons: [],
      origin: { connectorId: 'portal-connector' }
    })
    // A Work and the item judged from the same batch are siblings, not duplicates.
    expect(rows[1]).toMatchObject({ reviewReasons: ['low-confidence'] })
    expect(rows[1]).not.toHaveProperty('duplicateOf')
    expect(rows[2]).toMatchObject({
      reviewReasons: ['mailbox', 'ungrounded-date', 'low-confidence']
    })
    expect(rows[2].origin).not.toHaveProperty('at')
    expect(rows[3]).toMatchObject({ excludedReason: 'ack-only', title: '' })
  })

  it('tolerates fields a newer connector adds without bumping contractVersion', async () => {
    const memory = createMemoryIntake()
    const body = fixturePull()
    const round = await run(
      memory,
      pullOf(
        {
          ...body,
          futureTopLevel: { anything: true },
          deferred: { rooms: 1, mails: 4, budgetReached: true, futureCounter: 2 },
          candidates: body.candidates.map((candidate) => ({ ...candidate, futureHint: 'x' })),
          excluded: body.excluded.map((row) => ({ ...row, futureHint: 'x' }))
        },
        20
      )
    )

    expect(round).toMatchObject({ outcome: 'partial', acked: true, deferredRooms: 1 })
    expect(round.errors?.some((error) => error.kind === 'invalid-output')).toBe(false)
    expect(memory.state().candidates).toHaveLength(4)
    expect(memory.state().candidates[0]).not.toHaveProperty('futureHint')
  })

  it('does not ack when the candidates could not be saved', async () => {
    const memory = createMemoryIntake()
    memory.failNextFlush = true

    const round = await run(memory, pullOf(fixturePull(), 20))

    expect(memory.events.some((event) => event.startsWith('ack'))).toBe(false)
    expect(round).toMatchObject({ outcome: 'failed', acked: false })
    expect(round.errors?.at(-1)?.message).toContain('were not saved')
  })

  it('records a failed pull by exit code and never acks', async () => {
    const cases = [
      {
        exitCode: 10,
        body: { error: { kind: 'auth-required', message: 'session expired' } },
        outcome: 'auth-required'
      },
      { exitCode: 1, body: { error: { kind: 'network', message: 'reset' } }, outcome: 'failed' },
      { exitCode: 2, body: { error: { kind: 'usage', message: 'bad flag' } }, outcome: 'failed' }
    ] as const
    for (const entry of cases) {
      const memory = createMemoryIntake()
      const round = await run(memory, {
        stdout: JSON.stringify(entry.body),
        exitCode: entry.exitCode
      })

      expect(round).toMatchObject({
        outcome: entry.outcome,
        exitCode: entry.exitCode,
        acked: false,
        errors: [{ kind: entry.body.error.kind, message: entry.body.error.message }]
      })
      expect(memory.events).toEqual(['round'])
      expect(memory.state().candidates).toEqual([])
    }
  })

  it('fails a round without acking when the connector is busy with another command', async () => {
    const memory = createMemoryIntake()
    const round = await run(memory, { stdout: readIntakeFixture('error-busy.json'), exitCode: 1 })

    expect(round).toMatchObject({
      outcome: 'failed',
      exitCode: 1,
      acked: false,
      errors: [
        { kind: 'busy', message: expect.stringContaining('another portal-connector command') }
      ]
    })
    expect(memory.events.some((event) => event.startsWith('ack'))).toBe(false)
    expect(memory.state().candidates).toEqual([])
  })

  it('keeps the rows of an exit-1 report but does not ack a round where no source finished', async () => {
    const memory = createMemoryIntake()
    const round = await run(memory, pullOf(fixturePull(), 1))

    expect(round).toMatchObject({ outcome: 'failed', exitCode: 1, acked: false })
    expect(memory.events.some((event) => event.startsWith('ack'))).toBe(false)
    expect(memory.state().candidates).toHaveLength(4)
  })

  it('fails a round with an unsupported contract version and keeps the watermark', async () => {
    const memory = createMemoryIntake()
    const round = await run(memory, pullOf({ ...fixturePull(), contractVersion: 99 }))

    expect(round).toMatchObject({ outcome: 'failed', errors: [{ kind: 'contract' }] })
    expect(memory.events).toEqual(['round'])
  })

  it('keeps one row per candidate id when a round is sent again after a missed ack', async () => {
    const memory = createMemoryIntake()
    await run(memory, pullOf(fixturePull(), 20))
    const again = await run(memory, pullOf(fixturePull(), 20))

    expect(memory.state().candidates).toHaveLength(4)
    expect(again).toMatchObject({ acked: true, counts: { pending: 0 } })
  })

  it('does not store an excluded row for evidence already held as a candidate', async () => {
    const memory = createMemoryIntake()
    await run(memory, pullOf({ ...fixturePull(), excluded: [] }))
    const flipped = fixturePull()
    const [work] = flipped.candidates
    await run(
      memory,
      pullOf({
        ...flipped,
        candidates: [],
        excluded: [
          {
            id: 'messenger:direct-2291:88213-88215#excluded',
            reason: 'not-for-me',
            origin: work.origin
          }
        ]
      })
    )

    expect(memory.state().candidates.map((row) => row.id)).not.toContain(
      'messenger:direct-2291:88213-88215#excluded'
    )
  })

  it('replaces a stored excluded row when the same evidence comes back as a candidate', async () => {
    const memory = createMemoryIntake()
    const body = fixturePull()
    const [work] = body.candidates
    await run(
      memory,
      pullOf({
        ...body,
        candidates: [],
        excluded: [
          {
            id: 'messenger:direct-2291:88213-88216#excluded',
            reason: 'no-candidate',
            origin: work.origin
          }
        ]
      })
    )
    // Different id body (one more message joined the batch), overlapping refs in the same room.
    await run(memory, pullOf({ ...body, candidates: [work], excluded: [] }))

    expect(memory.state().candidates.map((row) => [row.id, row.state])).toEqual([
      ['messenger:direct-2291:88213-88215', 'pending']
    ])
  })

  it('flags a candidate whose evidence a stored candidate from an earlier round already holds', async () => {
    const memory = createMemoryIntake()
    const body = fixturePull()
    const [work, item] = body.candidates
    // V7: round 1 keeps only X#item0.
    await run(memory, pullOf({ ...body, candidates: [{ ...item, relatedIds: [] }], excluded: [] }))
    // Round 2: X itself (same id body), and X' whose id differs but whose refs overlap.
    const resent = { ...work, relatedIds: [] }
    const widened = {
      ...work,
      id: 'messenger:direct-2291:88215-88219',
      title: '포털 인증서 갱신 일정 확인',
      origin: { ...(work.origin as Record<string, unknown>), refs: ['88215', '88219'] },
      relatedIds: []
    }
    await run(memory, pullOf({ ...body, candidates: [resent, widened], excluded: [] }))

    const byId = new Map(memory.state().candidates.map((row) => [row.id, row]))
    const firstId = 'messenger:direct-2291:88213-88215#item0'
    for (const id of ['messenger:direct-2291:88213-88215', 'messenger:direct-2291:88215-88219']) {
      expect(byId.get(id)).toMatchObject({
        state: 'pending',
        reviewReasons: expect.arrayContaining(['duplicate']),
        duplicateOf: { kind: 'candidate', id: firstId, basis: 'evidence' }
      })
    }
  })

  it('treats a stored row listing the new candidate in its relatedIds as a sibling, not a duplicate', async () => {
    const memory = createMemoryIntake()
    const body = fixturePull()
    const [work, item] = body.candidates
    // Round 1 holds only the Work, which already names its item.
    await run(memory, pullOf({ ...body, candidates: [work], excluded: [] }))
    // Round 2 brings the item alone, without naming the Work back.
    await run(memory, pullOf({ ...body, candidates: [{ ...item, relatedIds: [] }], excluded: [] }))

    const stored = memory.state().candidates.find((row) => row.id === item.id)
    expect(stored).toMatchObject({ state: 'pending' })
    expect(stored).not.toHaveProperty('duplicateOf')
    expect(stored?.reviewReasons).not.toContain('duplicate')
  })

  it('does not call the Work and item of one batch duplicates of each other', async () => {
    const memory = createMemoryIntake()
    await run(memory, pullOf(fixturePull(), 20))

    const rows = memory.state().candidates
    expect(rows.filter((row) => row.duplicateOf)).toEqual([])
    expect(rows.flatMap((row) => row.reviewReasons)).not.toContain('duplicate')
  })

  it('excludes evidence a person dismissed before, and undated items when configured', async () => {
    const memory = createMemoryIntake({ undatedItem: 'exclude' })
    const body = fixturePull()
    const origin = {
      ...(body.candidates[0].origin as { refs: string[] }),
      connectorId: 'portal-connector'
    }
    memory.addDismissedIntakeRefs(origin.refs.map((ref) => intakeRefKey(origin as never, ref)))

    await run(memory, pullOf({ ...body, excluded: [] }))

    const byId = new Map(memory.state().candidates.map((row) => [row.id, row]))
    expect(byId.get('messenger:direct-2291:88213-88215')).toMatchObject({
      state: 'excluded',
      excludedReason: 'dismissed-before',
      kind: 'work'
    })
    expect(byId.get('mail:mailbox-Inbox:31894#item0')).toMatchObject({
      state: 'excluded',
      excludedReason: 'undated-item'
    })
  })

  it('flags a candidate whose title overlaps an existing Work', async () => {
    const memory = createMemoryIntake()
    memory.groups.push(
      createProjectGroup({
        name: '포털, 샘플 결제 포털 SSL 인증서 교체',
        createdFrom: 'manual',
        tabOrder: 0
      })
    )

    await run(memory, pullOf({ ...fixturePull(), excluded: [] }))

    expect(memory.state().candidates[0]).toMatchObject({
      reviewReasons: ['duplicate'],
      duplicateOf: { kind: 'work', basis: 'title' }
    })
  })

  it('reports a malformed row and a quiet round', async () => {
    const memory = createMemoryIntake()
    const body = fixturePull()
    const mixed = await run(
      memory,
      pullOf({
        ...body,
        errors: undefined,
        candidates: [...body.candidates, { id: 'x', kind: 'work' }]
      })
    )
    const quiet = await run(
      memory,
      pullOf({ ...body, errors: undefined, candidates: [], excluded: [] })
    )

    expect(mixed.errors).toEqual([{ kind: 'invalid-output', message: 'malformed candidate "x"' }])
    expect(memory.state().candidates).toHaveLength(4)
    expect(quiet).toMatchObject({ outcome: 'nothing-new', acked: true })
  })

  it('acks through the real connector process only after the flush', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'orca-intake-registrar-'))
    const log = join(dir, 'calls.log')
    const fake = fileURLToPath(new URL('./__fixtures__/fake-portal-connector.mjs', import.meta.url))
    const memory = createMemoryIntake({ connectorPath: fake })
    const flushOrThrow = memory.flushOrThrow
    memory.flushOrThrow = () => {
      appendFileSync(log, 'flush\n')
      flushOrThrow()
    }
    const env = {
      ...process.env,
      FAKE_PORTAL_CONNECTOR_LOG: log,
      FAKE_PORTAL_CONNECTOR_SCENARIO: JSON.stringify({
        pull: { exit: 20, stdoutFile: './pull-partial.json' },
        ack: { stdoutFile: './ack-advanced.json' }
      })
    }
    try {
      const round = await runIntakeRound(
        {
          store: memory,
          connector: (settings) =>
            createConnectorCommands(settings, (request) =>
              runConnectorProcess({
                ...request,
                executablePath: process.execPath,
                args: [request.executablePath, ...request.args],
                env
              })
            )
        },
        'manual'
      )

      expect(round).toMatchObject({ outcome: 'partial', acked: true })
      expect(readFileSync(log, 'utf8').trim().split('\n')).toEqual([
        'pull --json',
        'flush',
        'ack --cursor c1.eyJtIjp7IjIyOTEiOjg4MjE1fSwiZSI6eyJJbmJveCI6MzE4OTR9fQ'
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
