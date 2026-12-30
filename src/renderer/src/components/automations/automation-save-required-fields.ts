import { isFolderWorkspaceWorkspaceId } from '../../../../shared/folder-workspace-selector'
import type { AutomationWorkspaceMode } from '../../../../shared/automations-types'

export type AutomationSaveBlocker = 'project-required' | 'workspace-required' | 'prompt-required'

/**
 * What a draft still needs before it can be saved.
 *
 * The prompt is optional for a folder workspace: its instructions live in the
 * agent's rule file (see `automation-rule-file.ts`), which the agent reads from
 * cwd, so a prompt would only repeat what is already there. A worktree target has
 * no such file, and an empty prompt would launch an agent with nothing to do.
 */
export function getAutomationSaveBlocker(draft: {
  projectId: string
  workspaceId: string
  workspaceMode: AutomationWorkspaceMode
  prompt: string
  /** Hermes automations run through an external manager that requires both. */
  isExternal: boolean
}): AutomationSaveBlocker | null {
  if (!draft.projectId) {
    return 'project-required'
  }
  if ((draft.workspaceMode === 'existing' || draft.isExternal) && !draft.workspaceId) {
    return 'workspace-required'
  }
  const targetsFolderWorkspace =
    !draft.isExternal && isFolderWorkspaceWorkspaceId(draft.workspaceId)
  if (!targetsFolderWorkspace && !draft.prompt.trim()) {
    return 'prompt-required'
  }
  return null
}
