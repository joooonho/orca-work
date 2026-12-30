import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { spawn } from 'node:child_process'
import { createServer, type Server, type ServerResponse } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getManagedScript } from './hook-service'
import { buildWindowsClaudeOrchestrationReplyPostCommand } from './hook-orchestration-reply-script'

const REPLY = JSON.stringify({
  hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'Subject: hello' }
})

type Received = { orcaDelivery: string | null; paneKey: string | null }

function runScript(
  script: string,
  dir: string,
  port: number,
  payload: string
): Promise<{ code: number | null; stdout: string }> {
  const scriptPath = join(dir, 'claude-hook.sh')
  writeFileSync(scriptPath, script, { mode: 0o755 })
  return new Promise((resolve, reject) => {
    const child = spawn('/bin/sh', [scriptPath], {
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin',
        ORCA_AGENT_HOOK_PORT: String(port),
        ORCA_AGENT_HOOK_TOKEN: 'token',
        ORCA_PANE_KEY: 'tab-1:11111111-1111-4111-8111-111111111111'
      }
    })
    let stdout = ''
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
    })
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, stdout }))
    child.stdin.end(payload)
  })
}

describe.skipIf(process.platform === 'win32')('Claude managed hook script reply output', () => {
  let dir: string
  let server: Server
  let port: number
  let received: Received[]
  let respond: (res: ServerResponse) => void

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'orca-claude-hook-reply-'))
    received = []
    respond = (res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(REPLY)
    }
    server = createServer((req, res) => {
      let body = ''
      req.on('data', (chunk: Buffer) => {
        body += chunk.toString('utf8')
      })
      req.on('end', () => {
        const form = new URLSearchParams(body)
        received.push({ orcaDelivery: form.get('orcaDelivery'), paneKey: form.get('paneKey') })
        respond(res)
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    port = typeof address === 'object' && address ? address.port : 0
  })

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    rmSync(dir, { recursive: true, force: true })
  })

  const claudeScript = (): string =>
    getManagedScript('posix', { skipWhenDevinImportsClaude: true, printOrchestrationReply: true })

  it.each(['PostToolUse', 'UserPromptSubmit'])(
    'prints the receiver reply for %s and opts in to delivery',
    async (event) => {
      const result = await runScript(
        claudeScript(),
        dir,
        port,
        JSON.stringify({ session_id: 's', hook_event_name: event })
      )
      expect(result).toEqual({ code: 0, stdout: `${REPLY}\n` })
      expect(received).toEqual([
        { orcaDelivery: '1', paneKey: 'tab-1:11111111-1111-4111-8111-111111111111' }
      ])
    }
  )

  it.each(['PreToolUse', 'PermissionRequest', 'Stop', 'StopFailure'])(
    'discards any reply for %s and does not opt in',
    async (event) => {
      const result = await runScript(
        claudeScript(),
        dir,
        port,
        JSON.stringify({
          session_id: 's',
          hook_event_name: event,
          // Why: an escaped event name inside tool input must not match the top-level glob.
          tool_input: { command: 'echo "\\"hook_event_name\\":\\"PostToolUse\\""' }
        })
      )
      expect(result).toEqual({ code: 0, stdout: '' })
      expect(received).toEqual([expect.objectContaining({ orcaDelivery: '0' })])
    }
  )

  it('prints nothing and exits 0 on an HTTP error or an unreachable receiver', async () => {
    respond = (res) => {
      res.writeHead(500)
      res.end('{"oops":true}')
    }
    const payload = JSON.stringify({ session_id: 's', hook_event_name: 'PostToolUse' })
    expect(await runScript(claudeScript(), dir, port, payload)).toEqual({ code: 0, stdout: '' })

    await new Promise<void>((resolve) => server.close(() => resolve()))
    server.listen(0, '127.0.0.1')
    expect(await runScript(claudeScript(), dir, port, payload)).toEqual({ code: 0, stdout: '' })
  })

  it('keeps the OpenClaude script discarding the reply', async () => {
    const result = await runScript(
      getManagedScript('posix'),
      dir,
      port,
      JSON.stringify({ session_id: 's', hook_event_name: 'PostToolUse' })
    )
    expect(result).toEqual({ code: 0, stdout: '' })
    expect(received).toEqual([expect.objectContaining({ orcaDelivery: null })])
  })
})

describe('Windows Claude hook reply command', () => {
  it('streams the reply to stdout, opts in, and keeps curl errors off stdout', () => {
    const command = buildWindowsClaudeOrchestrationReplyPostCommand()
    expect(command).toContain('"%SystemRoot%\\System32\\curl.exe" -sf -X POST')
    expect(command).toContain('--connect-timeout 0.5 --max-time 1.5')
    expect(command).toContain('--data-urlencode "orcaDelivery=1"')
    expect(command).toContain('--data-urlencode "payload@-"')
    expect(command.endsWith(' 2>nul')).toBe(true)
    expect(command).not.toContain('>nul 2>&1')
  })

  it('uses the reply command only in the Claude .cmd script', () => {
    const original = Object.getOwnPropertyDescriptor(process, 'platform')
    Object.defineProperty(process, 'platform', { configurable: true, value: 'win32' })
    try {
      const claude = getManagedScript('local', {
        skipWhenDevinImportsClaude: true,
        printOrchestrationReply: true
      })
      const openClaude = getManagedScript('local')
      expect(claude).toContain(buildWindowsClaudeOrchestrationReplyPostCommand())
      expect(claude).toContain('exit /b 0')
      expect(openClaude).not.toContain('orcaDelivery')
      expect(openClaude).toContain('>nul 2>&1')
    } finally {
      if (original) {
        Object.defineProperty(process, 'platform', original)
      }
    }
  })
})
