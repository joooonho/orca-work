import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { describeAgentsLeftRunning, workStopCommand } from './agents-left-running-notice.mjs'
import { findRunningWorkApp } from './running-work-app.mjs'
import {
  EXIT_APP_RUNNING,
  EXIT_LEFTOVERS,
  EXIT_NOT_CONFIRMED,
  EXIT_STOPPED,
  stopWorkAgents
} from './stop-work-agents.mjs'

const DAEMON = {
  protocolVersion: 26,
  pid: 4242,
  usage: { agents: 2, commands: 1, idleShells: 0, unidentified: 0 }
}
const STOPPED = { ...DAEMON, status: 'stopped', survivingPids: [], descendantsChecked: true }

function createRun(overrides = {}) {
  let daemons = overrides.daemons ?? [DAEMON]
  const lines = []
  const control = {
    findRunningDaemons: vi.fn(async () => daemons),
    stopRunningDaemons: vi.fn(async () => {
      daemons = overrides.daemonsAfterStop ?? []
      return overrides.outcomes ?? [STOPPED]
    }),
    countTerminals: (usage) => Object.values(usage).reduce((sum, count) => sum + count, 0),
    sumTerminalUsage: ([usage]) => usage ?? null,
    isFullyStopped: (outcome) => outcome.status === 'stopped' && outcome.survivingPids.length === 0
  }
  const run = (options = {}) =>
    stopWorkAgents({
      userDataPath: '/test-profile',
      debugPort: 9999,
      assumeYes: false,
      canPrompt: true,
      log: (line) => lines.push(line),
      ask: async () => true,
      loadControl: async () => control,
      findRunningApp: async () => null,
      ...options
    })
  return { run, control, output: () => lines.join('\n') }
}

describe('work:stop', () => {
  it('shows the profile and the live terminals, then stops them after a yes', async () => {
    const { run, control, output } = createRun()
    await expect(run()).resolves.toBe(EXIT_STOPPED)
    expect(control.stopRunningDaemons).toHaveBeenCalledWith(path.join('/test-profile', 'daemon'))
    expect(output()).toContain('Profile: /test-profile')
    expect(output()).toContain('3 live terminals (2 agents')
  })

  it('refuses while the app runs, even with --yes', async () => {
    const { run, control, output } = createRun()
    const findRunningApp = async () => 'pid 7'
    await expect(run({ assumeYes: true, findRunningApp })).resolves.toBe(EXIT_APP_RUNNING)
    expect(control.stopRunningDaemons).not.toHaveBeenCalled()
    expect(output()).toContain('app menu')
  })

  it('refuses when the app was started while the question was open', async () => {
    const { run, control } = createRun()
    const findRunningApp = vi.fn().mockResolvedValueOnce(null).mockResolvedValue('pid 7')
    await expect(run({ findRunningApp })).resolves.toBe(EXIT_APP_RUNNING)
    expect(control.stopRunningDaemons).not.toHaveBeenCalled()
  })

  it('stops nothing when it cannot ask and --yes is missing', async () => {
    const { run, control } = createRun()
    const ask = vi.fn()
    await expect(run({ canPrompt: false, ask })).resolves.toBe(EXIT_NOT_CONFIRMED)
    expect(ask).not.toHaveBeenCalled()
    expect(control.stopRunningDaemons).not.toHaveBeenCalled()
  })

  it('stops nothing on a no', async () => {
    const { run, control } = createRun()
    await expect(run({ ask: async () => false })).resolves.toBe(EXIT_NOT_CONFIRMED)
    expect(control.stopRunningDaemons).not.toHaveBeenCalled()
  })

  it('does not need a terminal with --yes', async () => {
    const { run } = createRun()
    await expect(run({ assumeYes: true, canPrompt: false })).resolves.toBe(EXIT_STOPPED)
  })

  it('succeeds without a question when no daemon runs', async () => {
    const { run, control, output } = createRun({ daemons: [] })
    await expect(run({ canPrompt: false })).resolves.toBe(EXIT_STOPPED)
    expect(control.stopRunningDaemons).not.toHaveBeenCalled()
    expect(output()).toContain('No terminal daemon is running')
  })

  it('fails and names what is left', async () => {
    const { run, output } = createRun({
      daemonsAfterStop: [DAEMON],
      outcomes: [{ ...STOPPED, status: 'still-running', survivingPids: [88] }]
    })
    await expect(run()).resolves.toBe(EXIT_LEFTOVERS)
    expect(output()).toContain('pid 4242')
    expect(output()).toContain('88')
  })
})

