import { describe, expect, it, vi } from 'vitest'
import { fileURLToPath } from 'node:url'
import type { IntakeChangedEvent } from '../../shared/intake-hub-types'
import { intakeRefKey } from '../../shared/intake-state'
import type { ConnectorRunner, ConnectorRunResult } from './connector-process'
import { IntakeService } from './intake-service'
import { createMemoryIntake, readIntakeFixture } from './intake-test-doubles'

const FAKE_CONNECTOR = fileURLToPath(
  new URL('./__fixtures__/fake-portal-connector.mjs', import.meta.url)
)

function result(stdout: string, exitCode = 0): ConnectorRunResult {
  return { exitCode, stdout, stderr: '', timedOut: false, spawnError: null, durationMs: 1 }
}

// Why: answers by command from fixtures, so the service runs its real connector commands.
function fixtureRunner(pull: () => Promise<ConnectorRunResult>): ConnectorRunner {
  return async (request) => {
    switch (request.args[0]) {
      case 'pull':
        return pull()
      case 'ack':
        return result(readIntakeFixture('ack-advanced.json'))
      default:
        return result(readIntakeFixture('status-authenticated.json'))
    }
  }
}

function service(pull = async () => result(readIntakeFixture('pull-partial.json'), 20)) {
  const memory = createMemoryIntake({ connectorPath: FAKE_CONNECTOR })
  return {
    memory,
    intake: new IntakeService({ store: memory, ops: memory, runConnector: fixtureRunner(pull) })
  }
}

async function runRound(intake: IntakeService) {
  intake.runNow()
  const round = await intake.waitForRunningRound()
  if (!round) {
    throw new Error('expected a round to run')
  }
  return round
}

