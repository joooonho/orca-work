import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrchestrationHeldMessagesTracker } from './orchestration-held-messages-tracker'

const PANE = 'tab-1:11111111-1111-4111-8111-111111111111'

afterEach(() => {
  vi.useRealTimers()
})

describe('OrchestrationHeldMessagesTracker (53)', () => {
  it('publishes a held count, follows it down, and retracts it once delivered', async () => {
    vi.useFakeTimers()
    let held = 2
    const publish = vi.fn()
    const tracker = new OrchestrationHeldMessagesTracker({
      countHeld: () => held,
      paneKeyForHandle: () => PANE,
      publish,
      refreshIntervalMs: 1_000
    })

    tracker.trackUnconfirmedResume('term_wb', 2)
    expect(publish).toHaveBeenLastCalledWith({
      paneKey: PANE,
      heldMessageCount: 2,
      resumeFailed: true
    })

    held = 1
    await vi.advanceTimersByTimeAsync(1_000)
    expect(publish).toHaveBeenLastCalledWith({
      paneKey: PANE,
      heldMessageCount: 1,
      resumeFailed: true
    })

    held = 0
    await vi.advanceTimersByTimeAsync(1_000)
    expect(publish).toHaveBeenLastCalledWith({
      paneKey: PANE,
      heldMessageCount: 0,
      resumeFailed: false
    })
    // Why: nothing held means no more polling.
    publish.mockClear()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(publish).not.toHaveBeenCalled()
  })

  it('ignores a handle whose pane cannot be named', () => {
    const publish = vi.fn()
    const tracker = new OrchestrationHeldMessagesTracker({
      countHeld: () => 1,
      paneKeyForHandle: () => null,
      publish
    })
    tracker.trackUnconfirmedResume('term_gone', 1)
    expect(publish).not.toHaveBeenCalled()
    tracker.dispose()
  })
})
