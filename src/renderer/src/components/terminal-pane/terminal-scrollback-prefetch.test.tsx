// @vitest-environment happy-dom
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TerminalLayoutSnapshot } from '../../../../shared/types'
import { useAppStore } from '@/store'
import {
  collectTerminalScrollbackRefsToRead,
  readTerminalScrollbackRefs,
  useTerminalScrollbackPrefetch,
  type PrefetchedTerminalScrollback
} from './terminal-scrollback-prefetch'

const LEAF_A = '11111111-1111-4111-8111-111111111111'
const LEAF_B = '22222222-2222-4222-8222-222222222222'
const REF_A = 'v1-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const REF_B = 'v1-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'

function layoutWithRefs(overrides: Partial<TerminalLayoutSnapshot> = {}): TerminalLayoutSnapshot {
  return {
    root: null,
    activeLeafId: LEAF_A,
    expandedLeafId: null,
    scrollbackRefsByLeafId: { [LEAF_A]: REF_A, [LEAF_B]: REF_B },
    ...overrides
  }
}

describe('collectTerminalScrollbackRefsToRead', () => {
  it('returns nothing for a layout without scrollback refs', () => {
    expect(collectTerminalScrollbackRefsToRead(undefined)).toEqual([])
    expect(
      collectTerminalScrollbackRefsToRead(layoutWithRefs({ scrollbackRefsByLeafId: {} }))
    ).toEqual([])
  })

  it('skips leaves that already carry an in-memory buffer', () => {
    expect(
      collectTerminalScrollbackRefsToRead(
        layoutWithRefs({ buffersByLeafId: { [LEAF_A]: 'legacy' } })
      )
    ).toEqual([REF_B])
  })
})

describe('readTerminalScrollbackRefs', () => {
  it('records failed and empty reads as null so the mount does not re-read them synchronously', async () => {
    const read = vi.fn(async ({ ref }: { ref: string }) => {
      if (ref === REF_A) {
        throw new Error('main busy')
      }
      return ''
    })

    const result = await readTerminalScrollbackRefs([REF_A, REF_B], read)

    expect([...result.entries()]).toEqual([
      [REF_A, null],
      [REF_B, null]
    ])
  })
})

describe('useTerminalScrollbackPrefetch', () => {
  let root: Root | null = null
  let host: HTMLDivElement | null = null
  const results: (PrefetchedTerminalScrollback | null)[] = []
  let readAsync: ReturnType<typeof vi.fn>
  let resolveReads: (() => void) | null = null

  function Probe({ tabId }: { tabId: string }): null {
    results.push(useTerminalScrollbackPrefetch(tabId))
    return null
  }

  beforeEach(() => {
    results.length = 0
    const gate = new Promise<void>((resolve) => {
      resolveReads = resolve
    })
    readAsync = vi.fn(async ({ ref }: { ref: string }) => {
      await gate
      return `bytes:${ref}`
    })
    ;(window as unknown as { api: unknown }).api = {
      session: { readTerminalScrollbackAsync: readAsync }
    }
    useAppStore.setState({
      terminalLayoutsByTabId: {
        'tab-refs': layoutWithRefs(),
        'tab-fresh': layoutWithRefs({ scrollbackRefsByLeafId: undefined })
      }
    })
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(async () => {
    await act(async () => {
      root?.unmount()
    })
    host?.remove()
    useAppStore.setState(useAppStore.getInitialState())
  })

  it('is ready on the first render when the tab has no saved scrollback', async () => {
    await act(async () => {
      root!.render(<Probe tabId="tab-fresh" />)
    })

    expect(results[0]).toEqual(new Map())
    expect(readAsync).not.toHaveBeenCalled()
  })

  it('stays pending until the async reads land, reading each ref once under StrictMode', async () => {
    await act(async () => {
      root!.render(
        <StrictMode>
          <Probe tabId="tab-refs" />
        </StrictMode>
      )
    })
    expect(results.at(-1)).toBeNull()

    await act(async () => {
      resolveReads!()
    })

    expect(readAsync).toHaveBeenCalledTimes(2)
    expect(results.at(-1)).toEqual(
      new Map([
        [REF_A, `bytes:${REF_A}`],
        [REF_B, `bytes:${REF_B}`]
      ])
    )
  })

  it('keeps the synchronous mount when the preload has no async read', async () => {
    ;(window as unknown as { api: unknown }).api = { session: {} }

    await act(async () => {
      root!.render(<Probe tabId="tab-refs" />)
    })

    expect(results[0]).toEqual(new Map())
  })
})
