import { beforeEach, describe, expect, it, vi } from 'vitest'

const { showMessageBox } = vi.hoisted(() => ({ showMessageBox: vi.fn() }))
vi.mock('electron', () => ({ app: {}, dialog: { showMessageBox } }))
vi.mock('./i18n/main-i18n', () => ({
  translateMain: (_key: string, fallback: string, values: Record<string, unknown> = {}) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(values[name]))
}))

import {
  confirmStoppingAgents,
  describeTerminalsToStop,
  reportAgentsLeftRunning
} from './agent-stopping-quit-dialogs'
import type { DaemonStopOutcome } from './daemon/stop-running-daemons'

const STOPPED: DaemonStopOutcome = {
  protocolVersion: 26,
  pid: 41,
  status: 'stopped',
  survivingPids: [],
  descendantsChecked: true
}

beforeEach(() => {
  showMessageBox.mockReset().mockResolvedValue({ response: 1 })
})

describe('confirmStoppingAgents', () => {
  it('defaults to Cancel and treats dismissal as Cancel', async () => {
    await expect(confirmStoppingAgents(null, null)).resolves.toBe(false)
    const [options] = showMessageBox.mock.calls[0]
    expect(options.buttons[options.defaultId]).toBe('Cancel')
    expect(options.buttons[options.cancelId]).toBe('Cancel')
  })

  it('confirms only through the stop button', async () => {
    showMessageBox.mockResolvedValue({ response: 0 })
    await expect(confirmStoppingAgents(null, null)).resolves.toBe(true)
    expect(showMessageBox.mock.calls[0][0].buttons[0]).toBe('Stop All and Quit')
  })

  it('does not attach the question to a minimized window', async () => {
    const window = { isDestroyed: () => false, isVisible: () => true, isMinimized: () => true }
    await confirmStoppingAgents(window as never, null)
    expect(showMessageBox.mock.calls[0]).toHaveLength(1)
  })
})

describe('describeTerminalsToStop', () => {
  it('says the count is unknown instead of showing zero', () => {
    const text = describeTerminalsToStop(null).join('\n')
    expect(text).toContain('could not check')
    expect(text).not.toMatch(/\d/)
  })

  it('lists agents, other commands, and terminals it could not check', () => {
    expect(
      describeTerminalsToStop({ agents: 2, commands: 1, idleShells: 3, unidentified: 1 })
    ).toEqual([
      'Running agents: 2',
      'Terminals running another command: 1',
      'Terminals waiting for input: 3',
      'Terminals Orca could not check: 1'
    ])
  })
})

describe('reportAgentsLeftRunning', () => {
  it('stays silent when everything ended', async () => {
    await reportAgentsLeftRunning([STOPPED])
    await reportAgentsLeftRunning([])
    expect(showMessageBox).not.toHaveBeenCalled()
  })

  it('names an old daemon that is still running and commands that survived', async () => {
    await reportAgentsLeftRunning([
      STOPPED,
      { ...STOPPED, protocolVersion: 25, pid: 77, status: 'still-running' },
      { ...STOPPED, survivingPids: [501, 502] }
    ])
    const { detail } = showMessageBox.mock.calls[0][0]
    expect(detail).toContain('v25 (pid 77)')
    expect(detail).toContain('501, 502')
  })

  it('reports a stop that failed altogether', async () => {
    await reportAgentsLeftRunning(null)
    expect(showMessageBox).toHaveBeenCalledTimes(1)
  })
})
