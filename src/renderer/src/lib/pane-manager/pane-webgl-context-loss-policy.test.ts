import { describe, expect, it } from 'vitest'
import type { ManagedPaneInternal } from './pane-manager-types'
import {
  WEBGL_CONTEXT_LOSS_RETRY_LIMIT,
  WEBGL_CONTEXT_LOSS_RETRY_WINDOW_MS,
  canRetryPaneWebglAfterContextLoss,
  countPaneWebglContextLosses,
  recordPaneWebglContextLoss,
  resetPaneWebglContextLosses
} from './pane-webgl-context-loss-policy'

function createPane(timestamps?: number[]): ManagedPaneInternal {
  return { webglContextLossTimestamps: timestamps } as unknown as ManagedPaneInternal
}

describe('pane WebGL context-loss retry policy', () => {
  const now = 1_700_000_000_000

  it('counts only losses inside the retry window without mutating history', () => {
    // Diagnostics read this, so it must stay pure.
    const pane = createPane([now - WEBGL_CONTEXT_LOSS_RETRY_WINDOW_MS - 1, now - 1_000])

    expect(countPaneWebglContextLosses(pane, now)).toBe(1)
    expect(pane.webglContextLossTimestamps).toHaveLength(2)
  })

  it('refuses retries once the window holds the limit of losses', () => {
    const pane = createPane()
    for (let index = 0; index < WEBGL_CONTEXT_LOSS_RETRY_LIMIT - 1; index += 1) {
      recordPaneWebglContextLoss(pane, now + index)
    }
    expect(canRetryPaneWebglAfterContextLoss(pane, now + 10)).toBe(true)

    recordPaneWebglContextLoss(pane, now + 10)
    expect(canRetryPaneWebglAfterContextLoss(pane, now + 11)).toBe(false)

    // Losses age out, so a pane that went quiet gets another chance.
    expect(
      canRetryPaneWebglAfterContextLoss(pane, now + WEBGL_CONTEXT_LOSS_RETRY_WINDOW_MS + 1)
    ).toBe(true)
  })

  it('forgets loss history on an explicit reset', () => {
    const pane = createPane([now, now, now])
    resetPaneWebglContextLosses(pane)
    expect(canRetryPaneWebglAfterContextLoss(pane, now)).toBe(true)
  })
})
