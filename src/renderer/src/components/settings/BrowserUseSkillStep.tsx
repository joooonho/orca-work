import type { ReactNode } from 'react'
import { ORCA_CLI_SKILL_NAME } from '@/lib/agent-feature-install-commands'
import { AgentSkillSetupPanel } from './AgentSkillSetupPanel'
import { StepBadge } from './BrowserUseStepBadge'
import { translate } from '@/i18n/i18n'

type Props = {
  runtime?: 'host' | 'wsl'
  skillDetected: boolean
  skillLoading: boolean
  skillError: string | null
  disabled?: boolean
  preInstallNotice?: ReactNode
  getPrerequisiteStatus?: () => Promise<Awaited<ReturnType<typeof window.api.cli.getInstallStatus>>>
  onBeforeInstall?: () => void | Promise<void>
  onRecheck: () => void | Promise<unknown>
}

export function BrowserUseSkillStep({
  runtime,
  skillDetected,
  skillLoading,
  skillError,
  disabled = false,
  preInstallNotice,
  getPrerequisiteStatus,
  onBeforeInstall,
  onRecheck
}: Props): React.JSX.Element {
  return (
    <AgentSkillSetupPanel
      variant="inline"
      title={translate(
        'auto.components.settings.BrowserUseSkillStep.459e24eebc',
        'Browser Use skill'
      )}
      description={translate(
        'auto.components.settings.BrowserUseSkillStep.0871b6998d',
        "Enables agents to navigate and verify pages in Orca's browser."
      )}
      skillNames={[ORCA_CLI_SKILL_NAME]}
      runtime={runtime}
      installed={skillDetected}
      loading={skillLoading}
      error={skillError}
      installDisabled={disabled}
      leading={<StepBadge index={2} state={skillDetected ? 'done' : 'pending'} />}
      preInstallNotice={preInstallNotice}
      getPrerequisiteStatus={getPrerequisiteStatus}
      onBeforeInstall={onBeforeInstall}
      onRecheck={onRecheck}
    />
  )
}
