import {
  activateAndRevealFolderWorkspace,
  activateAndRevealWorktree
} from '@/lib/worktree-activation'
import { activateShowingLiveAgentFirst } from '@/lib/show-live-agent-first'
import { parseWorkspaceKey } from '../../../shared/workspace-scope'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'

export async function activateWorktreeFromSidebar(worktreeId: string): Promise<void> {
  const workspaceScope = parseWorkspaceKey(worktreeId)
  if (workspaceScope?.type === 'folder') {
    await activateShowingLiveAgentFirst(worktreeId, () =>
      activateAndRevealFolderWorkspace(workspaceScope.folderWorkspaceId)
    )
    return
  }

  if (typeof window !== 'undefined' && window.api?.ephemeralVm?.resumeWorkspace) {
    try {
      await window.api.ephemeralVm.resumeWorkspace({ workspaceId: worktreeId })
    } catch (error) {
      toast.error(
        translate(
          'auto.lib.sidebarWorktreeActivation.wakeEphemeralVmFailed',
          'Failed to wake ephemeral VM workspace'
        ),
        {
          description: error instanceof Error ? error.message : String(error)
        }
      )
      return
    }
  }

  // Why: sidebar clicks already happen on a visible row; revealing again can
  // jump duplicate pinned/canonical entries back to the first mounted copy.
  await activateShowingLiveAgentFirst(worktreeId, () =>
    activateAndRevealWorktree(worktreeId, { revealInSidebar: false })
  )
}
