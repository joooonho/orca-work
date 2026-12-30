import { isFolderWorkspaceWorkspaceId } from '../../../../shared/folder-workspace-selector'
import { resolveRuntimePath } from '../../../../shared/cross-platform-path'
import type { Automation } from '../../../../shared/automations-types'

const AGENT_RULE_FILENAME: Record<string, string> = {
  claude: 'CLAUDE.md',
  codex: 'AGENTS.md'
}

/**
 * Folder-workspace automations keep their real instructions in the agent's rule
 * file, which the agent picks up from cwd. Surfacing the path is what makes those
 * rules discoverable from the automation screen instead of only on disk.
 */
export function getAutomationRuleFilePath(
  automation: Pick<Automation, 'workspaceId' | 'agentId'>,
  workspacePath: string | null | undefined
): string | null {
  if (!workspacePath || !isFolderWorkspaceWorkspaceId(automation.workspaceId)) {
    return null
  }
  const filename = AGENT_RULE_FILENAME[automation.agentId]
  return filename ? resolveRuntimePath(workspacePath, filename) : null
}
