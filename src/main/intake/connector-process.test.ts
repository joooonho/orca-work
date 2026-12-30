import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { fileURLToPath } from 'node:url'
import { INTAKE_CONNECTOR_STATUS_TIMEOUT_MS } from '../../shared/intake-timeouts'
import { createConnectorCommands } from './connector-commands'
import {
  classifyConnectorExit,
  interpretAckRun,
  interpretPullRun,
  interpretStatusRun
} from './connector-output'
import {
  CONNECTOR_EXIT_SETTLE_GRACE_MS,
  killRunningConnectors,
  runConnectorProcess,
  type ConnectorRunRequest,
  type ConnectorRunResult
} from './connector-process'

const FAKE_CONNECTOR = fileURLToPath(
  new URL('./__fixtures__/fake-portal-connector.mjs', import.meta.url)
)

type Step = {
  exit?: number
  stdout?: unknown
  stdoutFile?: string
  raw?: string
  hang?: boolean
  unknownFlags?: string[]
}

// Why: node runs the fake connector on every platform, including Windows where a .mjs is not executable.
function runFake(command: string[], scenario: Record<string, Step>, timeoutMs = 10_000) {
  return runConnectorProcess({
    executablePath: process.execPath,
    args: [FAKE_CONNECTOR, ...command],
    timeoutMs,
    env: { ...process.env, FAKE_PORTAL_CONNECTOR_SCENARIO: JSON.stringify(scenario) }
  })
}

// Why: the timeout fires only once the connector is judging, so a slow node start cannot race it.
async function runPastTimeoutWhileJudging(command: string): Promise<ConnectorRunResult> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  onTestFinished(() => {
    vi.useRealTimers()
    killRunningConnectors()
  })
  let judging = (): void => {}
  const startedJudging = new Promise<void>((resolve) => {
    judging = resolve
  })
  const running = runConnectorProcess({
    executablePath: process.execPath,
    args: [FAKE_CONNECTOR, command],
    timeoutMs: 700,
    env: {
      ...process.env,
      FAKE_PORTAL_CONNECTOR_SCENARIO: JSON.stringify({ [command]: { hang: true } })
    },
    onStderr: (chunk) => {
      if (chunk.includes('still judging')) {
        judging()
      }
    }
  })
  await startedJudging
  vi.advanceTimersByTime(700)
  return running
}

describe('classifyConnectorExit', () => {
  it('maps every documented exit code', () => {
    expect(classifyConnectorExit(0)).toBe('ok')
    expect(classifyConnectorExit(20)).toBe('partial')
    expect(classifyConnectorExit(10)).toBe('auth-required')
    expect(classifyConnectorExit(2)).toBe('usage')
    expect(classifyConnectorExit(1)).toBe('failed')
    expect(classifyConnectorExit(137)).toBe('failed')
    expect(classifyConnectorExit(null)).toBe('failed')
  })
})