describe('IntakeService', () => {
  it('returns the round id at once and keeps the round running in the background', async () => {
    let release: ((value: ConnectorRunResult) => void) | null = null
    const { intake } = service(() => new Promise((resolve) => (release = resolve)))

    const started = intake.runNow()

    expect(started).toMatchObject({ trigger: 'manual', alreadyRunning: false })
    expect(intake.getRound(started.id)).toEqual({
      state: 'running',
      running: { id: started.id, trigger: 'manual', startedAt: started.startedAt }
    })
    expect((await intake.status()).runningRound?.id).toBe(started.id)
    expect(intake.getRunningRound()?.id).toBe(started.id)
    expect(intake.listRounds()).toEqual([])

    await vi.waitFor(() => expect(release).not.toBeNull())
    release!(result(readIntakeFixture('pull-partial.json'), 20))
    const finished = await intake.waitForRunningRound()

    expect(finished).toMatchObject({ id: started.id, outcome: 'partial', acked: true })
    expect(intake.getRound(started.id)).toMatchObject({
      state: 'finished',
      round: { id: started.id, outcome: 'partial' }
    })
    expect((await intake.status()).runningRound).toBeNull()
    expect(intake.getRunningRound()).toBeNull()
    expect(await intake.waitForRunningRound()).toBeNull()
  })

  it('joins the running round instead of starting a second one', async () => {
    let release: (value: ConnectorRunResult) => void = () => {}
    let pulls = 0
    const { intake } = service(() => {
      pulls += 1
      return new Promise((resolve) => (release = resolve))
    })

    const first = intake.runNow()
    const again = intake.runNow()

    expect(again).toEqual({ ...first, alreadyRunning: true })
    await vi.waitFor(() => expect(pulls).toBe(1))
    release(result(readIntakeFixture('pull-partial.json'), 20))
    await intake.waitForRunningRound()
    expect(pulls).toBe(1)
    expect(intake.listRounds().map((round) => round.id)).toEqual([first.id])
    expect(intake.runNow()).toMatchObject({ alreadyRunning: false })
    expect(intake.getRunningRound()?.id).not.toBe(first.id)
  })

  it('records a failed round when the round throws, since nobody awaits it', async () => {
    const { intake } = service(() => Promise.reject(new Error('spawn exploded')))

    const started = intake.runNow()
    const round = await intake.waitForRunningRound()

    expect(round).toMatchObject({
      id: started.id,
      outcome: 'failed',
      acked: false,
      errors: [{ kind: 'internal', message: 'spawn exploded' }]
    })
    expect(intake.getRound(started.id)).toMatchObject({ state: 'finished', round })
    expect(intake.getRunningRound()).toBeNull()
  })

  it('rejects an unknown round id', () => {
    const { intake } = service()

    expect(() => intake.getRound('round-nope')).toThrow('intake_round_not_found')
  })

  it('does not probe the session while a round runs, and says why', async () => {
    let release: (value: ConnectorRunResult) => void = () => {}
    const commands: string[] = []
    const memory = createMemoryIntake({ connectorPath: FAKE_CONNECTOR })
    const intake = new IntakeService({
      store: memory,
      ops: memory,
      runConnector: async (request) => {
        commands.push(String(request.args[0]))
        return request.args[0] === 'pull'
          ? new Promise((resolve) => (release = resolve))
          : fixtureRunner(async () => result(''))(request)
      }
    })
    intake.runNow()
    await vi.waitFor(() => expect(commands).toEqual(['pull']))

    const status = await intake.status({ probe: true })

    expect(status).toMatchObject({ probe: 'skipped-round-running', connector: null })
    expect(commands).toEqual(['pull'])
    release(result(readIntakeFixture('pull-partial.json'), 20))
    await intake.waitForRunningRound()
    expect(await intake.status({ probe: true })).toMatchObject({
      probe: 'ran',
      connector: { ok: true }
    })
    expect(await intake.status()).toMatchObject({ probe: 'not-requested', connector: null })
  })

  it('shares one probe between callers and starts a pull only after it ends', async () => {
    let releaseStatus: (value: ConnectorRunResult) => void = () => {}
    const commands: string[] = []
    const memory = createMemoryIntake({ connectorPath: FAKE_CONNECTOR })
    const intake = new IntakeService({
      store: memory,
      ops: memory,
      runConnector: async (request) => {
        commands.push(String(request.args[0]))
        return request.args[0] === 'status'
          ? new Promise((resolve) => (releaseStatus = resolve))
          : fixtureRunner(async () => result(readIntakeFixture('pull-partial.json'), 20))(request)
      }
    })

    const first = intake.status({ probe: true })
    const second = intake.status({ probe: true })
    await vi.waitFor(() => expect(commands).toEqual(['status']))
    intake.runNow()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(commands).toEqual(['status'])

    releaseStatus(result(readIntakeFixture('status-authenticated.json')))
    expect((await first).connector).toBe((await second).connector)
    await intake.waitForRunningRound()
    expect(commands).toEqual(['status', 'pull', 'ack'])
  })

  it('reports an unconfigured connector without probing', async () => {
    const memory = createMemoryIntake()
    const intake = new IntakeService({
      store: memory,
      ops: memory,
      runConnector: async () => {
        throw new Error('must not run')
      }
    })
    expect(await intake.status({ probe: true })).toMatchObject({
      probe: 'not-configured',
      connector: null
    })
  })

  it('reports counts, the last round, and the connector session', async () => {
    const { intake } = service()
    await runRound(intake)

    const status = await intake.status({ probe: true })

    expect(status.counts).toMatchObject({ pending: 3, excluded: 1, registered: 0 })
    expect(status.lastRound).toMatchObject({ outcome: 'partial', acked: true })
    expect(status.connector).toMatchObject({ ok: true, value: { state: 'authenticated' } })
    expect((await intake.status()).connector).toBeNull()
  })

  it('lists candidates by state and rounds newest first', async () => {
    const { intake } = service()
    await runRound(intake)
    await runRound(intake)

    expect(intake.listCandidates()).toHaveLength(3)
    expect(intake.listCandidates({ state: 'excluded' }).map((row) => row.kind)).toEqual(['none'])
    expect(intake.listCandidates({ state: 'all' })).toHaveLength(4)
    const rounds = intake.listRounds()
    expect(rounds).toHaveLength(2)
    expect(rounds[0].startedAt).toBeGreaterThanOrEqual(rounds[1].startedAt)
  })

  it('dismisses a candidate and remembers its evidence', async () => {
    const { intake, memory } = service()
    await runRound(intake)
    const id = 'messenger:direct-2291:88213-88215'

    const dismissed = intake.dismiss(id)

    expect(dismissed.state).toBe('dismissed')
    expect(memory.state().dismissedRefs).toEqual(
      dismissed.origin.refs.map((ref) => intakeRefKey(dismissed.origin, ref))
    )
    expect(() => intake.dismiss(id)).toThrow('intake_candidate_not_dismissable')
  })

  it('refuses a second change to a candidate while one is running', async () => {
    const { intake, memory } = service()
    await runRound(intake)
    const id = 'messenger:direct-2291:88213-88215'
    const asItem = { candidateId: id, as: 'item' as const, date: '2026-10-05' }

    const [first, second] = await Promise.allSettled([intake.accept(asItem), intake.accept(asItem)])

    expect(first.status).toBe('fulfilled')
    expect(second).toMatchObject({
      status: 'rejected',
      reason: expect.objectContaining({ message: expect.stringContaining('intake_candidate_busy') })
    })
    expect(memory.items).toHaveLength(1)

    const revert = intake.revert({ candidateId: id })
    expect(() => intake.dismiss(id)).toThrow('intake_candidate_busy')
    await expect(intake.accept(asItem)).rejects.toThrow('intake_candidate_busy')
    await revert
    expect(memory.items).toHaveLength(0)
    // The guard is released once a change settles, even a failed one.
    await expect(intake.revert({ candidateId: id })).rejects.toThrow('not_revertible')
    await expect(intake.accept(asItem)).resolves.toMatchObject({
      candidate: { state: 'registered' }
    })
  })

  it('reverts what a round registered and reports what it could not', async () => {
    const { intake, memory } = service()
    const round = await runRound(intake)
    await intake.accept({ candidateId: 'messenger:direct-2291:88213-88215#item0' })
    await intake.accept({ candidateId: 'mail:mailbox-Inbox:31894#item0', date: '2026-10-05' })
    memory.items[1].intakeProvenance = undefined

    const reverted = await intake.revertRound(round.id)

    expect(reverted.reverted.map((entry) => entry.candidate.id)).toEqual([
      'messenger:direct-2291:88213-88215#item0'
    ])
    expect(reverted.failed).toMatchObject([
      {
        candidateId: 'mail:mailbox-Inbox:31894#item0',
        message: expect.stringContaining('not_owned')
      }
    ])
  })
  it('still pulls when the session probe rejects, and records the session as unknown (R4-2)', async () => {
    const commands: string[] = []
    const memory = createMemoryIntake({ connectorPath: FAKE_CONNECTOR })
    const intake = new IntakeService({
      store: memory,
      ops: memory,
      runConnector: async (request) => {
        commands.push(String(request.args[0]))
        if (request.args[0] === 'status') {
          throw new Error('spawn exploded')
        }
        return fixtureRunner(async () => result(readIntakeFixture('pull-partial.json'), 20))(
          request
        )
      }
    })

    const probing = intake.status({ probe: true })
    await vi.waitFor(() => expect(commands).toEqual(['status']))
    intake.runNow()
    const status = await probing
    const round = await intake.waitForRunningRound()

    expect(status.connector).toMatchObject({
      ok: true,
      value: { state: 'unknown', error: { kind: 'internal' } }
    })
    expect(status.session).toMatchObject({ state: 'unknown', errorKind: 'internal' })
    expect(commands).toEqual(['status', 'pull', 'ack'])
    expect(round).toMatchObject({ outcome: 'partial', acked: true })
  })

  it('does not let a probe that never ends hold a round or a status call (R4-3)', async () => {
    const commands: string[] = []
    const memory = createMemoryIntake({ connectorPath: FAKE_CONNECTOR })
    const intake = new IntakeService({
      store: memory,
      ops: memory,
      roundConnectorWaitMs: 50,
      statusProbeCapMs: 50,
      runConnector: async (request) => {
        commands.push(String(request.args[0]))
        return request.args[0] === 'status'
          ? new Promise<ConnectorRunResult>(() => {})
          : fixtureRunner(async () => result(readIntakeFixture('pull-partial.json'), 20))(request)
      }
    })

    const status = await intake.status({ probe: true })
    intake.runNow()
    const round = await intake.waitForRunningRound()

    expect(status.connector).toMatchObject({ ok: true, value: { state: 'unknown' } })
    expect(status.session).toMatchObject({ state: 'unknown', errorKind: 'timeout' })
    expect(commands).toEqual(['status', 'pull', 'ack'])
    expect(round).toMatchObject({ outcome: 'partial' })
  })

  it('tells listeners when a round starts and ends and when the pending count moves', async () => {
    const events: IntakeChangedEvent[] = []
    const memory = createMemoryIntake({ connectorPath: FAKE_CONNECTOR })
    const intake = new IntakeService({
      store: memory,
      ops: memory,
      runConnector: fixtureRunner(async () => result(readIntakeFixture('pull-partial.json'), 20)),
      onChanged: (event) => {
        events.push(event)
        throw new Error('a broken listener must not break the action')
      }
    })

    const started = intake.runNow()
    await intake.waitForRunningRound()
    intake.dismiss('messenger:direct-2291:88213-88215')

    expect(events.map((event) => [event.reason, event.pendingCount])).toEqual([
      ['round-started', 0],
      ['session-changed', 3],
      ['round-finished', 3],
      ['candidates-changed', 2]
    ])
    expect(events[0].runningRound?.id).toBe(started.id)
    expect(events[2]).toMatchObject({ runningRound: null, round: { id: started.id } })
  })

  it('lists and counts candidates by review tab', async () => {
    const { intake } = service()
    await runRound(intake)
    await intake.accept({ candidateId: 'messenger:direct-2291:88213-88215#item0' })

    expect(intake.listCandidates({ tab: 'registered' }).map((row) => row.state)).toEqual([
      'registered'
    ])
    expect(intake.listCandidates({ tab: 'excluded' })).toHaveLength(1)
    expect((await intake.status()).tabCounts).toEqual({
      pending: 2,
      registered: 1,
      excluded: 1,
      reverted: 0
    })
  })
})
