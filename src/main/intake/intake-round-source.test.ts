import { describe, expect, it, vi } from 'vitest'
import { fileURLToPath } from 'node:url'
import type { IntakeChangedEvent } from '../../shared/intake-hub-types'
import type { ConnectorRunner, ConnectorRunRequest, ConnectorRunResult } from './connector-process'
import { IntakeService } from './intake-service'
import { createMemoryIntake, readIntakeFixture } from './intake-test-doubles'

const FAKE_CONNECTOR = fileURLToPath(
  new URL('./__fixtures__/fake-portal-connector.mjs', import.meta.url)
)

function result(stdout: string, exitCode = 0): ConnectorRunResult {
  return { exitCode, stdout, stderr: '', timedOut: false, spawnError: null, durationMs: 1 }
}

const PULLED = (): Promise<ConnectorRunResult> =>
  Promise.resolve(result(readIntakeFixture('pull-partial.json'), 20))

// Why: a portal-connector built before `pull --source` answers the flag with a usage error and exit 2.
const OLD_CONNECTOR = (request: ConnectorRunRequest): Promise<ConnectorRunResult> =>
  request.args.includes('--source')
    ? Promise.resolve(
        result(
          JSON.stringify({
            error: { kind: 'usage', message: 'pull 가 모르는 인자입니다: --source' }
          }),
          2
        )
      )
    : PULLED()

function service(pull: (request: ConnectorRunRequest) => Promise<ConnectorRunResult>) {
  const memory = createMemoryIntake({ connectorPath: FAKE_CONNECTOR })
  const calls: string[][] = []
  const events: IntakeChangedEvent[] = []
  const runConnector: ConnectorRunner = async (request) => {
    calls.push([...request.args])
    switch (request.args[0]) {
      case 'pull':
        return pull(request)
      case 'ack':
        return result(readIntakeFixture('ack-advanced.json'))
      default:
        return result(readIntakeFixture('status-authenticated.json'))
    }
  }
  const intake = new IntakeService({
    store: memory,
    ops: memory,
    runConnector,
    onChanged: (event) => events.push(event)
  })
  return { memory, calls, events, intake }
}

describe('a round limited to one source', () => {
  it('pulls only that source and records it on the running and the finished round', async () => {
    const { memory, calls, events, intake } = service(PULLED)

    const started = intake.runNow({ source: 'mail' })

    expect(started).toMatchObject({ source: 'mail', alreadyRunning: false })
    expect(intake.getRunningRound()).toMatchObject({ id: started.id, source: 'mail' })
    expect(events[0]).toMatchObject({ reason: 'round-started', runningRound: { source: 'mail' } })
    const round = await intake.waitForRunningRound()
    expect(round).toMatchObject({ id: started.id, source: 'mail', outcome: 'partial' })
    expect(calls.filter((args) => args[0] === 'pull')).toEqual([
      ['pull', '--json', '--source', 'mail']
    ])
    expect(memory.state().rounds.at(-1)).toMatchObject({ id: started.id, source: 'mail' })
  })

  it('reads both sources when no source is given, as before', async () => {
    const { calls, intake } = service(PULLED)

    const started = intake.runNow()
    const round = await intake.waitForRunningRound()

    expect(started).not.toHaveProperty('source')
    expect(round).not.toHaveProperty('source')
    expect(calls.filter((args) => args[0] === 'pull')).toEqual([['pull', '--json']])
  })

  it('keeps a mail round from starting while a messenger round runs', async () => {
    let release: (value: ConnectorRunResult) => void = () => {}
    let pulls = 0
    const { intake } = service(() => {
      pulls += 1
      return new Promise((resolve) => (release = resolve))
    })

    const messenger = intake.runNow({ source: 'messenger' })
    const mail = intake.runNow({ source: 'mail' })

    expect(mail).toEqual({ ...messenger, alreadyRunning: true })
    expect(mail.source).toBe('messenger')
    await vi.waitFor(() => expect(pulls).toBe(1))
    release(result(readIntakeFixture('pull-partial.json'), 20))
    await intake.waitForRunningRound()
    expect(pulls).toBe(1)
    expect(intake.listRounds().map((round) => [round.id, round.source])).toEqual([
      [messenger.id, 'messenger']
    ])
  })

  it('fails the round, not the app, when the connector does not know --source', async () => {
    const { calls, events, intake } = service(OLD_CONNECTOR)

    const started = intake.runNow({ source: 'messenger' })
    const round = await intake.waitForRunningRound()

    expect(round).toMatchObject({
      id: started.id,
      source: 'messenger',
      outcome: 'failed',
      exitCode: 2,
      acked: false,
      errors: [{ kind: 'usage' }]
    })
    expect(round?.errors?.[0].message).toContain('pull 가 모르는 인자입니다: --source')
    expect(round?.errors?.[0].message).toContain('may not support `pull --source`')
    expect(calls.some((args) => args[0] === 'ack')).toBe(false)
    expect(intake.getRunningRound()).toBeNull()
    expect((await intake.status()).runningRound).toBeNull()
    expect(events.at(-1)).toMatchObject({ reason: 'round-finished', runningRound: null })
    expect(intake.listRounds()[0]).toMatchObject({ id: started.id, outcome: 'failed' })

    // The same connector still reads both sources from the header's Check now.
    const both = intake.runNow()
    expect(both.alreadyRunning).toBe(false)
    expect(await intake.waitForRunningRound()).toMatchObject({ id: both.id, outcome: 'partial' })
  })
})
