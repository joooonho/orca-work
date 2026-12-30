import { useCallback, useState } from 'react'
import type { BundledSkillInstallResult } from '../../../shared/bundled-skill-install'
import { notifyInstalledAgentSkillsChanged } from './useInstalledAgentSkills'
import { useMountedRef } from './useMountedRef'

type BundledSkillInstallState = {
  installing: boolean
  result: BundledSkillInstallResult | null
  error: string | null
}

const IDLE_STATE: BundledSkillInstallState = { installing: false, result: null, error: null }

// Why: every setup surface copies the app's own skill bytes through main, so the
// installed and freshness views must rescan after any attempt, even a failed one.
export async function installBundledSkillsFromRenderer(
  names: readonly string[]
): Promise<BundledSkillInstallResult> {
  try {
    return await window.api.skills.installBundled({ names: [...names] })
  } finally {
    notifyInstalledAgentSkillsChanged()
  }
}

export function useBundledSkillInstall(): BundledSkillInstallState & {
  install: (names: readonly string[]) => Promise<BundledSkillInstallResult | null>
  reset: () => void
} {
  const [state, setState] = useState<BundledSkillInstallState>(IDLE_STATE)
  const mountedRef = useMountedRef()

  const install = useCallback(
    async (names: readonly string[]): Promise<BundledSkillInstallResult | null> => {
      setState({ installing: true, result: null, error: null })
      try {
        const result = await installBundledSkillsFromRenderer(names)
        if (mountedRef.current) {
          setState({ installing: false, result, error: null })
        }
        return result
      } catch (cause) {
        if (mountedRef.current) {
          setState({
            installing: false,
            result: null,
            error: cause instanceof Error ? cause.message : String(cause)
          })
        }
        return null
      }
    },
    [mountedRef]
  )

  const reset = useCallback(() => setState(IDLE_STATE), [])
  return { ...state, install, reset }
}
