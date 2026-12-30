import { describe, expect, it } from 'vitest'
import type { ConnectorOutcome } from './connector-output'
import { IntakeConnectorLane } from './intake-connector-lane'

function ok<T>(value: T): ConnectorOutcome<T> {
  return { ok: true, exitCode: 0, value }
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((done) => (resolve = done))
  return { promise, resolve }
}

describe('IntakeConnectorLane', () => {
  it('runs one command at a time, in order', async () => {
    const lane = new IntakeConnectorLane(() => false)
    const order: string[] = []
    const first = deferred<ConnectorOutcome<string>>()
    const a = lane.run(
      () => {
        order.push('a')
        return first.promise
      },
      { waitMs: 5_000 }
    )
    const b = lane.run(
      async () => {
        order.push('b')
        return ok('b')
      },
      { waitMs: 5_000 }
    )
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(order).toEqual(['a'])

    first.resolve(ok('a'))
    expect(await a).toMatchObject({ ok: true, value: 'a' })
    expect(await b).toMatchObject({ ok: true, value: 'b' })
    expect(order).toEqual(['a', 'b'])
  })

  it('answers busy when a queued command does not get its turn in time, and then never runs it', async () => {
    const lane = new IntakeConnectorLane(() => false)
    const first = deferred<ConnectorOutcome<string>>()
    let ranLate = false
    void lane.run(() => first.promise, { waitMs: 5_000 })

    const late = await lane.run(
      async () => {
        ranLate = true
        return ok('late')
      },
      { waitMs: 20 }
    )

    expect(late).toMatchObject({ ok: false, errorKind: 'busy' })
    first.resolve(ok('first'))
    await lane.settled(1_000)
    expect(ranLate).toBe(false)
  })

  it('refuses at once while a round runs, and turns away queued commands when a round starts', async () => {
    let roundRunning = false
    const lane = new IntakeConnectorLane(() => roundRunning)
    const first = deferred<ConnectorOutcome<string>>()
    void lane.run(() => first.promise, { waitMs: 5_000 })
    const queued = lane.run(async () => ok('queued'), { waitMs: 5_000 })

    roundRunning = true
    expect(await lane.run(async () => ok('now'), { waitMs: 5_000 })).toMatchObject({
      ok: false,
      errorKind: 'round-running'
    })
    first.resolve(ok('first'))
    expect(await queued).toMatchObject({ ok: false, errorKind: 'round-running' })
  })

  it('reads a rejected command as a failure and keeps the queue moving (R4-2)', async () => {
    const lane = new IntakeConnectorLane(() => false)
    const failed = await lane.run(
      async () => {
        throw new Error('spawn exploded')
      },
      { waitMs: 1_000 }
    )
    expect(failed).toMatchObject({ ok: false, errorKind: 'internal', message: 'spawn exploded' })
    expect(await lane.run(async () => ok('next'), { waitMs: 1_000 })).toMatchObject({ ok: true })
  })

  it('lets a round go after its cap even when a command never ends (R4-3)', async () => {
    const lane = new IntakeConnectorLane(() => false)
    void lane.run(() => new Promise<ConnectorOutcome<string>>(() => {}), { waitMs: 1_000 })
    const started = Date.now()

    await lane.settled(50)

    expect(Date.now() - started).toBeLessThan(1_000)
  })

  it('shares one probe between concurrent callers', async () => {
    const lane = new IntakeConnectorLane(() => false)
    let runs = 0
    const answer = deferred<ConnectorOutcome<string>>()
    const job = () => {
      runs += 1
      return answer.promise
    }
    const first = lane.probe(job, { waitMs: 1_000 })
    const second = lane.probe(job, { waitMs: 1_000 })
    answer.resolve(ok('session'))

    expect(await first).toBe(await second)
    expect(runs).toBe(1)
  })
})
