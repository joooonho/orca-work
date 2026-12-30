import { useEffect, useRef, useState } from 'react'
import type { TerminalLayoutSnapshot } from '../../../../shared/types'
import { useAppStore } from '@/store'

/** Saved scrollback by snapshot ref; a null value means the ref was read and had nothing to replay. */
export type PrefetchedTerminalScrollback = Map<string, string | null>

type ReadTerminalScrollbackAsync = (args: { ref: string }) => Promise<string | null>

/** Snapshot refs the mount would otherwise read from disk (leaves without an in-memory buffer). */
export function collectTerminalScrollbackRefsToRead(
  layout: TerminalLayoutSnapshot | undefined
): string[] {
  const refsByLeafId = layout?.scrollbackRefsByLeafId
  if (!refsByLeafId) {
    return []
  }
  const refs: string[] = []
  for (const [leafId, ref] of Object.entries(refsByLeafId)) {
    if (layout.buffersByLeafId?.[leafId] === undefined) {
      refs.push(ref)
    }
  }
  return refs
}

export async function readTerminalScrollbackRefs(
  refs: readonly string[],
  read: ReadTerminalScrollbackAsync
): Promise<PrefetchedTerminalScrollback> {
  const entries = await Promise.all(
    refs.map(async (ref): Promise<[string, string | null]> => {
      try {
        return [ref, (await read({ ref })) || null]
      } catch {
        // Best-effort restore; a failed read must not block the terminal mount.
        return [ref, null]
      }
    })
  )
  return new Map(entries)
}

/**
 * Reads the tab's saved scrollback over async IPC before the pane mounts. Returns null while
 * the read is in flight; the pane body must not mount until then, because its mount effect
 * writes saved scrollback ahead of live PTY output and snapshot restores.
 */
export function useTerminalScrollbackPrefetch(tabId: string): PrefetchedTerminalScrollback | null {
  const [plan] = useState(() => {
    const read: unknown = window.api?.session?.readTerminalScrollbackAsync
    const refs = collectTerminalScrollbackRefsToRead(
      useAppStore.getState().terminalLayoutsByTabId[tabId]
    )
    // Why: no refs (fresh tab) or no async API (web/test preloads) keeps the original synchronous mount.
    return typeof read === 'function' && refs.length > 0
      ? { read: read as ReadTerminalScrollbackAsync, refs }
      : null
  })
  const [buffers, setBuffers] = useState<PrefetchedTerminalScrollback | null>(() =>
    plan ? null : new Map()
  )
  // Why: share one read across StrictMode's effect re-run instead of reading each snapshot twice.
  const pendingReadRef = useRef<Promise<PrefetchedTerminalScrollback> | null>(null)

  useEffect(() => {
    if (!plan || buffers) {
      return
    }
    let cancelled = false
    pendingReadRef.current ??= readTerminalScrollbackRefs(plan.refs, plan.read)
    void pendingReadRef.current.then((result) => {
      if (!cancelled) {
        setBuffers(result)
      }
    })
    return () => {
      cancelled = true
    }
  }, [plan, buffers])

  return buffers
}
