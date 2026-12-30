import { useEffect, useState } from 'react'
import { useAppStore } from '@/store'
import type { IntakeChangedEvent, IntakeStatusView } from '../../../../shared/intake-hub-types'

export type IntakeSidebarSummary = { available: boolean; pendingCount: number }

const UNAVAILABLE: IntakeSidebarSummary = { available: false, pendingCount: 0 }

/** The web client's preload answers `status()` with undefined, so only an explicit `available: true` counts. */
export function summaryFromStatus(
  status: IntakeStatusView | undefined | null
): IntakeSidebarSummary {
  return status?.available === true
    ? { available: true, pendingCount: status.tabCounts.pending }
    : UNAVAILABLE
}

export function summaryAfterChange(
  current: IntakeSidebarSummary,
  event: Pick<IntakeChangedEvent, 'pendingCount'>
): IntakeSidebarSummary {
  return current.available ? { ...current, pendingCount: event.pendingCount } : current
}

/** Whether the hub can open here, and how many candidates wait for a person. */
export function useIntakeSidebarSummary(): IntakeSidebarSummary {
  const runtimeEnvironmentId = useAppStore((s) => s.settings?.activeRuntimeEnvironmentId ?? null)
  const [summary, setSummary] = useState<IntakeSidebarSummary>(UNAVAILABLE)

  useEffect(() => {
    const api = typeof window === 'undefined' ? undefined : window.api?.intake
    if (!api) {
      setSummary(UNAVAILABLE)
      return
    }
    let cancelled = false
    Promise.resolve(api.status())
      .then((status) => {
        if (!cancelled) {
          setSummary(summaryFromStatus(status))
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSummary(UNAVAILABLE)
        }
      })
    const unsubscribe = api.onChanged?.((event) =>
      setSummary((current) => summaryAfterChange(current, event))
    )
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [runtimeEnvironmentId])

  return summary
}
