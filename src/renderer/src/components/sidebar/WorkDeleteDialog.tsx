import React, { useCallback, useId, useRef, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { translate } from '@/i18n/i18n'

type WorkDeleteDialogProps = {
  open: boolean
  workName: string
  projectCount: number
  /** Member worktrees Orca can remove from disk (main checkouts are never removable). */
  removableWorktreeCount: number
  /** Member worktrees that are main checkouts: detached only, never deleted. */
  mainCheckoutMemberCount: number
  /** Terminals attached to the Work's document folder that this delete will close. */
  folderTerminalCount: number
  /** Assistants targeting this Work's document folders; left alone they keep running against a folder Orca can no longer resolve. */
  automationCount: number
  onOpenChange: (open: boolean) => void
  onConfirm: (options: {
    deleteMemberWorktrees: boolean
    deleteAutomations: boolean
  }) => Promise<void> | void
}

export function WorkDeleteDialog({
  open,
  workName,
  projectCount,
  removableWorktreeCount,
  mainCheckoutMemberCount,
  folderTerminalCount,
  automationCount,
  onOpenChange,
  onConfirm
}: WorkDeleteDialogProps): React.JSX.Element {
  const [deleting, setDeleting] = useState(false)
  const [deleteMemberWorktrees, setDeleteMemberWorktrees] = useState(false)
  // Why: default on — an assistant left behind keeps firing on schedule at a folder
  // this delete removes, which is worse than the folders a worktree delete leaves.
  const [deleteAutomations, setDeleteAutomations] = useState(true)
  const [wasOpen, setWasOpen] = useState(open)
  const mountedRef = useRef(true)
  const confirmButtonRef = useRef<HTMLButtonElement>(null)
  const deleteWorktreesCheckboxId = useId()
  const deleteAutomationsCheckboxId = useId()

  const handleDialogContentRef = useCallback((node: HTMLDivElement | null): void => {
    // Why: deleting can resolve after the dialog closes; the content ref keeps
    // late completions from mutating stale dialog state without an Effect.
    mountedRef.current = node !== null
  }, [])

  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      // Why: deleting worktrees is opt-in every time; a remembered tick would be a surprise.
      setDeleteMemberWorktrees(false)
      setDeleteAutomations(true)
      if (deleting) {
        setDeleting(false)
      }
    }
  }

  const handleConfirm = useCallback(async () => {
    if (deleting) {
      return
    }
    setDeleting(true)
    try {
      await onConfirm({
        deleteMemberWorktrees: deleteMemberWorktrees && removableWorktreeCount > 0,
        deleteAutomations: deleteAutomations && automationCount > 0
      })
      if (mountedRef.current) {
        setDeleting(false)
        onOpenChange(false)
      }
    } catch (error) {
      console.error('Failed to delete work:', error)
      if (mountedRef.current) {
        setDeleting(false)
      }
    }
  }, [
    automationCount,
    deleteAutomations,
    deleteMemberWorktrees,
    deleting,
    onConfirm,
    onOpenChange,
    removableWorktreeCount
  ])

  const willDeleteWorktrees = deleteMemberWorktrees && removableWorktreeCount > 0
  const memberWorktreeCount = removableWorktreeCount + mainCheckoutMemberCount

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && deleting) {
          return
        }
        onOpenChange(nextOpen)
      }}
    >
      <DialogContent
        ref={handleDialogContentRef}
        className="max-w-sm sm:max-w-sm"
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          confirmButtonRef.current?.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-sm">
            {translate('auto.components.sidebar.WorkDeleteDialog.title', 'Delete Work')}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {translate('auto.components.sidebar.WorkDeleteDialog.confirm', 'Delete')}{' '}
            <span className="break-all font-medium text-foreground">{workName}</span>.
          </DialogDescription>
        </DialogHeader>

        <ul className="space-y-1 text-xs text-muted-foreground">
          {folderTerminalCount > 0 ? (
            <li>
              {translate(
                'auto.components.sidebar.WorkDeleteDialog.closesTerminals',
                'Closes {{value0}} terminal(s) running in this Work’s document folder.',
                { value0: folderTerminalCount }
              )}
            </li>
          ) : null}
          {projectCount > 0 ? (
            <li>
              {translate(
                'auto.components.sidebar.WorkDeleteDialog.detachesWorktrees',
                'Detaches {{value0}} worktree(s) across {{value1}} project(s). The projects themselves stay in Orca.',
                { value0: memberWorktreeCount, value1: projectCount }
              )}
            </li>
          ) : null}
          {automationCount > 0 ? (
            <li>
              {deleteAutomations
                ? translate(
                    'auto.components.sidebar.WorkDeleteDialog.deletesAutomations',
                    'Deletes {{value0}} assistant(s) running in this Work.',
                    { value0: automationCount }
                  )
                : translate(
                    'auto.components.sidebar.WorkDeleteDialog.keepsAutomations',
                    'Keeps {{value0}} assistant(s), which will run against a document folder that no longer exists.',
                    { value0: automationCount }
                  )}
            </li>
          ) : null}
          <li>
            {willDeleteWorktrees
              ? translate(
                  'auto.components.sidebar.WorkDeleteDialog.deletesWorktreeFolders',
                  'Removes {{value0}} worktree folder(s) from disk. Uncommitted changes in them are lost.',
                  { value0: removableWorktreeCount }
                )
              : translate(
                  'auto.components.sidebar.WorkDeleteDialog.keepsFolders',
                  'No folders on disk are deleted.'
                )}
          </li>
        </ul>

        {memberWorktreeCount > 0 ? (
          <label
            htmlFor={deleteWorktreesCheckboxId}
            className={`flex items-start gap-2 text-xs ${
              removableWorktreeCount > 0 ? 'text-foreground' : 'text-muted-foreground'
            }`}
          >
            <Checkbox
              id={deleteWorktreesCheckboxId}
              className="mt-0.5"
              checked={deleteMemberWorktrees}
              disabled={deleting || removableWorktreeCount === 0}
              onCheckedChange={(checked) => setDeleteMemberWorktrees(checked === true)}
              data-work-delete-worktrees
            />
            <span>
              {translate(
                'auto.components.sidebar.WorkDeleteDialog.deleteWorktreesOption',
                'Also delete the member worktrees ({{value0}})',
                { value0: removableWorktreeCount }
              )}
              {mainCheckoutMemberCount > 0 ? (
                <>
                  {' '}
                  <span className="text-muted-foreground">
                    {translate(
                      'auto.components.sidebar.WorkDeleteDialog.mainCheckoutsExcluded',
                      '— {{value0}} main checkout(s) are never deleted.',
                      { value0: mainCheckoutMemberCount }
                    )}
                  </span>
                </>
              ) : null}
            </span>
          </label>
        ) : null}

        {automationCount > 0 ? (
          <label
            htmlFor={deleteAutomationsCheckboxId}
            className="flex items-start gap-2 text-xs text-foreground"
          >
            <Checkbox
              id={deleteAutomationsCheckboxId}
              className="mt-0.5"
              checked={deleteAutomations}
              disabled={deleting}
              onCheckedChange={(checked) => setDeleteAutomations(checked === true)}
              data-work-delete-automations
            />
            <span>
              {translate(
                'auto.components.sidebar.WorkDeleteDialog.deleteAutomationsOption',
                'Also delete the assistants ({{value0}})',
                { value0: automationCount }
              )}
            </span>
          </label>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-xs"
            disabled={deleting}
            onClick={() => onOpenChange(false)}
          >
            {translate('auto.components.sidebar.WorkDeleteDialog.cancel', 'Cancel')}
          </Button>
          <Button
            ref={confirmButtonRef}
            type="button"
            variant="destructive"
            size="sm"
            className="text-xs"
            disabled={deleting}
            onClick={handleConfirm}
          >
            {deleting
              ? translate('auto.components.sidebar.WorkDeleteDialog.deleting', 'Deleting...')
              : translate('auto.components.sidebar.WorkDeleteDialog.delete', 'Delete Work')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
