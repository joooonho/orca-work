import { describe, expect, it } from 'vitest'
import {
  inspectCallerEnvTrust,
  isClaudeDaemonHostedProcess,
  parseClaudeSessionRecord,
  parseProcessTable,
  walkAncestors,
  type CallerAncestorProcess,
  type CallerProcessProbe,
  type ClaudeSessionRecord
} from './caller-process-ancestry'

// The 2026-11-17 chain: a Bash tool call of session 9486dc77 (pid 86142), which the
// daemon started by the openapi PM's claude (pid 12200) pre-spawned.
const DAEMON_HOSTED_CHAIN: CallerAncestorProcess[] = [
  { pid: 90001, ppid: 86142, args: '/bin/zsh -c source /tmp/snapshot.sh && orca send' },
  {
    pid: 86142,
    ppid: 86137,
    args: 'claude bg-spare --bg-spare /tmp/cc-daemon-501/c55c393d/spare/aa93550e.claim.sock'
  },
  {
    pid: 86137,
    ppid: 60994,
    args: 'claude bg-pty-host --bg-pty-host /tmp/cc-daemon-501/spare/aa93550e.pty.sock 200 50 -- /x/claude/versions/2.1.326 --bg-spare /tmp/s'
  },
  {
    pid: 60994,
    ppid: 12200,
    args: '/Users/me/.local/bin/claude daemon run --origin transient --spawned-by {"label":"claude"}'
  },
  { pid: 12200, ppid: 99128, args: 'claude --dangerously-skip-permissions' },
  { pid: 99128, ppid: 1, args: '/bin/zsh -l' }
]

const INTERACTIVE_CHAIN: CallerAncestorProcess[] = [
  { pid: 18352, ppid: 97932, args: '/bin/zsh -c source /tmp/snapshot.sh && orca send' },
  { pid: 97932, ppid: 97485, args: 'claude --dangerously-skip-permissions' },
  { pid: 97485, ppid: 1, args: '/bin/zsh -l' }
]

const SESSION_86142: ClaudeSessionRecord = {
  pid: 86142,
  sessionId: '9486dc77-266b-42fd-a00b-333ba54a86ea',
  cwd: '/docs/PROJ-1234'
}

function probe(
  ancestors: CallerAncestorProcess[],
  sessions: Record<number, ClaudeSessionRecord> = {}
): CallerProcessProbe & { sessionReads: number[] } {
  const sessionReads: number[] = []
  return {
    sessionReads,
    listAncestors: () => ancestors,
    readClaudeSession: (pid) => {
      sessionReads.push(pid)
      return sessions[pid] ?? null
    }
  }
}

describe('isClaudeDaemonHostedProcess', () => {
  it('matches the daemon and the processes it pre-spawns', () => {
    expect(isClaudeDaemonHostedProcess(DAEMON_HOSTED_CHAIN[1].args)).toBe(true)
    expect(isClaudeDaemonHostedProcess(DAEMON_HOSTED_CHAIN[2].args)).toBe(true)
    expect(isClaudeDaemonHostedProcess(DAEMON_HOSTED_CHAIN[3].args)).toBe(true)
  })

  it('does not match interactive claude, codex, or shells', () => {
    expect(isClaudeDaemonHostedProcess('claude --dangerously-skip-permissions')).toBe(false)
    expect(isClaudeDaemonHostedProcess('claude --resume ac0d8f02 daemon')).toBe(false)
    expect(isClaudeDaemonHostedProcess('codex --yolo')).toBe(false)
    expect(isClaudeDaemonHostedProcess('/bin/zsh -l')).toBe(false)
    expect(isClaudeDaemonHostedProcess('node /x/claudette daemon run')).toBe(false)
  })
})

describe('inspectCallerEnvTrust', () => {
  it('trusts env when no daemon is among the ancestors', () => {
    expect(inspectCallerEnvTrust(probe(INTERACTIVE_CHAIN))).toEqual({ trusted: true })
  })

  it('trusts env for a plain shell with no claude at all', () => {
    expect(inspectCallerEnvTrust(probe([{ pid: 5, ppid: 1, args: '-zsh' }]))).toEqual({
      trusted: true
    })
  })

  it('distrusts env under the daemon and reports the nearest session', () => {
    const verdict = inspectCallerEnvTrust(probe(DAEMON_HOSTED_CHAIN, { 86142: SESSION_86142 }))
    expect(verdict).toEqual({
      trusted: false,
      daemonProcess: DAEMON_HOSTED_CHAIN[1],
      claudeSession: SESSION_86142
    })
  })

  it('distrusts env even when the session left no file', () => {
    const verdict = inspectCallerEnvTrust(probe(DAEMON_HOSTED_CHAIN))
    expect(verdict).toMatchObject({ trusted: false, claudeSession: null })
  })

  it('only reads session files of claude processes', () => {
    const fake = probe(INTERACTIVE_CHAIN)
    inspectCallerEnvTrust(fake)
    expect(fake.sessionReads).toEqual([97932])
  })
})

describe('process table parsing', () => {
  it('walks parents from the given pid and stops at unknown or cyclic pids', () => {
    const table = parseProcessTable(
      ['  10     1 /bin/zsh -l', '  20    10 claude bg-spare --bg-spare x', '  30    20 ', ''].join(
        '\n'
      )
    )
    expect(walkAncestors(table, 30).map((entry) => entry.pid)).toEqual([30, 20, 10])
    const cyclic = parseProcessTable('5 6 a\n6 5 b')
    expect(walkAncestors(cyclic, 5).map((entry) => entry.pid)).toEqual([5, 6])
  })

  it('accepts a session file only for its own pid', () => {
    const raw = JSON.stringify({ pid: 86142, sessionId: 's', cwd: '/docs/x', kind: 'bg' })
    expect(parseClaudeSessionRecord(raw, 86142)).toEqual({
      pid: 86142,
      sessionId: 's',
      cwd: '/docs/x'
    })
    expect(parseClaudeSessionRecord(raw, 1)).toBeNull()
    expect(parseClaudeSessionRecord('{', 86142)).toBeNull()
  })
})
