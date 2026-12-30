import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Terminal } from '@xterm/xterm'

const recordRendererCrashBreadcrumb = vi.fn()
vi.mock('@/lib/crash-breadcrumb-recorder', () => ({
  recordRendererCrashBreadcrumb: (...args: unknown[]) => recordRendererCrashBreadcrumb(...args)
}))

import { createReplayGuardInputGate } from './replay-guard-input-gate'

function createTerminalWithUserInputSignal(): {
  terminal: Terminal
  fireUserInput: () => void
  dispose: ReturnType<typeof vi.fn>
} {
  let listener: (() => void) | null = null
  const dispose = vi.fn()
  const terminal = {
    _core: {
      coreService: {
        onUserInput: (next: () => void) => {
          listener = next
          return { dispose }
        }
      }
    }
  } as unknown as Terminal
  return { terminal, fireUserInput: () => listener?.(), dispose }
}

describe('createReplayGuardInputGate', () => {
  let replaying = false

  beforeEach(() => {
    vi.useFakeTimers()
    replaying = false
    recordRendererCrashBreadcrumb.mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('passes everything through when no replay is in flight', () => {
    const { terminal } = createTerminalWithUserInputSignal()
    const gate = createReplayGuardInputGate({ terminal, paneId: 7, isReplaying: () => replaying })

    expect(gate.shouldDrop('\x1b[?1;2c')).toBe(false)
    expect(gate.shouldDrop('a')).toBe(false)
    vi.runAllTimers()
    expect(recordRendererCrashBreadcrumb).not.toHaveBeenCalled()
  })

  it('during a replay forwards flagged user input and drops auto-replies and mouse reports', () => {
    const { terminal, fireUserInput } = createTerminalWithUserInputSignal()
    const gate = createReplayGuardInputGate({ terminal, paneId: 7, isReplaying: () => replaying })
    replaying = true

    fireUserInput()
    expect(gate.shouldDrop('ab')).toBe(false)
    expect(gate.shouldDrop('\x1b[?1;2c')).toBe(true)
    expect(gate.shouldDrop('\x1b[I')).toBe(true)
    fireUserInput()
    expect(gate.shouldDrop('\x03')).toBe(false)
    fireUserInput()
    expect(gate.shouldDrop('\x1b[200~line1\rline2\x1b[201~')).toBe(false)
    fireUserInput()
    expect(gate.shouldDrop('\x1b[<0;5;3M')).toBe(true)
    fireUserInput()
    expect(gate.shouldDrop('\x1b[M !!')).toBe(true)
  })

  it('consumes the user-input flag with the first onData so a following reply is still dropped', () => {
    const { terminal, fireUserInput } = createTerminalWithUserInputSignal()
    const gate = createReplayGuardInputGate({ terminal, paneId: 7, isReplaying: () => replaying })
    replaying = true

    fireUserInput()
    expect(gate.shouldDrop('x')).toBe(false)
    expect(gate.shouldDrop('\x1b[0n')).toBe(true)
  })

  it('does not let a flag whose onData never arrived bless a later reply', async () => {
    const { terminal, fireUserInput } = createTerminalWithUserInputSignal()
    const gate = createReplayGuardInputGate({ terminal, paneId: 7, isReplaying: () => replaying })
    replaying = true

    fireUserInput()
    await Promise.resolve()
    expect(gate.shouldDrop('\x1b[?1;2c')).toBe(true)
  })

  it('a flag raised outside a replay does not carry into the replay window', () => {
    const { terminal, fireUserInput } = createTerminalWithUserInputSignal()
    const gate = createReplayGuardInputGate({ terminal, paneId: 7, isReplaying: () => replaying })

    fireUserInput()
    expect(gate.shouldDrop('a')).toBe(false)
    replaying = true
    expect(gate.shouldDrop('\x1b[?1;2c')).toBe(true)
  })

  it('falls back to dropping everything during a replay when the core signal is unavailable', () => {
    const terminal = {} as Terminal
    const gate = createReplayGuardInputGate({ terminal, paneId: 3, isReplaying: () => replaying })
    replaying = true

    expect(gate.shouldDrop('a')).toBe(true)
    expect(gate.shouldDrop('\x1b[?1;2c')).toBe(true)
    vi.advanceTimersByTime(1_000)
    expect(recordRendererCrashBreadcrumb).toHaveBeenCalledWith('terminal_replay_guard_input', {
      paneId: 3,
      userInputForwarded: 0,
      userInputChars: 0,
      autoRepliesDropped: 0,
      mouseReportsDropped: 0,
      unclassifiedDropped: 2
    })
  })

  it('batches one breadcrumb per window with counts only, and skips windows with only auto-replies', () => {
    const { terminal, fireUserInput } = createTerminalWithUserInputSignal()
    const gate = createReplayGuardInputGate({ terminal, paneId: 7, isReplaying: () => replaying })
    replaying = true

    gate.shouldDrop('\x1b[?1;2c')
    vi.advanceTimersByTime(1_000)
    expect(recordRendererCrashBreadcrumb).not.toHaveBeenCalled()

    fireUserInput()
    gate.shouldDrop('ab')
    fireUserInput()
    gate.shouldDrop('c')
    gate.shouldDrop('\x1b[I')
    fireUserInput()
    gate.shouldDrop('\x1b[<0;1;1M')
    vi.advanceTimersByTime(999)
    expect(recordRendererCrashBreadcrumb).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(recordRendererCrashBreadcrumb).toHaveBeenCalledTimes(1)
    expect(recordRendererCrashBreadcrumb).toHaveBeenCalledWith('terminal_replay_guard_input', {
      paneId: 7,
      userInputForwarded: 2,
      userInputChars: 3,
      autoRepliesDropped: 1,
      mouseReportsDropped: 1,
      unclassifiedDropped: 0
    })
  })

  it('flushes pending counts and unsubscribes on dispose', () => {
    const { terminal, fireUserInput, dispose } = createTerminalWithUserInputSignal()
    const gate = createReplayGuardInputGate({ terminal, paneId: 7, isReplaying: () => replaying })
    replaying = true

    fireUserInput()
    gate.shouldDrop('z')
    gate.dispose()
    expect(dispose).toHaveBeenCalledTimes(1)
    expect(recordRendererCrashBreadcrumb).toHaveBeenCalledTimes(1)
    vi.runAllTimers()
    expect(recordRendererCrashBreadcrumb).toHaveBeenCalledTimes(1)
  })
})
