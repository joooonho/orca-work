import { useEffect, useMemo, useState } from 'react'
import { useAppStore } from '@/store'
import {
  getAutomationListTarget,
  listAutomationsForTarget
} from '@/components/automations/automation-host-client'
import type { Automation } from '../../../../shared/automations-types'
import { selectWorkAutomations, type WorkAutomationLink } from '../../../../shared/work-automations'

export type WorkAutomations = {
  status: 'loading' | 'ready' | 'unavailable'
  links: WorkAutomationLink[]
}

/**
 * The automations a Work owns, read from the automation host rather than the
 * app store — automations are not part of the store, so every screen that needs
 * them fetches its own copy.
 */
export function useWorkAutomations(groupId: string | null): WorkAutomations {
  const settings = useAppStore((s) => s.settings)
  const folderWorkspaces = useAppStore((s) => s.folderWorkspaces)
  const [automations, setAutomations] = useState<Automation[] | null>(null)
  const [failed, setFailed] = useState(false)

  const environmentId = settings?.activeRuntimeEnvironmentId ?? null

  useEffect(() => {
    if (!groupId) {
      setAutomations([])
      setFailed(false)
      return
    }
    let cancelled = false
    setFailed(false)
    async function load(): Promise<void> {
      try {
        const list = await listAutomationsForTarget(
          getAutomationListTarget({ activeRuntimeEnvironmentId: environmentId })
        )
        if (!cancelled) {
          setAutomations(list)
        }
      } catch (error) {
        console.error('Failed to list automations for the Work:', error)
        if (!cancelled) {
          setFailed(true)
        }
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [environmentId, groupId])

  const links = useMemo(
    () => selectWorkAutomations(automations ?? [], folderWorkspaces, groupId),
    [automations, folderWorkspaces, groupId]
  )

  return {
    status: failed ? 'unavailable' : automations === null ? 'loading' : 'ready',
    links
  }
}
