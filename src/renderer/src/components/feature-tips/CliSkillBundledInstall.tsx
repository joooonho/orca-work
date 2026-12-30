import { useEffect, useRef } from 'react'
import { Loader2 } from 'lucide-react'
import { DEFAULT_BUNDLED_SKILL_NAMES } from '../../../../shared/bundled-skill-install'
import { BundledSkillInstallResultView } from '@/components/skills/BundledSkillInstallResultView'
import { useBundledSkillInstall } from '@/hooks/useBundledSkillInstall'
import { translate } from '@/i18n/i18n'

// Why: "Set up CLI" already registered the CLI; installing the bundled orca-cli
// and orchestration skills right away keeps the CLI and its guide on one build.
export function CliSkillBundledInstall(): React.JSX.Element {
  const { installing, result, error, install } = useBundledSkillInstall()
  const startedRef = useRef(false)

  useEffect(() => {
    if (startedRef.current) {
      return
    }
    startedRef.current = true
    void install(DEFAULT_BUNDLED_SKILL_NAMES)
  }, [install])

  return (
    <div className="min-w-0 space-y-2" data-cli-skill-bundled-install="">
      {installing ? (
        <p className="flex items-center gap-2 text-[12px] text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          {translate(
            'auto.components.feature.tips.CliSkillBundledInstall.installing',
            'Installing the Orca CLI and orchestration skills bundled with this app...'
          )}
        </p>
      ) : null}
      <BundledSkillInstallResultView result={result} error={error} />
    </div>
  )
}
