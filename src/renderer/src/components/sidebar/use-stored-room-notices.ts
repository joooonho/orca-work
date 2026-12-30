import { useEffect, useRef } from 'react'
import type { WorkLinkedSource } from '../../../../shared/work-linked-sources'
import type { WorkCreationDraft } from './work-creation-draft'
import { rebaseRoomNotices } from './work-messenger-rooms'

/**
 * Keeps an open edit pane's room notices in step with the stored Work, so a
 * change made by `orca work room-config` while the pane is open is not saved over.
 */
export function useStoredRoomNotices(
  stored: readonly WorkLinkedSource[] | undefined,
  setDraft: (update: (current: WorkCreationDraft | null) => WorkCreationDraft | null) => void
): void {
  const baseRef = useRef<readonly WorkLinkedSource[]>(stored ?? [])
  useEffect(() => {
    const base = baseRef.current
    const now = stored ?? []
    if (base === now) {
      return
    }
    baseRef.current = now
    setDraft((current) => {
      if (!current) {
        return current
      }
      const linkedSources = rebaseRoomNotices(current.linkedSources, base, now)
      return linkedSources === current.linkedSources ? current : { ...current, linkedSources }
    })
  }, [setDraft, stored])
}
