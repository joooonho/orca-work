import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  calls: [] as string[],
  provider: {} as object,
  daemons: [] as { usage: object | null }[],
  disconnectError: null as Error | null
}))

vi.mock('../ipc/pty', () => ({ getLocalPtyProvider: () => mocks.provider }))
vi.mock('./daemon-init', () => ({
  getRuntimeDir: () => '/test-profile/daemon',
  disconnectDaemon: async () => {
    mocks.calls.push('disconnect')
    if (mocks.disconnectError) {
      throw mocks.disconnectError
    }
  }
}))
vi.mock('./running-daemon-inventory', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findRunningDaemons: async () => mocks.daemons
}))
vi.mock('./stop-running-daemons', () => ({
  stopRunningDaemons: async (dir: string) => {
    mocks.calls.push(`stop ${dir}`)
    return []
  }
}))

import { readLocalTerminalUsage, stopLocalTerminals } from './local-terminal-shutdown'

const inAppProvider = (foregrounds: Record<string, string>): object => ({
  listProcesses: async () => Object.keys(foregrounds).map((id) => ({ id })),
  getForegroundProcess: async (id: string) => foregrounds[id],
  hasChildProcesses: async (id: string) => id.startsWith('busy')
})

beforeEach(() => {
  mocks.calls.length = 0
  mocks.daemons = []
  mocks.disconnectError = null
  mocks.provider = inAppProvider({})
})

describe('stopLocalTerminals', () => {
  it('detaches before stopping, so terminals are not recorded as cleanly ended', async () => {
    await stopLocalTerminals()
    expect(mocks.calls).toEqual(['disconnect', 'stop /test-profile/daemon'])
  })

  it('still stops the daemons when the last checkpoint fails', async () => {
    mocks.disconnectError = new Error('disk full')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await stopLocalTerminals()
    expect(mocks.calls).toHaveLength(2)
  })
})

describe('readLocalTerminalUsage', () => {
  it('adds terminals that run inside the app', async () => {
    mocks.provider = inAppProvider({ a: 'claude', b: 'zsh', busyScript: 'bash' })
    mocks.daemons = [{ usage: { agents: 1, commands: 2, idleShells: 0, unidentified: 0 } }]
    await expect(readLocalTerminalUsage()).resolves.toEqual({
      agents: 2,
      commands: 3,
      idleShells: 1,
      unidentified: 0
    })
  })

  it('is unknown when any daemon did not answer', async () => {
    mocks.daemons = [
      { usage: { agents: 1, commands: 0, idleShells: 0, unidentified: 0 } },
      { usage: null }
    ]
    await expect(readLocalTerminalUsage()).resolves.toBeNull()
  })
})
