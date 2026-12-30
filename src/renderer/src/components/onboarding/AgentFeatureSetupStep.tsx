import { Download, Loader2 } from 'lucide-react'
import type { BundledSkillInstallResult } from '../../../../shared/bundled-skill-install'
import { BundledSkillInstallResultView } from '@/components/skills/BundledSkillInstallResultView'
import { Button } from '@/components/ui/button'
import { FeatureSetupChecklist } from './FeatureSetupChecklist'
import {
  hasSelectedOnboardingFeatureSetup,
  type OnboardingFeatureSetupSelection
} from './onboarding-feature-setup'
import { translate } from '@/i18n/i18n'

type AgentFeatureSetupStepProps = {
  featureSetup: OnboardingFeatureSetupSelection
  onFeatureSetupChange: (value: OnboardingFeatureSetupSelection) => void
  featureSetupInstall: BundledSkillInstallResult | null
  setupBusyLabel: string | null
  onStartFeatureSetup: () => void
}

export function AgentFeatureSetupStep({
  featureSetup,
  onFeatureSetupChange,
  featureSetupInstall,
  setupBusyLabel,
  onStartFeatureSetup
}: AgentFeatureSetupStepProps): React.JSX.Element {
  const hasSelectedFeatures = hasSelectedOnboardingFeatureSetup(featureSetup)
  const showSetupAction = !featureSetupInstall

  return (
    <>
      <FeatureSetupChecklist value={featureSetup} onChange={onFeatureSetupChange} />
      {showSetupAction ? (
        <div className="mt-4 flex items-center">
          <Button
            type="button"
            variant="default"
            className="shrink-0"
            disabled={!hasSelectedFeatures || Boolean(setupBusyLabel)}
            onClick={onStartFeatureSetup}
          >
            {setupBusyLabel ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Download className="size-4" />
            )}
            {setupBusyLabel ??
              translate(
                'auto.components.onboarding.AgentFeatureSetupStep.97dcdc010f',
                'Install CLI & Skills'
              )}
          </Button>
        </div>
      ) : null}
      <BundledSkillInstallResultView className="mt-4" result={featureSetupInstall} error={null} />
    </>
  )
}
