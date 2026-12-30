import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getProcessStartedAtMs } from './daemon-health'
import { DaemonServer } from './daemon-server'
import {
  getDaemonPidPath,
  getDaemonSocketPath,
  getDaemonTokenPath,
  serializeDaemonPidFile
} from './daemon-spawner'
import { findRunningDaemons, sumTerminalUsage } from './running-daemon-inventory'
import type { SubprocessHandle } from './session'
import { isFullyStopped, stopRunningDaemons } from './stop-running-daemons'
import { DaemonClient } from './client'
import { PROTOCOL_VERSION } from './types'

// A daemon that accepts connections and never answers. It starts one command in its own session, the
// way agents run their tools, and ignores SIGTERM on request.
const SILENT_DAEMON_SOURCE = `
const { spawn } = require('node:child_process')
const { writeFileSync } = require('node:fs')
const at = (name) => process.argv[process.argv.indexOf(name) + 1]
const command = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
  detached: true, stdio: 'ignore'
})
if (process.argv.includes('--ignore-sigterm')) process.on('SIGTERM', () => {})
require('node:net').createServer(() => {}).listen(at('--socket'), () => {
  writeFileSync(at('--started'), String(command.pid))
})
`

// Only the waits for a daemon that never answers are shortened; real exits still get seconds.
const TIMEOUTS = {
  answerMs: 500,
  shutdownReplyMs: 1_000,
  daemonExitMs: 1_500,
  daemonKillMs: 5_000,
  descendantTermMs: 5_000,
  descendantKillMs: 5_000
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function waitFor(condition: () => boolean): Promise<void> {
  const deadlineMs = Date.now() + 15_000
  while (!condition()) {
    if (Date.now() > deadlineMs) {
      throw new Error('Timed out waiting for the test process')
    }
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

function createSubprocess(foreground: string | null, pid = 0): SubprocessHandle {
  return {
    pid,
    getForegroundProcess: () => foreground,
    write() {},
    resize() {},
    kill() {},
    forceKill() {},
    signal() {},
    onData() {},
    onExit() {},
    dispose() {}
  }
}

describe.skipIf(process.platform === 'win32')('running daemons of one profile', () => {
  let runtimeDir: string
  let children: ChildProcess[]
  let strayPids: number[]

  beforeEach(() => {
    // Why realpath and a short prefix: macOS limits socket paths to 104 bytes.
    runtimeDir = realpathSync(mkdtempSync(join(tmpdir(), 'od-')))
    children = []
    strayPids = []
  })

  afterEach(() => {
    for (const child of children) {
      child.kill('SIGKILL')
    }
    for (const pid of strayPids.filter(isAlive)) {
      process.kill(pid, 'SIGKILL')
    }
    rmSync(runtimeDir, { recursive: true, force: true })
  })

  function writePidFile(pid: number, startedAtMs: number | null, version = PROTOCOL_VERSION): void {
    writeFileSync(
      getDaemonPidPath(runtimeDir, version),
      serializeDaemonPidFile({ pid, startedAtMs })
    )
  }

  async function startSilentDaemon(
    version: number,
    extraArgs: string[] = []
  ): Promise<{ pid: number; commandPid: number }> {
    const entry = join(runtimeDir, 'daemon-entry.cjs')
    const started = join(runtimeDir, `started-${version}`)
    writeFileSync(entry, SILENT_DAEMON_SOURCE)
    const tokenPath = getDaemonTokenPath(runtimeDir, version)
    writeFileSync(tokenPath, 'token')
    const child = spawn(
      process.execPath,
      [
        entry,
        '--socket',
        getDaemonSocketPath(runtimeDir, version),
        '--token',
        tokenPath,
        '--started',
        started,
        ...extraArgs
      ],
      { stdio: 'ignore' }
    )
    children.push(child)
    await waitFor(() => existsSync(started) && readFileSync(started, 'utf8') !== '')
    const pid = child.pid as number
    const commandPid = Number(readFileSync(started, 'utf8'))
    strayPids.push(commandPid)
    writePidFile(pid, getProcessStartedAtMs(pid), version)
    return { pid, commandPid }
  }

  it('finds nothing in a profile that never had a daemon', async () => {
    await expect(findRunningDaemons(join(runtimeDir, 'missing'))).resolves.toEqual([])
    await expect(stopRunningDaemons(runtimeDir, TIMEOUTS)).resolves.toEqual([])
  })

  it('does not touch an unrelated process that now owns the recorded pid', async () => {
    const bystander = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      stdio: 'ignore'
    })
    children.push(bystander)
    writePidFile(bystander.pid as number, Date.now())

    await expect(stopRunningDaemons(runtimeDir, TIMEOUTS)).resolves.toEqual([])
    expect(isAlive(bystander.pid as number)).toBe(true)
  })

  it('does not touch a daemon-looking process whose start time differs from the record', async () => {
    const { pid, commandPid } = await startSilentDaemon(PROTOCOL_VERSION)
    writePidFile(pid, Date.now() - 86_400_000)
    // Only the pid record is left to go by.
    rmSync(getDaemonSocketPath(runtimeDir))

    await expect(stopRunningDaemons(runtimeDir, TIMEOUTS)).resolves.toEqual([])
    expect(isAlive(pid)).toBe(true)
    expect(isAlive(commandPid)).toBe(true)
  })

  // The shell here belongs to no real process, so it must be reported as unknown, not as idle.
  it('counts terminals by what they run', async () => {
    const foregrounds = ['claude', 'node', 'zsh', null]
    const server = new DaemonServer({
      socketPath: getDaemonSocketPath(runtimeDir),
      tokenPath: getDaemonTokenPath(runtimeDir),
      spawnSubprocess: () => createSubprocess(foregrounds.shift() ?? null)
    })
    await server.start()
    const client = new DaemonClient({
      socketPath: getDaemonSocketPath(runtimeDir),
      tokenPath: getDaemonTokenPath(runtimeDir)
    })
    try {
      await client.ensureConnected()
      for (const sessionId of ['agent', 'command', 'idle', 'unknown']) {
        await client.request('createOrAttach', { sessionId, cols: 80, rows: 24 })
      }
      const [daemon] = await findRunningDaemons(runtimeDir)
      expect(daemon.usage).toEqual({ agents: 1, commands: 1, idleShells: 0, unidentified: 2 })
    } finally {
      client.disconnect()
      await server.shutdown()
    }
  })

  it('reports an unanswering daemon as unknown and still stops it with its detached command', async () => {
    const { pid, commandPid } = await startSilentDaemon(PROTOCOL_VERSION)
    const [daemon] = await findRunningDaemons(runtimeDir, TIMEOUTS.answerMs)
    expect(daemon).toMatchObject({ pid, usage: null })
    expect(sumTerminalUsage([daemon.usage])).toBeNull()

    const outcomes = await stopRunningDaemons(runtimeDir, TIMEOUTS)
    expect(outcomes).toMatchObject([{ pid, status: 'stopped', survivingPids: [] }])
    expect(outcomes.every(isFullyStopped)).toBe(true)
    expect(isAlive(pid)).toBe(false)
    expect(isAlive(commandPid)).toBe(false)
  }, 60_000)

  it('stops daemons of older protocols too, even when they ignore SIGTERM', async () => {
    const { pid } = await startSilentDaemon(PROTOCOL_VERSION - 1, ['--ignore-sigterm'])
    await expect(stopRunningDaemons(runtimeDir, TIMEOUTS)).resolves.toMatchObject([
      { protocolVersion: PROTOCOL_VERSION - 1, pid, status: 'stopped' }
    ])
    expect(isAlive(pid)).toBe(false)
  }, 60_000)
})