describe('findRunningWorkApp', () => {
  let profile

  beforeEach(() => {
    profile = realpathSync(mkdtempSync(path.join(tmpdir(), 'orca profile ')))
  })
  afterEach(() => rmSync(profile, { recursive: true, force: true }))

  const find = (processes, isPortAvailable = async () => true) =>
    findRunningWorkApp({
      userDataPath: profile,
      debugPort: 9999,
      platform: 'darwin',
      readProcesses: typeof processes === 'function' ? processes : () => processes,
      isPortAvailable
    })

  it('recognizes the app by the profile of its helper processes', async () => {
    const helper = `/x/Electron Helper --type=gpu-process --user-data-dir=${profile} --shared-files`
    await expect(find(` 12 ${helper}\n`)).resolves.toBe('pid 12')
    await expect(find(` 12 /x/Helper --user-data-dir=${profile}\n`)).resolves.toBe('pid 12')
  })

  it('ignores apps on other profiles, including one whose path only starts the same', async () => {
    await expect(find(` 12 /x/Helper --user-data-dir=${profile}-2 --a\n`)).resolves.toBeNull()
  })

  it('uses the recorded pid only while an Orca process owns it', async () => {
    writeFileSync(path.join(profile, 'orca-runtime.json'), JSON.stringify({ pid: 12 }))
    await expect(find(' 12 /x/Orca.app/Contents/MacOS/Electron .\n')).resolves.toBe('pid 12')
    await expect(find(' 12 /usr/bin/vim notes\n')).resolves.toBeNull()
  })

  it('counts as running when the port is taken or processes cannot be listed', async () => {
    await expect(find('', async () => false)).resolves.toContain('9999')
    await expect(
      find(() => {
        throw new Error('ps failed')
      })
    ).resolves.toContain('ps failed')
  })
})

describe('describeAgentsLeftRunning', () => {
  const describeWith = (daemons, profileOverride) =>
    describeAgentsLeftRunning({
      userDataPath: '/test-profile',
      profileOverride,
      loadControl: async () => createRun({ daemons }).control
    })

  it('says nothing when no terminal is left', async () => {
    const idle = { ...DAEMON, usage: { agents: 0, commands: 0, idleShells: 0, unidentified: 0 } }
    await expect(describeWith([idle])).resolves.toBeNull()
  })

  it('names the command, and the profile when it is not the default one', async () => {
    await expect(describeWith([DAEMON])).resolves.toContain('`pnpm work:stop`')
    await expect(describeWith([DAEMON], "/it's here")).resolves.toContain(
      "ORCA_DEV_USER_DATA_PATH='/it'\\''s here' pnpm work:stop"
    )
    expect(workStopCommand(undefined)).toBe('pnpm work:stop')
  })

  it('does not claim silence when the check fails', async () => {
    const loadControl = async () => {
      throw new Error('no esbuild')
    }
    await expect(describeAgentsLeftRunning({ loadControl })).resolves.toContain('Could not check')
  })
})

describe.skipIf(process.platform === 'win32')('work:stop with the real daemon code', () => {
  let profile
  let bystander

  beforeEach(() => {
    profile = realpathSync(mkdtempSync(path.join(tmpdir(), 'ows-')))
    bystander = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
  })
  afterEach(() => {
    bystander.kill('SIGKILL')
    rmSync(profile, { recursive: true, force: true })
  })

  it('leaves the process that reused a recorded daemon pid alone', async () => {
    mkdirSync(path.join(profile, 'daemon'))
    writeFileSync(
      path.join(profile, 'daemon', 'daemon-v26.pid'),
      JSON.stringify({ pid: bystander.pid, startedAtMs: Date.now() })
    )
    const lines = []
    const exitCode = await stopWorkAgents({
      userDataPath: profile,
      debugPort: 9999,
      assumeYes: true,
      canPrompt: false,
      log: (line) => lines.push(line),
      findRunningApp: async () => null
    })
    expect(exitCode).toBe(EXIT_STOPPED)
    expect(lines.join('\n')).toContain('nothing to stop')
    expect(() => process.kill(bystander.pid, 0)).not.toThrow()
  })
})
