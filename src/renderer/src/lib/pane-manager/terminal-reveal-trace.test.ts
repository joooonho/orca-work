import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const recordRendererCrashBreadcrumb = vi.fn()

vi.mock('@/lib/crash-breadcrumb-recorder', () => ({
  recordRendererCrashBreadcrumb: (...args: unknown[]) => recordRendererCrashBreadcrumb(...args)
}))

import {
  beginTerminalRevealTrace,
  flushTerminalRevealTracesForTests,
  markTerminalRevealGlobalStep,
  markTerminalRevealStep,
  setTerminalRevealTraceClockForTests,
  TERMINAL_REVEAL_TRACE_BREADCRUMB
} from './terminal-reveal-trace'

let nowMs = 0

function begin(worktreeId: string, terminals: { paneId: number; terminal: object }[]): void {
  beginTerminalRevealTrace({
    worktreeId,
    tabId: 'tab-1',
    mode: 'light-tab',
    firstResume: false,
    wasVisible: false,
    terminals
  })
}

function recorded(): Record<string, unknown>[] {
  return recordRendererCrashBreadcrumb.mock.calls.map(([name, data]) => {
    expect(name).toBe(TERMINAL_REVEAL_TRACE_BREADCRUMB)
    return data as Record<string, unknown>
  })
}

describe('terminal reveal trace', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    nowMs = 1000
    setTerminalRevealTraceClockForTests({ now: () => nowMs, wallNow: () => 1_700_000_000_000 })
    recordRendererCrashBreadcrumb.mockClear()
  })
  afterEach(() => {
    flushTerminalRevealTracesForTests()
    setTerminalRevealTraceClockForTests(null)
    vi.useRealTimers()
  })

  it('sends one breadcrumb per transition with step offsets from the reveal', () => {
    const terminal = {}
    begin('folder:docs', [{ paneId: 1, terminal }])
    nowMs += 33
    markTerminalRevealStep(terminal, 'webgl_reattach_start')
    nowMs += 2
    markTerminalRevealGlobalStep('repaint_atlas_reset_start')
    nowMs += 40
    markTerminalRevealStep(terminal, 'restore_clear')
    nowMs += 90
    markTerminalRevealStep(terminal, 'restore_written')

    expect(recordRendererCrashBreadcrumb).not.toHaveBeenCalled()
    vi.advanceTimersByTime(8000)

    expect(recorded()).toEqual([
      expect.objectContaining({
        transition_id: expect.stringMatching(/^rv-/),
        workspace_id: 'folder:docs',
        workspace_kind: 'folder',
        tab_id: 'tab-1',
        mode: 'light-tab',
        panes: '1',
        visible_ms: 0,
        p1_webgl_reattach_start_ms: 33,
        repaint_atlas_reset_start_ms: 35,
        p1_restore_clear_ms: 75,
        p1_restore_written_ms: 165
      })
    ])
  })

  it('numbers repeated steps instead of dropping them', () => {
    const terminal = {}
    begin('repo-1::/wt/main', [{ paneId: 2, terminal }])
    markTerminalRevealGlobalStep('tab_atlas_reset_start')
    nowMs += 120
    markTerminalRevealGlobalStep('tab_atlas_reset_start')
    flushTerminalRevealTracesForTests()

    expect(recorded()[0]).toMatchObject({
      workspace_kind: 'worktree',
      tab_atlas_reset_start_ms: 0,
      tab_atlas_reset_start_2_ms: 120
    })
  })

  it('ignores terminals with no open transition and steps after the window closes', () => {
    const revealed = {}
    markTerminalRevealStep(revealed, 'restore_clear')
    markTerminalRevealGlobalStep('tab_atlas_reset_start')
    expect(recordRendererCrashBreadcrumb).not.toHaveBeenCalled()

    begin('folder:docs', [{ paneId: 1, terminal: revealed }])
    vi.advanceTimersByTime(8000)
    markTerminalRevealStep(revealed, 'restore_written')
    vi.advanceTimersByTime(8000)

    expect(recorded()).toHaveLength(1)
    expect(recorded()[0]).not.toHaveProperty('p1_restore_written_ms')
  })

  it('gives each transition its own id and moves a re-revealed terminal to the newest one', () => {
    const terminal = {}
    begin('folder:docs', [{ paneId: 1, terminal }])
    nowMs += 500
    begin('folder:docs', [{ paneId: 1, terminal }])
    nowMs += 10
    markTerminalRevealStep(terminal, 'restore_request')
    flushTerminalRevealTracesForTests()

    const [first, second] = recorded()
    expect(first.transition_id).not.toBe(second.transition_id)
    expect(first).not.toHaveProperty('p1_restore_request_ms')
    expect(second).toMatchObject({ p1_restore_request_ms: 10 })
  })
})
