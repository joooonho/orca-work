import { describe, expect, it } from 'vitest'
import { selectResidentWorker, type WorkerCandidate } from './worker-selection'

function candidate(handle: string, extra: Partial<WorkerCandidate> = {}): WorkerCandidate {
  return {
    handle,
    connected: true,
    sleeping: false,
    takesMessages: true,
    agent: 'running',
    registered: true,
    paneKnown: true,
    ...extra
  }
}

function chosen(candidates: WorkerCandidate[], caller: string | null = null): string | null {
  const selection = selectResidentWorker(candidates, caller)
  return selection.kind === 'worker' ? selection.worker.handle : null
}

describe('selectResidentWorker', () => {
  it('has nobody to reuse in an empty worktree or one with only shells', () => {
    const shell = candidate('shell', { takesMessages: false, agent: 'none', registered: false })
    expect(selectResidentWorker([], null)).toEqual({ kind: 'none' })
    expect(selectResidentWorker([shell], null)).toEqual({ kind: 'none' })
  })

  it('takes the first Claude when there are several', () => {
    expect(chosen([candidate('a'), candidate('b')])).toBe('a')
  })

  it('takes a sleeping worker instead of starting a second one', () => {
    expect(chosen([candidate('z', { connected: false, sleeping: true, agent: 'none' })])).toBe('z')
  })

  it('prefers Claude over another agent, and another agent over nobody', () => {
    const codex = candidate('codex', { takesMessages: false, registered: false })
    expect(chosen([codex, candidate('claude')])).toBe('claude')
    expect(chosen([codex])).toBe('codex')
  })

  it('keeps a Claude that is still starting but not one that quit to its shell', () => {
    expect(chosen([candidate('new', { agent: 'starting', registered: false })])).toBe('new')
    expect(selectResidentWorker([candidate('quit', { agent: 'none' })], null)).toEqual({
      kind: 'none'
    })
  })

  it('never picks the caller or a disconnected terminal', () => {
    expect(selectResidentWorker([candidate('pm')], 'pm')).toEqual({ kind: 'none' })
    expect(selectResidentWorker([candidate('gone', { connected: false })], null)).toEqual({
      kind: 'none'
    })
  })

  it('names the terminals it cannot identify unless a known worker is there', () => {
    const paneless = candidate('paneless', { paneKnown: false, registered: false })
    const unread = candidate('unread', { agent: 'unknown', registered: false })
    const shell = candidate('shell', { agent: 'none', paneKnown: false, registered: false })
    expect(selectResidentWorker([shell, paneless, unread], null)).toEqual({
      kind: 'unidentified',
      terminals: [paneless, unread]
    })
    expect(chosen([paneless, candidate('claude')])).toBe('claude')
    expect(selectResidentWorker([shell], null)).toEqual({ kind: 'none' })
  })
})
