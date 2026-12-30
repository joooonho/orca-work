import { useEffect, useState } from 'react'
import type { IntakeFolderPreview } from '../../../../shared/intake-hub-types'

const PREVIEW_DELAY_MS = 250

/** The folder a new Work would get, recomputed as the title changes; main creates nothing (S3-5). */
export function useIntakeFolderPreview(
  candidateId: string,
  title: string,
  enabled: boolean
): IntakeFolderPreview | null {
  const [preview, setPreview] = useState<IntakeFolderPreview | null>(null)

  useEffect(() => {
    if (!enabled) {
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      window.api.intake
        .previewFolder({ candidateId, ...(title.trim() ? { title } : {}) })
        .then((next) => {
          if (!cancelled) {
            setPreview(next)
          }
        })
        .catch(() => {
          if (!cancelled) {
            setPreview(null)
          }
        })
    }, PREVIEW_DELAY_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [candidateId, enabled, title])

  return enabled ? preview : null
}
