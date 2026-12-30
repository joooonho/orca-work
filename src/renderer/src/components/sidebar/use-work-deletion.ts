import { useCallback, useMemo } from 'react'
import { toast } from 'sonner'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { getAllWorktreesFromState } from '@/store/selectors'
import { translate } from '@/i18n/i18n'
import { selectWorkMemberWorktrees } from './work-member-worktrees'
import { useWorkAutomations } from './use-work-automations'
import { deleteAutomationForTarget } from '@/components/automations/automation-host-client'

export type WorkDeletion = {
  /** Distinct projects with a member worktree in the Work. */
  projectCount: number
  /** Member worktrees `worktree.rm` can remove; main checkouts (migrated Works) are excluded. */
  removableWorktreeCount: number
  mainCheckoutMemberCount: number
  /** Assistants targeting the Work's document folders, which the delete would otherwise orphan. */
  automationCount: number
  /** Detaches every member, deletes the Work, then optionally removes the removable worktrees and the assistants. Throws when the Work itself could not be deleted. */
  confirmDelete: (options: {
    deleteMemberWorktrees: boolean
    deleteAutomations: boolean
  }) => Promise<void>
}

/**
 * One delete procedure for both places a Work can be deleted from (the Work
 * list and the sidebar header), so the member worktrees are handled the same:
 * detached by default, removed from disk only on explicit request.
 */
export function useWorkDeletion(groupId: string | null): WorkDeletion {
  const worktrees = useAppStore(useShallow((s) => getAllWorktreesFromState(s)))
  const deleteWorkWithFolderTerminals = useAppStore((s) => s.deleteWorkWithFolderTerminals)
  const updateWorktreeMeta = useAppStore((s) => s.updateWorktreeMeta)
  const removeWorktree = useAppStore((s) => s.removeWorktree)

  const members = useMemo(
    () => (groupId ? selectWorkMemberWorktrees(worktrees, groupId) : []),
    [groupId, worktrees]
  )
  const removableMembers = useMemo(
    () => members.filter((worktree) => !worktree.isMainWorktree),
    [members]
  )
  const projectCount = useMemo(
    () => new Set(members.map((member) => member.repoId)).size,
    [members]
  )
  const automationLinks = useWorkAutomations(groupId).links

  const confirmDelete = useCallback(
    async ({
      deleteMemberWorktrees,
      deleteAutomations
    }: {
      deleteMemberWorktrees: boolean
      deleteAutomations: boolean
    }) => {
      if (!groupId) {
        return
      }
      // Why: detach first so no worktree keeps pointing at a group that is about to vanish.
      await Promise.allSettled(
        members.map((worktree) => updateWorktreeMeta(worktree.id, { projectGroupId: null }))
      )
      const deleted = await deleteWorkWithFolderTerminals(groupId)
      if (!deleted) {
        toast.error(
          translate(
            'auto.components.sidebar.WorktreeList.workDeleteFailed',
            'Failed to delete Work'
          ),
          {
            description: translate(
              'auto.components.sidebar.WorktreeList.workDeleteFailedDesc',
              'Something went wrong while deleting the Work. Nothing was removed.'
            )
          }
        )
        // Why: throwing keeps the dialog open, since WorkDeleteDialog closes only on a resolved confirm.
        throw new Error('work_delete_failed')
      }
      // Why: only after the Work is really gone — a failed delete must leave the
      // assistants running, and `automationLinks` still identifies them even
      // though the folder workspace they pointed at no longer resolves.
      if (deleteAutomations && automationLinks.length > 0) {
        let failedAutomations = 0
        for (const link of automationLinks) {
          try {
            await deleteAutomationForTarget(link.automation)
          } catch (error) {
            console.error('Failed to delete the Work assistant:', error)
            failedAutomations += 1
          }
        }
        if (failedAutomations > 0) {
          toast.warning(
            translate(
              'auto.components.sidebar.useWorkDeletion.automationsNotDeleted',
              'Work deleted, but {{value0}} assistant(s) could not be removed.',
              { value0: failedAutomations }
            )
          )
        }
      }
      if (!deleteMemberWorktrees) {
        return
      }
      let failed = 0
      for (const worktree of removableMembers) {
        const result = await removeWorktree(worktree.id)
        if (!result.ok) {
          failed += 1
        }
      }
      if (failed > 0) {
        toast.warning(
          translate(
            'auto.components.sidebar.WorkListPane.worktreesNotDeleted',
            'Work deleted, but {{value0}} worktree(s) could not be removed.',
            { value0: failed }
          )
        )
      }
    },
    [
      automationLinks,
      deleteWorkWithFolderTerminals,
      groupId,
      members,
      removableMembers,
      removeWorktree,
      updateWorktreeMeta
    ]
  )

  return {
    projectCount,
    removableWorktreeCount: removableMembers.length,
    mainCheckoutMemberCount: members.length - removableMembers.length,
    automationCount: automationLinks.length,
    confirmDelete
  }
}
