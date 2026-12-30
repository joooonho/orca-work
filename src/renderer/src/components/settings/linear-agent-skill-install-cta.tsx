import { useMemo } from 'react'
import { Copy, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { IntegrationStatusPill } from '@/components/integration-status-pill'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  GLOBAL_AGENT_SKILL_SOURCE_KINDS,
  useInstalledAgentSkillNames
} from '@/hooks/useInstalledAgentSkills'
import { buildBundledSkillInstallCliCommand } from '../../../../shared/bundled-skill-install'
import {
  LINEAR_AGENT_SKILL_NAMES,
  ORCA_LINEAR_SKILL_NAME
} from '@/lib/agent-feature-install-commands'
import { getLinearAgentSkillUpdateTarget } from '@/lib/linear-agent-skill-update-target'
import { cn } from '@/lib/utils'
import { getLinearAgentSkillSetupInlineRuntimeCopy } from '../sidebar/linear-agent-skill-setup-copy'
import {
  getCurrentPlatform,
  getLinearPromptAgentRuntime,
  getLinearPromptSkillDiscoveryTarget,
  type LinearAgentSkillPromptSettings
} from '../sidebar/linear-agent-skill-runtime'
import {
  useIntegrationCommandRowClass,
  useIntegrationSubordinateRowClass
} from './integration-card-presentation'
import { translate } from '@/i18n/i18n'

type LinearAgentSkillInstallCtaProps = {
  settings: LinearAgentSkillPromptSettings | null | undefined
}

// Why: the Linear task provider and the orca-linear agent skill are decoupled
// setups; this section bridges them so connecting the provider also surfaces
// the skill agents need to read and edit Linear tasks.
export function LinearAgentSkillInstallCta({
  settings
}: LinearAgentSkillInstallCtaProps): React.JSX.Element {
  // Why: mirror the sidebar setup prompt's runtime resolution so both surfaces
  // agree on which machine (host vs. WSL distro) is scanned and installed to.
  const remote = Boolean(settings?.activeRuntimeEnvironmentId?.trim())
  const agentRuntime = useMemo(
    () => getLinearPromptAgentRuntime(settings, getCurrentPlatform(), remote),
    [remote, settings]
  )
  const skillDiscoveryTarget = useMemo(
    () => getLinearPromptSkillDiscoveryTarget(agentRuntime),
    [agentRuntime]
  )
  const skill = useInstalledAgentSkillNames(LINEAR_AGENT_SKILL_NAMES, {
    discoveryTarget: skillDiscoveryTarget,
    sourceKinds: GLOBAL_AGENT_SKILL_SOURCE_KINDS
  })
  // Why: the CLI asks the running app to copy its bundled skill, so the same
  // command installs and updates; WSL homes are out of the installer's reach.
  const command = useMemo(
    () =>
      agentRuntime.runtime === 'wsl'
        ? null
        : buildBundledSkillInstallCliCommand([
            getLinearAgentSkillUpdateTarget(skill.skills, skill.installed).skillName
          ]),
    [agentRuntime, skill.installed, skill.skills]
  )
  const subordinateRowClass = useIntegrationSubordinateRowClass('space-y-1.5')
  const commandRowClass = useIntegrationCommandRowClass()

  const copyCommand = async (): Promise<void> => {
    if (!command) {
      return
    }
    try {
      await window.api.ui.writeClipboardText(command)
      toast.success(
        translate(
          'auto.components.settings.linear.agent.skill.install.cta.copiedCommand',
          'Copied command.'
        )
      )
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : translate(
              'auto.components.settings.linear.agent.skill.install.cta.copyFailed',
              'Failed to copy command.'
            )
      )
    }
  }

  return (
    <div className={subordinateRowClass}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs font-medium text-foreground">
          {translate(
            'auto.components.settings.linear.agent.skill.install.cta.skillLabel',
            'Agent skill:'
          )}{' '}
          <span className="font-mono text-[11px]">{ORCA_LINEAR_SKILL_NAME}</span>
        </p>
        {skill.loading ? (
          <IntegrationStatusPill tone="neutral">
            {translate(
              'auto.components.settings.linear.agent.skill.install.cta.checking',
              'Checking...'
            )}
          </IntegrationStatusPill>
        ) : skill.installed ? (
          <IntegrationStatusPill tone="connected">
            {translate(
              'auto.components.settings.linear.agent.skill.install.cta.installed',
              'Installed'
            )}
          </IntegrationStatusPill>
        ) : (
          <IntegrationStatusPill tone="attention">
            {translate(
              'auto.components.settings.linear.agent.skill.install.cta.notInstalled',
              'Not installed'
            )}
          </IntegrationStatusPill>
        )}
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="ml-auto gap-1.5"
          onClick={() => void skill.refresh()}
          disabled={skill.loading}
        >
          <RefreshCw className={cn('size-3', skill.loading && 'animate-spin')} />
          {translate('auto.components.settings.linear.agent.skill.install.cta.recheck', 'Re-check')}
        </Button>
      </div>
      {skill.error ? <p className="text-xs text-destructive">{skill.error}</p> : null}
      {!skill.loading && (
        <>
          <p className="text-xs text-muted-foreground">
            {skill.installed
              ? translate(
                  'auto.components.settings.linear.agent.skill.install.cta.installedDescription',
                  'Agent skill installed. To update it, run:'
                )
              : translate(
                  'auto.components.settings.linear.agent.skill.install.cta.description',
                  'Let your agents read and edit Linear tasks.'
                )}
          </p>
          {command ? (
            <div className={commandRowClass}>
              <code className="scrollbar-sleek min-w-0 flex-1 overflow-x-auto whitespace-nowrap">
                {command}
              </code>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="shrink-0"
                    aria-label={translate(
                      'auto.components.settings.linear.agent.skill.install.cta.copyCommand',
                      'Copy command'
                    )}
                    onClick={() => void copyCommand()}
                  >
                    <Copy className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={4}>
                  {translate(
                    'auto.components.settings.linear.agent.skill.install.cta.copyCommand',
                    'Copy command'
                  )}
                </TooltipContent>
              </Tooltip>
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              {translate(
                'auto.components.settings.AgentSkillSetupPanel.wslUnsupported',
                'Installing skills into WSL is not supported yet. Switch the agent runtime to this device to install the skills bundled with Orca.'
              )}
            </p>
          )}
          {remote || agentRuntime.runtime === 'wsl' ? (
            <p className="text-[11px] text-muted-foreground/70">
              {getLinearAgentSkillSetupInlineRuntimeCopy(remote, agentRuntime)}
            </p>
          ) : null}
        </>
      )}
    </div>
  )
}
