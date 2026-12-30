import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  WorkRoomPendingDraft,
  WorkRoomSendRecord,
  WorkRoomSendState
} from '../../../../shared/work-room-send-types'

export type WorkRoomDrafts = {
  /** undefined while loading; null when sends cannot run in this window (remote runtime, web client). */
  drafts: WorkRoomPendingDraft[] | null | undefined
  /** The newest state seen for each record, so a sent draft's card can show how it ended. */
  latest: Readonly<Record<string, WorkRoomSendRecord>>
  /** Keeps the record when it is not older than what an event already brought. */
  remember: (record: WorkRoomSendRecord) => void
  reload: () => Promise<void>
}

const STATE_RANK: Record<WorkRoomSendState, number> = {
  'pending-review': 0,
  sending: 1,
  sent: 2,
  failed: 2,
  unknown: 2,
  discarded: 2
}

// Why: an approve reply ('sending') can land after the event that already says how the send ended.
export function newerSendRecord(
  current: WorkRoomSendRecord | undefined,
  next: WorkRoomSendRecord
): WorkRoomSendRecord {
  return current && STATE_RANK[current.state] > STATE_RANK[next.state] ? current : next
}

/** Every Work's drafts waiting for review; any send change (CLI, another draft's send) reloads them. */
export function useWorkRoomDrafts(): WorkRoomDrafts {
  const [drafts, setDrafts] = useState<WorkRoomPendingDraft[] | null | undefined>(undefined)
  const [latest, setLatest] = useState<Record<string, WorkRoomSendRecord>>({})
  const mounted = useRef(true)

  const reload = useCallback(async (): Promise<void> => {
    try {
      const result = await window.api.workRoomSends.listPending()
      if (!mounted.current) {
        return
      }
      // Why: the web client's preload answers list* calls with [] instead of a result.
      setDrafts(result && !Array.isArray(result) && result.ok ? result.drafts : null)
    } catch {
      if (mounted.current) {
        setDrafts(null)
      }
    }
  }, [])

  const remember = useCallback((record: WorkRoomSendRecord) => {
    setLatest((current) => ({
      ...current,
      [record.id]: newerSendRecord(current[record.id], record)
    }))
  }, [])

  useEffect(() => {
    mounted.current = true
    // Why: see use-intake-hub — tolerate a preload bridge without this namespace.
    const unsubscribe = window.api.workRoomSends?.onChanged?.((event) => {
      remember(event.send)
      void reload()
    })
    void reload()
    return () => {
      mounted.current = false
      unsubscribe?.()
    }
  }, [reload, remember])

  return { drafts, latest, remember, reload }
}
