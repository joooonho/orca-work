// @vitest-environment happy-dom
import { Terminal } from '@xterm/xterm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isXtermCompositionCommitPending } from './terminal-xterm-composition-commit-state'

function nextEventLoop(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0))
}

describe('isXtermCompositionCommitPending', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      measureText: () => ({ width: 10 })
    } as unknown as CanvasRenderingContext2D)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    document.body.replaceChildren()
  })

  it('tracks the patched xterm finalizer between compositionend and its deferred read', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const terminal = new Terminal()
    terminal.open(container)
    const textarea = terminal.textarea
    if (!textarea) {
      throw new Error('xterm helper textarea was not created')
    }
    const emitted: string[] = []
    terminal.onData((data) => emitted.push(data))

    expect(isXtermCompositionCommitPending(terminal)).toBe(false)
    textarea.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    textarea.dispatchEvent(new CompositionEvent('compositionupdate', { data: '한', bubbles: true }))
    textarea.value = '한'
    expect(isXtermCompositionCommitPending(terminal)).toBe(false)

    textarea.dispatchEvent(new CompositionEvent('compositionend', { data: '한', bubbles: true }))
    expect(isXtermCompositionCommitPending(terminal)).toBe(true)

    await nextEventLoop()
    expect(isXtermCompositionCommitPending(terminal)).toBe(false)
    expect(emitted).toEqual(['한'])
    terminal.dispose()
  })

  it('is false for a terminal without xterm internals', () => {
    expect(isXtermCompositionCommitPending({} as Terminal)).toBe(false)
  })
})
