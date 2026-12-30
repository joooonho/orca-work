import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  consumeKeepDaemonLaunchMarker,
  installDevParentDisconnectQuit,
  installDevParentSignalQuit,
  installDevParentWatchdog,
  isDevParentShutdownRequested,
  resetDevParentShutdownRequestForTests,
  shouldShutDownDaemonOnQuit
} from './configure-process'

vi.mock('electron', () => ({
  app: { quit: vi.fn(), exit: vi.fn(), isPackaged: false }
}))

const MARKER = 'ORCA_KEEP_DAEMON_ON_PARENT_SHUTDOWN'

/** Installs the parent-shutdown hooks and returns the listeners they registered on `process`. */
function captureProcessListeners(install: () => void): Map<string | symbol, () => void> {
  const listeners = new Map<string | symbol, () => void>()
  const originalOnce = process.once
  const originalSend = process.send
  process.send = (() => true) as unknown as NodeJS.Process['send']
  process.once = ((event: string | symbol, listener: () => void) => {
    listeners.set(event, listener)
    return process
  }) as NodeJS.Process['once']
  try {
    install()
  } finally {
    process.once = originalOnce
    process.send = originalSend
  }
  return listeners
}

function triggerSignal(signal: 'SIGINT' | 'SIGTERM'): void {
  captureProcessListeners(() => installDevParentSignalQuit(true)).get(signal)?.()
}

function triggerParentIpcDisconnect(): void {
  captureProcessListeners(() => installDevParentDisconnectQuit(true)).get('disconnect')?.()
}

function triggerParentLoss(): void {
  let parentPid = 4242
  vi.spyOn(process, 'ppid', 'get').mockImplementation(() => parentPid)
  vi.spyOn(process, 'kill').mockImplementation((() => true) as typeof process.kill)
  installDevParentWatchdog(true)
  parentPid = 1
  vi.advanceTimersByTime(1000)
}

const SHUTDOWN_TRIGGERS: [string, () => void][] = [
  ['SIGINT', () => triggerSignal('SIGINT')],
  ['SIGTERM', () => triggerSignal('SIGTERM')],
  ['parent IPC disconnect', triggerParentIpcDisconnect],
  ['parent process loss', triggerParentLoss]
]

beforeEach(() => {
  vi.useFakeTimers()
  resetDevParentShutdownRequestForTests()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('daemon retention on parent shutdown', () => {
  it.each(SHUTDOWN_TRIGGERS)('keeps the daemon of a work launch on %s', (_name, trigger) => {
    consumeKeepDaemonLaunchMarker({ [MARKER]: '1' })
    trigger()
    expect(isDevParentShutdownRequested()).toBe(true)
    expect(shouldShutDownDaemonOnQuit()).toBe(false)
  })

  it.each(SHUTDOWN_TRIGGERS)(
    'still stops the daemon of a `pnpm dev` launch on %s',
    (_n, trigger) => {
      consumeKeepDaemonLaunchMarker({})
      trigger()
      expect(shouldShutDownDaemonOnQuit()).toBe(true)
    }
  )

  it('keeps the daemon on a normal quit', () => {
    consumeKeepDaemonLaunchMarker({})
    expect(shouldShutDownDaemonOnQuit()).toBe(false)
  })

  it('removes the marker so terminals of the work app do not inherit it', () => {
    const env: NodeJS.ProcessEnv = { PATH: '/usr/bin', [MARKER]: '1' }
    consumeKeepDaemonLaunchMarker(env)
    expect(env).toEqual({ PATH: '/usr/bin' })
  })
})
