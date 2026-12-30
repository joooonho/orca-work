import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorktreeScanSlots } from './worktree-scan-slots'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const never = (): Promise<string> => new Promise(() => {})
const after = (ms: number, value: string) => (): Promise<string> =>
  new Promise((resolve) => setTimeout(() => resolve(value), ms))

describe('WorktreeScanSlots', () => {
  it('starts scans up to the limit and queues the rest', async () => {
    const slots = new WorktreeScanSlots(3, 5_000)
    let active = 0
    let peak = 0
    const runs = Array.from({ length: 30 }, () =>
      slots.run(
        async () => {
          peak = Math.max(peak, ++active)
          await after(20, '')()
          active--
        },
        { background: false }
      )
    )
    await vi.advanceTimersByTimeAsync(1_000)
    await Promise.all(runs.map((run) => run.result))
    expect(peak).toBe(3)
  })

  it('frees the slot of a hung scan after the hold limit, once', async () => {
    const slots = new WorktreeScanSlots(1, 5_000)
    const slow = slots.run(after(6_000, 'late'), { background: false })
    const second = vi.fn(never)
    const third = vi.fn(never)
    slots.run(second, { background: false })
    slots.run(third, { background: false })

    await vi.advanceTimersByTimeAsync(4_999)
    expect(second).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(second).toHaveBeenCalledTimes(1)
    // The slow scan finishing must not hand out a second slot.
    await vi.advanceTimersByTimeAsync(1_000)
    await expect(slow.result).resolves.toBe('late')
    expect(third).not.toHaveBeenCalled()
  })

  it('returns the slot when a scan throws synchronously', async () => {
    const slots = new WorktreeScanSlots(1, 5_000)
    const failed = slots.run(
      () => {
        throw new Error('spawn failed')
      },
      { background: false }
    )
    await expect(failed.result).rejects.toThrow('spawn failed')
    await expect(slots.run(async () => 'ok', { background: false }).result).resolves.toBe('ok')
  })

  it('runs awaited and expedited scans before background refreshes', async () => {
    const slots = new WorktreeScanSlots(1, 5_000)
    const order: string[] = []
    const track = (name: string) => async (): Promise<void> => {
      order.push(name)
    }
    slots.run(after(10, ''), { background: false })
    slots.run(track('background'), { background: true })
    const expedited = slots.run(track('expedited'), { background: true })
    slots.run(track('awaited'), { background: false })
    expedited.expedite()

    await vi.advanceTimersByTimeAsync(10)
    expect(order).toEqual(['expedited', 'awaited', 'background'])
  })
})
