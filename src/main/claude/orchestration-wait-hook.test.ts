import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makePaneKey } from '../../shared/stable-pane-id'
import { AgentHookServer } from '../agent-hooks/server'
import { OrchestrationDb } from '../runtime/orchestration/db'
import { OrchestrationWakeDelivery } from '../runtime/orchestration-wake-delivery'
import {
  applyClaudeOrchestrationWaitHooks,
  CLAUDE_ORCHESTRATION_WAIT_TIMEOUT_SECONDS,
  getClaudeOrchestrationWaitScript,
  removeClaudeOrchestrationWaitHooks
} from './orchestration-wait-hook'

const PANE = makePaneKey('tab-1', '11111111-1111-4111-8111-111111111111')
const HANDLE = 'term_receiver'

type Waiter = {
  child: ChildProcess
  done: Promise<{ code: number | null; stdout: string }>
}

async function waitFor(condition: () => boolean, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error('timed out waiting for condition')
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

describe('applyClaudeOrchestrationWaitHooks', () => {
  it('adds one asyncRewake waiter to Stop, UserPromptSubmit and SessionStart, idempotently', () => {
    const command = "/bin/sh '/home/u/.orca/agent-hooks/claude-orchestration-wait.sh'"
    const user = { hooks: [{ type: 'command' as const, command: 'echo user' }] }
    const once = applyClaudeOrchestrationWaitHooks({ hooks: { Stop: [user] } }, command)
    const twice = applyClaudeOrchestrationWaitHooks(once, command)
    expect(twice).toEqual(once)
    for (const event of ['Stop', 'UserPromptSubmit', 'SessionStart']) {
      const waiters = (twice.hooks?.[event] ?? []).flatMap((definition) =>
        (definition.hooks ?? []).filter((hook) => hook.command === command)
      )
      expect(waiters).toEqual([
        {
          type: 'command',
          command,
          asyncRewake: true,
          timeout: CLAUDE_ORCHESTRATION_WAIT_TIMEOUT_SECONDS
        }
      ])
    }
    expect(twice.hooks?.Stop?.[0]).toEqual(user)

    const removed = removeClaudeOrchestrationWaitHooks(twice)
    expect(removed.changed).toBe(true)
    expect(removed.config.hooks).toEqual({ Stop: [user] })
  })
})

// Why: these tests spawn /bin/sh and real servers; a fully loaded parallel run can stretch them well past 5s.
describe.skipIf(process.platform === 'win32')(
  'Claude orchestration wait script',
  { timeout: 60_000 },
  () => {
    let dir: string
    let scriptPath: string
    const children: ChildProcess[] = []

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'orca-claude-wait-'))
      scriptPath = join(dir, 'claude-orchestration-wait.sh')
      writeFileSync(scriptPath, getClaudeOrchestrationWaitScript(), { mode: 0o755 })
    })

    afterEach(() => {
      for (const child of children.splice(0)) {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill('SIGKILL')
        }
      }
      rmSync(dir, { recursive: true, force: true })
    })

    function startWaiter(
      env: Record<string, string>,
      payload = JSON.stringify({ session_id: 'session-1', hook_event_name: 'Stop', cwd: dir })
    ): Waiter {
      const child = spawn('/bin/sh', [scriptPath], {
        env: { PATH: process.env.PATH ?? '/usr/bin:/bin', ...env }
      })
      children.push(child)
      let stdout = ''
      child.stdout?.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8')
      })
      const done = new Promise<{ code: number | null; stdout: string }>((resolve, reject) => {
        child.on('error', reject)
        child.on('close', (code) => resolve({ code, stdout }))
      })
      child.stdin?.end(payload)
      return { child, done }
    }

    describe('against the Orca hook server', () => {
      let server: AgentHookServer
      let db: OrchestrationDb
      let delivery: OrchestrationWakeDelivery
      let env: Record<string, string>

      beforeEach(async () => {
        server = new AgentHookServer()
        db = new OrchestrationDb(':memory:')
        const polls = server.getOrchestrationWakePolls()
        delivery = new OrchestrationWakeDelivery({
          getStore: () => db,
          polls,
          // Why: long enough for a loaded test run to post the UserPromptSubmit, short enough to watch a revert.
          confirmTimeoutMs: 1_500
        })
        // Why: the same wiring OrcaRuntime.attachOrchestrationWakePolls installs, minus pane resolution.
        server.setOrchestrationWakeListener({
          onPollOpened: (paneKey) => {
            delivery.tryWake(HANDLE, paneKey)
          },
          onClaudeHook: (event) => {
            if (event.hookEventName === 'UserPromptSubmit') {
              delivery.observeUserPrompt(event.paneKey, event.prompt)
            }
          }
        })
        await server.start({ env: 'production' })
        const ptyEnv = server.buildPtyEnv()
        env = {
          ORCA_AGENT_HOOK_PORT: ptyEnv.ORCA_AGENT_HOOK_PORT,
          ORCA_AGENT_HOOK_TOKEN: ptyEnv.ORCA_AGENT_HOOK_TOKEN,
          ORCA_PANE_KEY: PANE,
          ORCA_TAB_ID: 'tab-1'
        }
      })

      afterEach(() => {
        server.stop()
        delivery.dispose()
      })

      const postUserPrompt = (prompt: string): Promise<Response> =>
        fetch(`http://127.0.0.1:${env.ORCA_AGENT_HOOK_PORT}/hook/claude`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'X-Orca-Agent-Hook-Token': env.ORCA_AGENT_HOOK_TOKEN
          },
          body: new URLSearchParams({
            paneKey: PANE,
            tabId: 'tab-1',
            payload: JSON.stringify({
              session_id: 'session-1',
              hook_event_name: 'UserPromptSubmit',
              prompt
            })
          }).toString()
        })

      it('prints the queued messages and exits 2, then UserPromptSubmit stamps delivered_at', async () => {
        const waiter = startWaiter(env)
        const polls = server.getOrchestrationWakePolls()
        await waitFor(() => polls.hasOpenPoll(PANE))
        expect(polls.isRegistered(PANE)).toBe(true)

        const message = db.insertMessage({ from: 'term_pm', to: HANDLE, subject: 'next step' })
        const sentAt = Date.now()
        expect(delivery.tryWake(HANDLE, PANE)).toBe(true)
        const result = await waiter.done
        const wakeMs = Date.now() - sentAt

        expect(result.code).toBe(2)
        expect(result.stdout).toContain('--- Orchestration Messages (1) ---')
        expect(result.stdout).toContain(`--id ${message.id}`)
        // Why: ~50ms when run alone; this only guards against a hang, since a saturated parallel run stretches spawns.
        expect(wakeMs).toBeLessThan(20_000)
        expect(db.getMessageById(message.id)?.delivered_at).toBeNull()

        // Why: the woken turn's UserPromptSubmit carries the waiter's stdout inside a task-notification.
        await postUserPrompt(
          `<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "Stop": ${result.stdout}\n</system-reminder>`
        )
        expect(db.getMessageById(message.id)?.delivered_at).not.toBeNull()
        expect(db.getMessageById(message.id)?.read).toBe(0)
      })

      it('releases instead of re-polling when the wake request is unreadable', async () => {
        const response = await fetch(
          `http://127.0.0.1:${env.ORCA_AGENT_HOOK_PORT}/orchestration/wake`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              'X-Orca-Agent-Hook-Token': env.ORCA_AGENT_HOOK_TOKEN
            },
            // Why: over the hook body cap; a 204 here would send the waiter into a tight re-poll loop.
            body: `paneKey=${encodeURIComponent(PANE)}&payload=${'x'.repeat(1_100_000)}`
          }
        ).catch(() => null)
        if (response) {
          expect(response.status).toBe(409)
        }
        expect(server.getOrchestrationWakePolls().isRegistered(PANE)).toBe(false)
      })

      it('delivers a message that was already queued as soon as the poll opens', async () => {
        const message = db.insertMessage({ from: 'term_pm', to: HANDLE, subject: 'queued' })
        const result = await startWaiter(env).done
        expect(result.code).toBe(2)
        expect(result.stdout).toContain(message.id)
      })

      it('releases the older waiter quietly when a newer one polls for the same pane', async () => {
        const polls = server.getOrchestrationWakePolls()
        const older = startWaiter(env)
        await waitFor(() => polls.hasOpenPoll(PANE))
        const newer = startWaiter(env)

        const olderResult = await older.done
        expect(olderResult).toEqual({ code: 0, stdout: '' })
        await waitFor(() => polls.hasOpenPoll(PANE))
        expect(newer.child.exitCode).toBeNull()

        newer.child.kill('SIGTERM')
        const newerResult = await newer.done
        expect(newerResult).toEqual({ code: 0, stdout: '' })
        // Why: the trap kills the in-flight curl, so the server sees the poll hang up instead of a lingering orphan.
        await waitFor(() => !polls.hasOpenPoll(PANE))
      })

      it('stays silent when its claude is gone and leaves the message to be re-queued', async () => {
        const polls = server.getOrchestrationWakePolls()
        const outFile = join(dir, 'orphan.out')
        // Why: model Claude's wrapper shell; SIGKILLing it leaves the waiter running with a dead parent.
        const wrapper = spawn(
          '/bin/sh',
          [
            '-c',
            'printf \'%s\' "$2" | /bin/sh "$0" > "$1"',
            scriptPath,
            outFile,
            '{"session_id":"session-1"}'
          ],
          { env: { PATH: process.env.PATH ?? '/usr/bin:/bin', ...env } }
        )
        children.push(wrapper)
        await waitFor(() => polls.hasOpenPoll(PANE))
        // Why: 'exit', not 'close': the orphaned waiter still holds the wrapper's stderr pipe.
        const exited = new Promise((resolve) => wrapper.on('exit', resolve))
        wrapper.kill('SIGKILL')
        await exited

        const message = db.insertMessage({ from: 'term_pm', to: HANDLE, subject: 'orphan bait' })
        expect(delivery.tryWake(HANDLE, PANE)).toBe(true)
        await waitFor(() => !delivery.isInFlight(message.id), 8_000)

        expect(readFileSync(outFile, 'utf8')).toBe('')
        expect(db.getMessageById(message.id)?.delivered_at).toBeNull()
      })
    })

    it('exits 0 without output when this Orca build has no wake route (older Orca, 404)', async () => {
      const legacy: Server = createServer((req, res) => {
        req.resume()
        req.on('end', () => {
          res.writeHead(404)
          res.end()
        })
      })
      await new Promise<void>((resolve) => legacy.listen(0, '127.0.0.1', resolve))
      const address = legacy.address()
      const port = typeof address === 'object' && address ? address.port : 0
      try {
        const result = await startWaiter({
          ORCA_AGENT_HOOK_PORT: String(port),
          ORCA_AGENT_HOOK_TOKEN: 'token',
          ORCA_PANE_KEY: PANE
        }).done
        expect(result).toEqual({ code: 0, stdout: '' })
      } finally {
        await new Promise<void>((resolve) => legacy.close(() => resolve()))
      }
    })

    it('re-polls after an empty poll window and prints what the next poll returns', async () => {
      let polls = 0
      const fake: Server = createServer((req, res) => {
        req.resume()
        req.on('end', () => {
          polls += 1
          if (polls === 1) {
            res.writeHead(204)
            res.end()
            return
          }
          res.writeHead(200, { 'Content-Type': 'text/plain' })
          res.end('BANNER msg_abc')
        })
      })
      await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve))
      const address = fake.address()
      const port = typeof address === 'object' && address ? address.port : 0
      try {
        const result = await startWaiter({
          ORCA_AGENT_HOOK_PORT: String(port),
          ORCA_AGENT_HOOK_TOKEN: 'token',
          ORCA_PANE_KEY: PANE
        }).done
        expect(polls).toBe(2)
        expect(result).toEqual({ code: 2, stdout: 'BANNER msg_abc' })
      } finally {
        await new Promise<void>((resolve) => fake.close(() => resolve()))
      }
    })

    it('keeps an idle session attached across an Orca hook-server restart', async () => {
      const userDataPath = join(dir, 'user-data')
      const first = new AgentHookServer()
      await first.start({ env: 'production', userDataPath })
      const firstEnv = first.buildPtyEnv()
      const waiter = startWaiter({
        ORCA_AGENT_HOOK_PORT: firstEnv.ORCA_AGENT_HOOK_PORT,
        ORCA_AGENT_HOOK_TOKEN: firstEnv.ORCA_AGENT_HOOK_TOKEN,
        ORCA_AGENT_HOOK_ENDPOINT: firstEnv.ORCA_AGENT_HOOK_ENDPOINT,
        ORCA_PANE_KEY: PANE
      })
      await waitFor(() => first.getOrchestrationWakePolls().hasOpenPoll(PANE))
      first.stop()

      const second = new AgentHookServer()
      try {
        await new Promise((resolve) => setTimeout(resolve, 500))
        // Why: the restarted app rewrites the same endpoint file with a new port and token.
        await second.start({ env: 'production', userDataPath })
        const polls = second.getOrchestrationWakePolls()
        await waitFor(() => polls.hasOpenPoll(PANE), 20_000)
        expect(polls.isRegistered(PANE)).toBe(true)
        expect(polls.deliver(PANE, 'BANNER msg_after_restart')).toBe(true)
        expect(await waiter.done).toEqual({ code: 2, stdout: 'BANNER msg_after_restart' })
      } finally {
        second.stop()
      }
    })

    it('re-attaches to a restarted Orca after a shutdown notice instead of exiting', async () => {
      const listen = (server: Server): Promise<number> =>
        new Promise((resolve) =>
          server.listen(0, '127.0.0.1', () => {
            const address = server.address()
            resolve(typeof address === 'object' && address ? address.port : 0)
          })
        )
      const endpointFile = join(dir, 'endpoint.env')
      // Why: write-then-rename like the app, so the waiter never sources a half-written file.
      const writeEndpoint = (port: number, token: string): void => {
        writeFileSync(
          `${endpointFile}.tmp`,
          `ORCA_AGENT_HOOK_PORT=${port}\nORCA_AGENT_HOOK_TOKEN=${token}\n`
        )
        renameSync(`${endpointFile}.tmp`, endpointFile)
      }
      const restarted: { token: string | undefined }[] = []
      let oldOrcaPolled = false
      const oldOrca: Server = createServer((req, res) => {
        req.resume()
        req.on('end', () => {
          oldOrcaPolled = true
          // Why: AgentHookServer.stop() answers open polls this way before the app quits.
          res.writeHead(503)
          res.end()
          oldOrca.close()
        })
      })
      const newOrca: Server = createServer((req, res) => {
        req.resume()
        req.on('end', () => {
          restarted.push({ token: req.headers['x-orca-agent-hook-token'] as string | undefined })
          res.writeHead(200, { 'Content-Type': 'text/plain' })
          res.end('BANNER after restart')
        })
      })
      writeEndpoint(await listen(oldOrca), 'old-token')
      const waiter = startWaiter({
        ORCA_AGENT_HOOK_ENDPOINT: endpointFile,
        ORCA_PANE_KEY: PANE
      })
      try {
        await waitFor(() => oldOrcaPolled, 20_000)
        // Why: model the gap while the app restarts; the waiter keeps retrying the stale endpoint.
        await new Promise((resolve) => setTimeout(resolve, 2_500))
        expect(waiter.child.exitCode).toBeNull()
        writeEndpoint(await listen(newOrca), 'new-token')

        const result = await waiter.done
        expect(result).toEqual({ code: 2, stdout: 'BANNER after restart' })
        expect(restarted[0]?.token).toBe('new-token')
      } finally {
        await new Promise<void>((resolve) => newOrca.close(() => resolve()))
      }
    })

    it('exits 0 at once outside an Orca pane or when Orca is unreachable', async () => {
      expect(await startWaiter({}).done).toEqual({ code: 0, stdout: '' })
      const closed: Server = createServer()
      await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve))
      const address = closed.address()
      const port = typeof address === 'object' && address ? address.port : 0
      await new Promise<void>((resolve) => closed.close(() => resolve()))
      expect(
        await startWaiter({
          ORCA_AGENT_HOOK_PORT: String(port),
          ORCA_AGENT_HOOK_TOKEN: 'token',
          ORCA_PANE_KEY: PANE
        }).done
      ).toEqual({ code: 0, stdout: '' })
    })
  }
)
