import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { spawn, type ChildProcess } from 'node:child_process'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makePaneKey } from '../../shared/stable-pane-id'
import { AgentHookServer } from '../agent-hooks/server'
import {
  formatPermissionDecisionOutput,
  ORCHESTRATION_PERMISSION_PATHNAME,
  PERMISSION_HOLD_HOOK_TIMEOUT_SECONDS,
  type PermissionHoldChannel,
  type PermissionHoldRequest
} from '../agent-hooks/orchestration-permission-hold'
import { applyClaudeOrchestrationWaitHooks } from './orchestration-wait-hook'
import { applyManagedHooks, removeManagedHooks } from './hook-settings'
import {
  applyClaudePermissionWaitHooks,
  getClaudePermissionWaitScript,
  removeClaudePermissionWaitHooks
} from './permission-wait-hook'

const PANE = makePaneKey('tab-1', '11111111-1111-4111-8111-111111111111')
const PERMISSION_COMMAND = "/bin/sh '/home/u/.orca/agent-hooks/claude-permission-wait.sh'"
const STATUS_COMMAND = "/bin/sh '/home/u/.orca/agent-hooks/claude-hook.sh'"
const WAIT_COMMAND = "/bin/sh '/home/u/.orca/agent-hooks/claude-orchestration-wait.sh'"
const BASH_PAYLOAD = JSON.stringify({
  session_id: 'session-1',
  hook_event_name: 'PermissionRequest',
  tool_name: 'Bash',
  tool_input: { command: 'touch a.txt' }
})

function permissionEntries(config: { hooks?: Record<string, unknown[]> }): unknown[] {
  return ((config.hooks?.PermissionRequest ?? []) as { hooks?: { command?: string }[] }[]).filter(
    (definition) => (definition.hooks ?? []).some((hook) => hook.command === PERMISSION_COMMAND)
  )
}

describe('applyClaudePermissionWaitHooks', () => {
  it('adds one PermissionRequest hold entry beside the status hook, idempotently', () => {
    const status = applyManagedHooks({}, STATUS_COMMAND, 'claude-hook.sh')
    const once = applyClaudePermissionWaitHooks(status, PERMISSION_COMMAND)
    const twice = applyClaudePermissionWaitHooks(once, PERMISSION_COMMAND)
    expect(twice).toEqual(once)
    expect(permissionEntries(twice)).toEqual([
      {
        matcher: '*',
        hooks: [
          {
            type: 'command',
            command: PERMISSION_COMMAND,
            timeout: PERMISSION_HOLD_HOOK_TIMEOUT_SECONDS
          }
        ]
      }
    ])
    // Why: the status hook keeps its own 10s entry so status updates are never held.
    expect(twice.hooks?.PermissionRequest?.[0]?.hooks?.[0]?.command).toBe(STATUS_COMMAND)

    const removed = removeClaudePermissionWaitHooks(twice)
    expect(removed.changed).toBe(true)
    expect(removed.config).toEqual(status)
  })
})

// Why (59 §1.5): the test app and the work app share ~/.claude/settings.json; the work app's
// installer must neither drop nor duplicate the entry this build adds.
describe('older installers meeting the hold entry', () => {
  const installed = applyClaudePermissionWaitHooks(
    applyClaudeOrchestrationWaitHooks(
      applyManagedHooks({}, STATUS_COMMAND, 'claude-hook.sh'),
      WAIT_COMMAND
    ),
    PERMISSION_COMMAND
  )

  it('keeps it, once, when the status hooks are reinstalled', () => {
    const reinstalled = applyManagedHooks(installed, STATUS_COMMAND, 'claude-hook.sh')
    expect(permissionEntries(reinstalled)).toHaveLength(1)
  })

  it('keeps it, once, when the idle waiter is reinstalled', () => {
    const reinstalled = applyClaudeOrchestrationWaitHooks(installed, WAIT_COMMAND)
    expect(permissionEntries(reinstalled)).toHaveLength(1)
  })

  it('leaves it behind when an older build removes its status hooks', () => {
    const { config } = removeManagedHooks(installed, 'claude-hook.sh')
    expect(permissionEntries(config)).toHaveLength(1)
  })
})

type ScriptRun = {
  child: ChildProcess
  done: Promise<{ code: number | null; stdout: string; ms: number }>
}