describe('connector process and output', () => {
  it('reads a partial pull (exit 20) and streams stderr', async () => {
    const onStderr = vi.fn()
    const run = await runConnectorProcess({
      executablePath: process.execPath,
      args: [FAKE_CONNECTOR, 'pull', '--json'],
      timeoutMs: 10_000,
      env: {
        ...process.env,
        FAKE_PORTAL_CONNECTOR_SCENARIO: JSON.stringify({
          pull: { exit: 20, stdoutFile: './pull-partial.json' }
        })
      },
      onStderr
    })

    const outcome = interpretPullRun(run)
    expect(run.exitCode).toBe(20)
    expect(onStderr).toHaveBeenCalled()
    expect(run.stderr).toContain('[fake-portal-connector] pull started')
    expect(outcome).toMatchObject({ ok: true, exitCode: 20 })
    if (outcome.ok) {
      expect(outcome.value.candidates).toHaveLength(3)
      expect(outcome.value.errors?.[0]).toMatchObject({ kind: 'server', roomRef: 'group-40' })
      expect(outcome.value.cursor).toMatch(/^c1\./)
    }
  })

  it('reads a failure body with the exit code it came with', async () => {
    const auth = interpretPullRun(
      await runFake(['pull'], {
        pull: { exit: 10, stdout: { error: { kind: 'auth-required', message: 'session expired' } } }
      })
    )
    const network = interpretPullRun(
      await runFake(['pull'], {
        pull: { exit: 1, stdout: { error: { kind: 'network', message: 'connection reset' } } }
      })
    )
    const usage = interpretAckRun(
      await runFake(['ack', '--cursor', 'bad'], {
        ack: { exit: 2, stdout: { error: { kind: 'usage', message: 'unreadable cursor' } } }
      })
    )

    expect(auth).toEqual({
      ok: false,
      exitCode: 10,
      exitClass: 'auth-required',
      errorKind: 'auth-required',
      message: 'session expired'
    })
    expect(network).toMatchObject({ exitClass: 'failed', errorKind: 'network' })
    expect(usage).toMatchObject({ exitCode: 2, exitClass: 'usage', errorKind: 'usage' })
  })

  it('fails a round whose contract version is missing or unknown', async () => {
    const report = { read: { rooms: 0, mails: 0 }, candidates: [], excluded: [], cursor: 'c1.e30' }
    const missing = interpretPullRun(await runFake(['pull'], { pull: { stdout: report } }))
    const unknown = interpretPullRun(
      await runFake(['pull'], { pull: { stdout: { ...report, contractVersion: 2 } } })
    )

    expect(missing).toMatchObject({ ok: false, errorKind: 'contract', exitClass: 'failed' })
    expect(unknown).toMatchObject({ ok: false, errorKind: 'contract' })
  })

  it('rejects output that is not JSON or not the contract', async () => {
    const garbage = interpretPullRun(
      await runFake(['pull'], { pull: { raw: 'panic at the portal' } })
    )
    const wrongShape = interpretPullRun(
      await runFake(['pull'], { pull: { stdout: { contractVersion: 1, candidates: 'none' } } })
    )

    expect(garbage).toMatchObject({ ok: false, errorKind: 'invalid-output' })
    expect(wrongShape).toMatchObject({ ok: false, errorKind: 'invalid-output' })
  })

  it('kills a connector that does not answer in time', async () => {
    const run = await runPastTimeoutWhileJudging('pull')
    const outcome = interpretPullRun(run)

    expect(run.timedOut).toBe(true)
    expect(outcome).toMatchObject({ ok: false, exitCode: null, errorKind: 'timeout' })
    if (!outcome.ok) {
      expect(outcome.message).toContain('still judging')
    }
  })

  it('reports a connector that cannot start', async () => {
    const run = await runConnectorProcess({
      executablePath: '/nonexistent/portal-connector',
      args: ['status'],
      timeoutMs: 5_000
    })

    expect(interpretStatusRun(run)).toMatchObject({ ok: false, errorKind: 'spawn' })
  })

  it('reads a logged-out or partly read status as a state, not a failure', async () => {
    const loggedOut = interpretStatusRun(
      await runFake(['status'], {
        status: {
          exit: 10,
          stdout: {
            contractVersion: 1,
            state: 'loggedout',
            account: null,
            sources: [],
            error: { kind: 'auth-required', message: '로그인이 필요합니다' }
          }
        }
      })
    )
    const partial = interpretStatusRun(
      await runFake(['status'], {
        status: {
          exit: 20,
          stdout: {
            contractVersion: 1,
            state: 'authenticated',
            account: 'someone',
            sources: [{ source: 'mail', error: { kind: 'server', message: '500' } }]
          }
        }
      })
    )

    expect(loggedOut).toMatchObject({
      ok: true,
      exitCode: 10,
      value: { state: 'loggedout', account: null }
    })
    expect(partial).toMatchObject({ ok: true, exitCode: 20, value: { state: 'authenticated' } })
  })

  it('reads a busy connector as a failed pull and as an unknown session', async () => {
    const busy = { exit: 1, stdoutFile: './error-busy.json' }
    const pull = interpretPullRun(await runFake(['pull'], { pull: busy }))
    const status = interpretStatusRun(await runFake(['status'], { status: busy }))

    expect(pull).toMatchObject({
      ok: false,
      exitCode: 1,
      exitClass: 'failed',
      errorKind: 'busy',
      message: expect.stringContaining('another portal-connector command')
    })
    expect(status).toMatchObject({
      ok: true,
      exitCode: 1,
      value: { state: 'unknown', error: { kind: 'busy' } }
    })
  })

  it('reads a status probe cut off at its time limit as an unknown session', async () => {
    const status = interpretStatusRun(await runPastTimeoutWhileJudging('status'))

    expect(status).toMatchObject({
      ok: true,
      exitCode: 1,
      value: {
        state: 'unknown',
        error: { kind: 'timeout', message: expect.stringContaining('still judging') }
      }
    })
  })

  it('reads status and ack bodies', async () => {
    const status = interpretStatusRun(
      await runFake(['status'], { status: { stdoutFile: './status-authenticated.json' } })
    )
    const ack = interpretAckRun(
      await runFake(['ack'], { ack: { stdoutFile: './ack-advanced.json' } })
    )

    expect(status).toMatchObject({
      ok: true,
      value: { state: 'authenticated', account: 'someone' }
    })
    expect(ack).toMatchObject({ ok: true, value: { acked: true } })
  })
})

