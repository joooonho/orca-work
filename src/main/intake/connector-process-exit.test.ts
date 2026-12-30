import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { interpretStatusRun } from './connector-output'
import { IntakeService } from './intake-service'
import { createMemoryIntake } from './intake-test-doubles'
import {
  CONNECTOR_EXIT_SETTLE_GRACE_MS,
  killRunningConnectors,
  runConnectorProcess
} from './connector-process'

const FAKE_CONNECTOR = fileURLToPath(
  new URL('./__fixtures__/fake-portal-connector.mjs', import.meta.url)
)

let dir: string
let pidFile: string

function runFake(step: Record<string, unknown>, timeoutMs = 30_000) {
  return runConnectorProcess({
    executablePath: process.execPath,
    args: [FAKE_CONNECTOR, 'status'],
    timeoutMs,
    env: {
      ...process.env,
      FAKE_PORTAL_CONNECTOR_PIDS: pidFile,
      FAKE_PORTAL_CONNECTOR_SCENARIO: JSON.stringify({ status: step })
    }
  })
}

function grandchildPids(): number[] {
  return readFileSync(pidFile, 'utf8').trim().split('\n').map(Number)
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

// Why generous: a full test run loads the machine, and these only guard against hanging forever.
async function waitUntilDead(pid: number): Promise<boolean> {
  for (let attempt = 0; attempt < 200 && isAlive(pid); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return !isAlive(pid)
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'orca-intake-connector-'))
  pidFile = join(dir, 'pids')
})

afterEach(() => {
  try {
    for (const pid of grandchildPids()) {
      if (isAlive(pid)) {
        process.kill(pid, 'SIGKILL')
      }
    }
  } catch {
    /* no grandchild in this test */
  }
  rmSync(dir, { recursive: true, force: true })
})

// Why POSIX only: process groups and an inherited stdout pipe are what these cases are about.
describe.skipIf(process.platform === 'win32')(
  'a connector whose grandchild holds stdout (N7)',
  () => {
    it('settles on the exit code shortly after exit and ends the grandchild left in its group', async () => {
      const started = Date.now()
      const run = await runFake({ orphan: 'group', stdoutFile: './status-authenticated.json' })

      expect(run).toMatchObject({ exitCode: 0, timedOut: false })
      expect(Date.now() - started).toBeLessThan(CONNECTOR_EXIT_SETTLE_GRACE_MS + 10_000)
      expect(interpretStatusRun(run)).toMatchObject({ ok: true, value: { state: 'authenticated' } })
      expect(await waitUntilDead(grandchildPids()[0])).toBe(true)
    })

    it('still settles after a timeout when a grandchild that left the group keeps the pipe open', async () => {
      const started = Date.now()
      const run = await runFake({ orphan: 'escaped', hang: true }, 300)

      expect(run).toMatchObject({ exitCode: null, timedOut: true })
      expect(interpretStatusRun(run)).toMatchObject({ ok: true, value: { state: 'unknown' } })
      expect(Date.now() - started).toBeLessThan(
        300 + 2_000 + CONNECTOR_EXIT_SETTLE_GRACE_MS + 10_000
      )
    })

    it('ends a running connector and its group when the app quits', async () => {
      const running = runFake({ orphan: 'group', hang: true }, 60_000)
      await expect
        .poll(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim().length > 0, {
          timeout: 15_000
        })
        .toBe(true)

      expect(killRunningConnectors()).toBe(1)

      const run = await running
      expect(run).toMatchObject({ exitCode: null, timedOut: false })
      expect(await waitUntilDead(grandchildPids()[0])).toBe(true)
      expect(killRunningConnectors()).toBe(0)
    })

    it('frees the connector for the next round after a probe whose grandchild never closes stdout (with R4-3)', async () => {
      const commands: string[] = []
      const memory = createMemoryIntake({ connectorPath: FAKE_CONNECTOR })
      const intake = new IntakeService({
        store: memory,
        ops: memory,
        runConnector: (request) => {
          commands.push(String(request.args[0]))
          return runConnectorProcess({
            ...request,
            executablePath: process.execPath,
            args: [FAKE_CONNECTOR, ...request.args],
            // The probe's real limit is 25 s; a short one keeps the test quick.
            timeoutMs: request.args[0] === 'status' ? 300 : request.timeoutMs,
            env: {
              ...process.env,
              FAKE_PORTAL_CONNECTOR_PIDS: pidFile,
              FAKE_PORTAL_CONNECTOR_SCENARIO: JSON.stringify({
                status: { orphan: 'escaped', hang: true },
                pull: { exit: 20, stdoutFile: './pull-partial.json' },
                ack: { stdoutFile: './ack-advanced.json' }
              })
            }
          })
        }
      })

      const status = await intake.status({ probe: true })
      intake.runNow()
      const round = await intake.waitForRunningRound()

      expect(status.connector).toMatchObject({ ok: true, value: { state: 'unknown' } })
      expect(commands).toEqual(['status', 'pull', 'ack'])
      expect(round).toMatchObject({ outcome: 'partial', acked: true })
    })
  }
)
