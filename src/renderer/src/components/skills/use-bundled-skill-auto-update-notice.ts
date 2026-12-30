import { useEffect } from 'react'
import { toast } from 'sonner'
import { notifyInstalledAgentSkillsChanged } from '@/hooks/useInstalledAgentSkills'
import { translate } from '@/i18n/i18n'

// Why: main refreshes untouched bundled-skill installs at launch without asking,
// so the user must still learn which skills changed (or failed to) underneath them.
export function useBundledSkillAutoUpdateNotice(): void {
  useEffect(() => {
    let canceled = false
    void window.api.skills
      .takeBundledAutoUpdateNotice()
      .then((notice) => {
        if (canceled || !notice) {
          return
        }
        if (notice.updated.length > 0) {
          toast.success(
            translate(
              'auto.components.skills.BundledSkillAutoUpdate.updated',
              'Updated Orca skills to this build'
            ),
            { description: notice.updated.join(', ') }
          )
        }
        if (notice.failed.length > 0) {
          toast.warning(
            translate(
              'auto.components.skills.BundledSkillAutoUpdate.failed',
              'Some Orca skills could not be updated'
            ),
            {
              description: notice.failed
                .map((failure) => `${failure.name}: ${failure.error}`)
                .join('\n')
            }
          )
        }
        notifyInstalledAgentSkillsChanged()
      })
      .catch(() => undefined)
    return () => {
      canceled = true
    }
  }, [])
}