describe('createConnectorCommands', () => {
  it('refuses to run without a configured, existing connector', async () => {
    const run = vi.fn()
    expect(await createConnectorCommands({ connectorPath: null }, run).pull()).toMatchObject({
      ok: false,
      errorKind: 'not-configured'
    })
    expect(
      await createConnectorCommands(
        { connectorPath: '/nonexistent/portal-connector' },
        run
      ).status()
    ).toMatchObject({ ok: false, errorKind: 'connector-missing' })
    expect(run).not.toHaveBeenCalled()
  })

  it('passes the contract arguments and a pull budget long enough for LLM judgement', async () => {
    const requests: ConnectorRunRequest[] = []
    const commands = createConnectorCommands({ connectorPath: FAKE_CONNECTOR }, async (request) => {
      requests.push(request)
      return runFake(request.args as string[], {
        pull: { exit: 20, stdoutFile: './pull-partial.json' },
        ack: { stdoutFile: './ack-advanced.json' }
      })
    })

    await commands.pull()
    await commands.ack('c1.abc')
    await commands.status()

    expect(requests.map((request) => [request.executablePath, request.args])).toEqual([
      [FAKE_CONNECTOR, ['pull', '--json']],
      [FAKE_CONNECTOR, ['ack', '--cursor', 'c1.abc']],
      [FAKE_CONNECTOR, ['status', '--json']]
    ])
    // Why: the probe answers one RPC; with the force kill and exit grace it must end before the 30 s socket idle limit.
    expect(requests[2].timeoutMs).toBe(INTAKE_CONNECTOR_STATUS_TIMEOUT_MS)
    expect(
      INTAKE_CONNECTOR_STATUS_TIMEOUT_MS + 2_000 + CONNECTOR_EXIT_SETTLE_GRACE_MS
    ).toBeLessThan(30_000)
    // Why: 7 sequential LLM judgements of up to 60 s each must fit (N3).
    expect(requests[0].timeoutMs).toBeGreaterThanOrEqual(9 * 60 * 1000)
  })

  it('limits a pull to one source with --source, which an older connector refuses as a usage error', async () => {
    const requests: ConnectorRunRequest[] = []
    const commands = createConnectorCommands({ connectorPath: FAKE_CONNECTOR }, async (request) => {
      requests.push(request)
      return runFake(request.args as string[], {
        pull: { stdoutFile: './pull-partial.json', unknownFlags: ['--source'] }
      })
    })

    expect(await commands.pull({ source: 'mail' })).toMatchObject({
      ok: false,
      exitCode: 2,
      exitClass: 'usage',
      errorKind: 'usage',
      message: 'pull 가 모르는 인자입니다: --source'
    })
    expect(await commands.pull()).toMatchObject({ ok: true, exitCode: 0 })
    expect(requests.map((request) => request.args)).toEqual([
      ['pull', '--json', '--source', 'mail'],
      ['pull', '--json']
    ])
  })

  it.skipIf(process.platform === 'win32')('executes the configured binary directly', async () => {
    const previous = process.env.FAKE_PORTAL_CONNECTOR_SCENARIO
    process.env.FAKE_PORTAL_CONNECTOR_SCENARIO = JSON.stringify({
      status: { stdoutFile: './status-authenticated.json' }
    })
    try {
      const status = await createConnectorCommands(
        { connectorPath: FAKE_CONNECTOR },
        runConnectorProcess
      ).status()
      expect(status).toMatchObject({ ok: true, value: { state: 'authenticated' } })
    } finally {
      if (previous === undefined) {
        delete process.env.FAKE_PORTAL_CONNECTOR_SCENARIO
      } else {
        process.env.FAKE_PORTAL_CONNECTOR_SCENARIO = previous
      }
    }
  })
})
