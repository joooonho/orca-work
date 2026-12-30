import { useEffect, useState } from 'react'
import { WORK_PM_GUIDE_FILENAME } from '../../../../shared/work-pm-guide'

export type WorkPmGuidePresence = 'unknown' | 'present' | 'missing'

/**
 * Whether the document folder already holds the PM guide. The "add a PM guide"
 * checkbox is a one-shot action, not a stored setting, so the form shows the
 * folder's real state instead of remembering the last tick.
 */
export function useWorkPmGuidePresence(
  folderPath: string,
  connectionId: string | null | undefined,
  enabled: boolean
): WorkPmGuidePresence {
  const [presence, setPresence] = useState<WorkPmGuidePresence>('unknown')

  useEffect(() => {
    if (!enabled || folderPath.length === 0) {
      setPresence('unknown')
      return
    }
    let cancelled = false
    setPresence('unknown')
    void window.api.fs
      .readDir({ dirPath: folderPath, connectionId: connectionId ?? undefined })
      .then(
        (entries) => {
          if (!cancelled) {
            const found = entries.some(
              (entry) => !entry.isDirectory && entry.name === WORK_PM_GUIDE_FILENAME
            )
            setPresence(found ? 'present' : 'missing')
          }
        },
        () => {
          // Why: an unreadable folder tells us nothing; keep the checkbox available rather than claim the guide is missing.
          if (!cancelled) {
            setPresence('unknown')
          }
        }
      )
    return () => {
      cancelled = true
    }
  }, [connectionId, enabled, folderPath])

  return presence
}
