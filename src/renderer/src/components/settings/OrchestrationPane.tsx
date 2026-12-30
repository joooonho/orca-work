import { useState } from 'react'
import { ArrowRightLeft, GitBranch, ListChecks, Workflow, type LucideIcon } from 'lucide-react'
import { ORCHESTRATION_SKILL_NAME } from '@/lib/agent-feature-install-commands'
import type { SkillUsageExample } from '@/lib/skill-usage-example'
import {
  AGENT_SKILL_CLI_PREREQUISITE_NOTICE,
  ensureOrcaCliAvailableForAgentSkillTerminal
} from '@/lib/agent-skill-cli-prerequisite'
import { buildBundledSkillInstallCliCommand } from '../../../../shared/bundled-skill-install'
import { getOrchestrationUsageExamples } from '@/lib/orchestration-usage-examples'
import {
  GLOBAL_AGENT_SKILL_SOURCE_KINDS,
  useInstalledAgentSkill
} from '@/hooks/useInstalledAgentSkills'
import { useActiveProjectSkillRuntime } from '@/hooks/useActiveProjectSkillRuntime'
import { SearchableSetting } from './SearchableSetting'
import { matchesSettingsSearch } from './settings-search'
import { useAppStore } from '../../store'
import { getOrchestrationPaneSearchEntries } from './orchestration-search'
import { AgentSkillSetupPanel } from './AgentSkillSetupPanel'
import { getWslCliDistroRequest } from './CliSkillRuntimeSetup'
import { OrchestrationSkillAgentCoverage } from './OrchestrationSkillAgentCoverage'
import { SkillUsageExamplesSection } from './SkillUsageExamplesSection'
import { OrchestrationSkillPromptDialog } from './OrchestrationSkillPromptDialog'
import { OrchestrationWorkerPermissionSetting } from './OrchestrationWorkerPermissionSetting'
import { translate } from '@/i18n/i18n'

const EXAMPLE_ICONS = {
  handoff: ArrowRightLeft,
  'worktree-handoff': ArrowRightLeft,
  'child-sequence': ListChecks,
  'child-parallel': GitBranch,
  'child-worktrees': Workflow
} as const

function resolveOrchestrationExampleIcon(example: SkillUsageExample): LucideIcon {
  return EXAMPLE_ICONS[example.id as keyof typeof EXAMPLE_ICONS] ?? Workflow
}

export function OrchestrationPane(): React.JSX.Element {
  const searchQuery = useAppStore((s) => s.settingsSearchQuery)
  const showOrchestration = matchesSettingsSearch(searchQuery, getOrchestrationPaneSearchEntries())
  const [skillPromptOpen, setSkillPromptOpen] = useState(false)
  const activeSkillRuntime = useActiveProjectSkillRuntime()
  const orchestrationCliCommand = buildBundledSkillInstallCliCommand([ORCHESTRATION_SKILL_NAME])

  const {
    installed: orchestrationSkillDetected,
    loading: orchestrationSkillLoading,
    error: orchestrationSkillError,
    skills: discoveredSkills,
    refresh: refreshOrchestrationSkill
  } = useInstalledAgentSkill(ORCHESTRATION_SKILL_NAME, {
    discoveryTarget: activeSkillRuntime.discoveryTarget,
    sourceKinds: GLOBAL_AGENT_SKILL_SOURCE_KINDS
  })

  if (!showOrchestration) {
    return <div />
  }

  return (
    <SearchableSetting
      title={translate(
        'auto.components.settings.OrchestrationPane.191ac34567',
        'Agent Orchestration'
      )}
      description={translate(
        'auto.components.settings.OrchestrationPane.2aacdb0517',
        'Coordinate coding agents across handoffs, worktree handovers, and child-agent work.'
      )}
      keywords={getOrchestrationPaneSearchEntries()[0].keywords}
      className="space-y-5 py-2"
    >
      <AgentSkillSetupPanel
        title={translate(
          'auto.components.settings.OrchestrationPane.07641b9768',
          'Orchestration skill'
        )}
        description={translate(
          'auto.components.settings.OrchestrationPane.9bedd2a6e5',
          'Enables agents to hand off context and coordinate work through Orca.'
        )}
        skillNames={[ORCHESTRATION_SKILL_NAME]}
        runtime={activeSkillRuntime.agentRuntime?.runtime}
        installed={orchestrationSkillDetected}
        loading={orchestrationSkillLoading}
        error={activeSkillRuntime.installDisabledReason ?? orchestrationSkillError}
        installDisabled={Boolean(activeSkillRuntime.installDisabledReason)}
        icon={<Workflow className="size-5" />}
        preInstallNotice={AGENT_SKILL_CLI_PREREQUISITE_NOTICE}
        getPrerequisiteStatus={() =>
          activeSkillRuntime.agentRuntime?.runtime === 'wsl'
            ? window.api.cli.getWslInstallStatus(
                getWslCliDistroRequest(activeSkillRuntime.agentRuntime)
              )
            : window.api.cli.getInstallStatus()
        }
        onBeforeInstall={async () => {
          useAppStore.getState().recordFeatureInteraction('agent-orchestration-setup')
          await ensureOrcaCliAvailableForAgentSkillTerminal()
        }}
        actionHint={
          // Installed updates stay on the primary panel so there is only one update path.
          activeSkillRuntime.installDisabledReason || orchestrationSkillDetected ? null : (
            <p className="text-[12px] leading-snug text-muted-foreground">
              {translate(
                'auto.components.settings.OrchestrationPane.832f1f3ee6',
                'Prefer your own terminal?'
              )}{' '}
              <button
                type="button"
                className="font-medium text-foreground underline-offset-2 hover:underline"
                onClick={() => {
                  setSkillPromptOpen(true)
                }}
              >
                {translate(
                  'auto.components.settings.OrchestrationPane.7bc082f4de',
                  'Copy install command'
                )}
              </button>
            </p>
          )
        }
        footer={
          <OrchestrationSkillAgentCoverage
            embedded
            skills={discoveredSkills}
            loading={orchestrationSkillLoading}
          />
        }
        onRecheck={refreshOrchestrationSkill}
        // Why: the local-host-only freshness scan cannot vouch for a WSL runtime,
        // so fall back to the presence-only pill there (mirrors the Computer Use card).
        freshnessSkillName={
          activeSkillRuntime.agentRuntime?.runtime === 'wsl' ? undefined : ORCHESTRATION_SKILL_NAME
        }
      />

      <OrchestrationWorkerPermissionSetting />

      <OrchestrationSkillPromptDialog
        command={orchestrationCliCommand}
        open={skillPromptOpen}
        onOpenChange={setSkillPromptOpen}
      />

      <SkillUsageExamplesSection
        heading={translate(
          'auto.components.settings.OrchestrationPane.ae79504732',
          'How to use it'
        )}
        description={translate(
          'auto.components.settings.OrchestrationPane.52e0634e2c',
          'Ask a coordinator agent to use orchestration for handoffs, worktree handovers, and sequential or parallel child agents.'
        )}
        examples={getOrchestrationUsageExamples()}
        resolveIcon={resolveOrchestrationExampleIcon}
        slashCommand={`/${ORCHESTRATION_SKILL_NAME}`}
      />
    </SearchableSetting>
  )
}
