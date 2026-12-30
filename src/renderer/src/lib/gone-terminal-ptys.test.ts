import { describe, expect, it, vi } from 'vitest'
import type { TerminalLayoutSnapshot } from '../../../shared/types'
import {
  collectGoneTabIdsToLeaveUnmounted,
  findGoneTerminalPtyIds,
  isTerminalTabGone
} from './gone-terminal-ptys'

const LEAF_A = '11111111-1111-4111-8111-111111111111'
const LEAF_B = '22222222-2222-4222-8222-222222222222'

function layout(ptyIdsByLeafId: Record<string, string>): TerminalLayoutSnapshot {
  return {
    root: { type: 'leaf', leafId: LEAF_A },
    activeLeafId: LEAF_A,
    expandedLeafId: null,
    ptyIdsByLeafId
  }
}

describe('findGoneTerminalPtyIds', () => {
  const saved = {
    // Why ptyId null: hydration clears tab.ptyId and only the layout keeps the binding.
    tabsByWorktree: {
      wt: [
        { id: 'dead', ptyId: null },
        { id: 'live', ptyId: 'wt@@live' }
      ]
    },
    terminalLayoutsByTabId: { dead: layout({ [LEAF_A]: 'wt@@dead' }) }
  }

  it('reports saved PTYs the daemon does not list', async () => {
    await expect(
      findGoneTerminalPtyIds(saved, () => Promise.resolve([{ id: 'wt@@live' }]))
    ).resolves.toEqual({ 'wt@@dead': true })
  })

  it('judges nothing when the daemon cannot be asked', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(
      findGoneTerminalPtyIds(saved, () => Promise.reject(new Error('down')))
    ).resolves.toEqual({})
    await expect(findGoneTerminalPtyIds(saved, undefined)).resolves.toEqual({})
    warn.mockRestore()
  })

  it('does not hold startup for a daemon that never answers', async () => {
    vi.useFakeTimers()
    try {
      const result = findGoneTerminalPtyIds(saved, () => new Promise(() => {}))
      await vi.advanceTimersByTimeAsync(2_000)
      await expect(result).resolves.toEqual({})
    } finally {
      vi.useRealTimers()
    }
  })

  it('never judges SSH, paired-runtime, or non-daemon PTYs', async () => {
    const listSessions = vi.fn(() => Promise.resolve([]))
    const remote = {
      tabsByWorktree: {
        wt: ['ssh:box@@pty-1', 'remote:env@@handle', 'pty-7'].map((ptyId) => ({
          id: ptyId,
          ptyId
        }))
      },
      terminalLayoutsByTabId: {}
    }
    await expect(findGoneTerminalPtyIds(remote, listSessions)).resolves.toEqual({})
    expect(listSessions).not.toHaveBeenCalled()
  })
})

describe('gone tabs', () => {
  const tab = { id: 'split', ptyId: 'wt@@a' }
  const terminalLayoutsByTabId = { split: layout({ [LEAF_A]: 'wt@@a', [LEAF_B]: 'wt@@b' }) }

  it('counts a split tab as gone only when every pane is', () => {
    expect(
      isTerminalTabGone({ terminalLayoutsByTabId, goneTerminalPtyIds: { 'wt@@a': true } }, tab)
    ).toBe(false)
    expect(
      isTerminalTabGone(
        { terminalLayoutsByTabId, goneTerminalPtyIds: { 'wt@@a': true, 'wt@@b': true } },
        tab
      )
    ).toBe(true)
  })

  it('lets a gone tab with a sleeping record mount, since that resumes its session', () => {
    const state = {
      tabsByWorktree: { wt: [tab, { id: 'slept', ptyId: 'wt@@c' }] },
      terminalLayoutsByTabId,
      goneTerminalPtyIds: { 'wt@@a': true, 'wt@@b': true, 'wt@@c': true } as Record<string, true>,
      sleepingAgentSessionsByPaneKey: { [`slept:${LEAF_A}`]: {} }
    }
    expect(collectGoneTabIdsToLeaveUnmounted(state, 'wt')).toEqual(new Set(['split']))
  })
})