// Why: these tests spawn /bin/sh and real servers; a loaded parallel run stretches spawns.
describe.skipIf(process.platform === 'win32')(
  'Claude permission hold script',
  { timeout: 60_000 },
  () => {
    let dir: string
    let scriptPath: string
    const children: ChildProcess[] = []
    const servers: Server[] = []

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'orca-claude-permission-'))
      scriptPath = join(dir, 'claude-permission-wait.sh')
      writeFileSync(scriptPath, getClaudePermissionWaitScript(), { mode: 0o755 })
    })

    afterEach(async () => {
      for (const child of children.splice(0)) {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill('SIGKILL')
        }
      }
      await Promise.all(
        servers.splice(0).map(
          (server) =>
            new Promise<void>((resolve) => {
              server.closeAllConnections()
              server.close(() => resolve())
            })
        )
      )
      rmSync(dir, { recursive: true, force: true })
    })

    function runScript(env: Record<string, string>, payload = BASH_PAYLOAD): ScriptRun {
      const startedAt = Date.now()
      const child = spawn('/bin/sh', [scriptPath], {
        env: { PATH: process.env.PATH ?? '/usr/bin:/bin', TMPDIR: dir, ...env }
      })
      children.push(child)
      let stdout = ''
      child.stdout?.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8')
      })
      const done = new Promise<{ code: number | null; stdout: string; ms: number }>(
        (resolve, reject) => {
          child.on('error', reject)
          child.on('close', (code) => resolve({ code, stdout, ms: Date.now() - startedAt }))
        }
      )
      child.stdin?.end(payload)
      return { child, done }
    }

    async function listen(
      handler: (req: IncomingMessage, res: ServerResponse) => void
    ): Promise<{ port: string; requests: string[] }> {
      const requests: string[] = []
      const server = createServer((req, res) => {
        requests.push(req.url ?? '')
        req.resume()
        req.on('end', () => handler(req, res))
      })
      servers.push(server)
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      const address = server.address()
      return { port: String(typeof address === 'object' && address ? address.port : 0), requests }
    }

    function envFor(port: string): Record<string, string> {
      return { ORCA_AGENT_HOOK_PORT: port, ORCA_AGENT_HOOK_TOKEN: 'token', ORCA_PANE_KEY: PANE }
    }

    // Why: a held request would take the whole 114s curl budget; a loaded run can stretch a /bin/sh + curl spawn to ~10s.
    const QUICK_MS = 20_000

    describe('new script, older or absent Orca', () => {
      it('exits 0 silently outside an Orca pane', async () => {
        const result = await runScript({}).done
        expect(result).toMatchObject({ code: 0, stdout: '' })
      })

      it('exits 0 silently when the pane has no hook port', async () => {
        const result = await runScript({ ORCA_PANE_KEY: PANE }).done
        expect(result).toMatchObject({ code: 0, stdout: '' })
      })

      it('exits 0 silently and at once when an older Orca has no such route (404)', async () => {
        const old = await listen((_req, res) => {
          res.writeHead(404)
          res.end('not found')
        })
        const result = await runScript(envFor(old.port)).done
        expect(old.requests).toEqual([ORCHESTRATION_PERMISSION_PATHNAME])
        expect(result).toMatchObject({ code: 0, stdout: '' })
        expect(result.ms).toBeLessThan(QUICK_MS)
      })

      it('exits 0 silently on a stale token (403)', async () => {
        const stale = await listen((_req, res) => {
          res.writeHead(403)
          res.end()
        })
        const result = await runScript(envFor(stale.port)).done
        expect(result).toMatchObject({ code: 0, stdout: '' })
      })

      it('exits 0 silently and at once when nothing listens on the port', async () => {
        const gone = await listen(() => {})
        const port = gone.port
        await new Promise<void>((resolve) => servers.pop()!.close(() => resolve()))
        const result = await runScript(envFor(port)).done
        expect(result).toMatchObject({ code: 0, stdout: '' })
        expect(result.ms).toBeLessThan(QUICK_MS)
      })

      it('never prints an error page, even on 200 with an empty body', async () => {
        const empty = await listen((_req, res) => {
          res.writeHead(200)
          res.end()
        })
        const result = await runScript(envFor(empty.port)).done
        expect(result).toMatchObject({ code: 0, stdout: '' })
      })
    })

    describe('new script, new route', () => {
      it('prints the decision body Orca answers with 200', async () => {
        const decision = formatPermissionDecisionOutput({
          behavior: 'deny',
          message: 'out of scope'
        })
        const orca = await listen((_req, res) => {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(decision)
        })
        const result = await runScript(envFor(orca.port)).done
        expect(result).toMatchObject({ code: 0, stdout: decision })
      })

      it('prints nothing when Orca releases the hold with 204', async () => {
        const orca = await listen((_req, res) => {
          res.writeHead(204)
          res.end()
        })
        const result = await runScript(envFor(orca.port)).done
        expect(result).toMatchObject({ code: 0, stdout: '' })
      })

      it('skips question cards without calling Orca', async () => {
        const orca = await listen((_req, res) => {
          res.writeHead(204)
          res.end()
        })
        const result = await runScript(
          envFor(orca.port),
          JSON.stringify({ hook_event_name: 'PermissionRequest', tool_name: 'AskUserQuestion' })
        ).done
        expect(result).toMatchObject({ code: 0, stdout: '' })
        expect(orca.requests).toEqual([])
      })

      it('drops the held request and exits 0 on SIGTERM (Esc or No in Claude)', async () => {
        let closed = false
        const orca = await listen((req) => {
          req.socket.on('close', () => {
            closed = true
          })
        })
        const run = runScript(envFor(orca.port))
        const deadline = Date.now() + QUICK_MS
        while (orca.requests.length === 0 && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 20))
        }
        run.child.kill('SIGTERM')
        const result = await run.done
        expect(result).toMatchObject({ code: 0, stdout: '' })
        const closeDeadline = Date.now() + QUICK_MS
        while (!closed && Date.now() < closeDeadline) {
          await new Promise((resolve) => setTimeout(resolve, 20))
        }
        expect(closed).toBe(true)
      })
    })

    describe('against the Orca hook server', () => {
      let server: AgentHookServer
      let env: Record<string, string>
      let held: { request: PermissionHoldRequest; channel: PermissionHoldChannel }[]

      beforeEach(async () => {
        server = new AgentHookServer()
        held = []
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
      })

      function holdEverything(): void {
        server.setOrchestrationPermissionListener({
          onPermissionRequest: (request, channel) => {
            held.push({ request, channel })
            return true
          }
        })
      }

      it('releases at once when the runtime holds nothing (no listener)', async () => {
        const result = await runScript(env).done
        expect(result).toMatchObject({ code: 0, stdout: '' })
        expect(result.ms).toBeLessThan(QUICK_MS)
      })

      it('prints the decision the runtime gives the held request', async () => {
        holdEverything()
        const run = runScript(env)
        const deadline = Date.now() + QUICK_MS
        while (held.length === 0 && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 20))
        }
        expect(held[0]?.request).toMatchObject({
          paneKey: PANE,
          sessionId: 'session-1',
          toolName: 'Bash'
        })
        held[0]!.channel.respond({ behavior: 'allow' })
        const result = await run.done
        expect(result).toMatchObject({
          code: 0,
          stdout: formatPermissionDecisionOutput({ behavior: 'allow' })
        })
      })

      it('tells the runtime when the hook goes away first', async () => {
        holdEverything()
        let closed = false
        const run = runScript(env)
        const deadline = Date.now() + QUICK_MS
        while (held.length === 0 && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 20))
        }
        held[0]!.channel.onClose(() => {
          closed = true
        })
        run.child.kill('SIGTERM')
        await run.done
        const closeDeadline = Date.now() + QUICK_MS
        while (!closed && Date.now() < closeDeadline) {
          await new Promise((resolve) => setTimeout(resolve, 20))
        }
        expect(closed).toBe(true)
      })

      // Why (59 §2-6): an older claude-hook.sh posts PermissionRequest to /hook/claude; that path never holds.
      it('answers the status hook at once, holding only the new route', async () => {
        holdEverything()
        const startedAt = Date.now()
        const response = await fetch(`http://127.0.0.1:${env.ORCA_AGENT_HOOK_PORT}/hook/claude`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'X-Orca-Agent-Hook-Token': env.ORCA_AGENT_HOOK_TOKEN
          },
          body: new URLSearchParams({
            paneKey: PANE,
            tabId: 'tab-1',
            payload: BASH_PAYLOAD
          }).toString()
        })
        expect(response.status).toBe(204)
        expect(Date.now() - startedAt).toBeLessThan(QUICK_MS)
        expect(held).toEqual([])
      })
    })
  }
)
