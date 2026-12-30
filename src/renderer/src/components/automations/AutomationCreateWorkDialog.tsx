import React, { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAppStore } from '@/store'
import { useMountedRef } from '@/hooks/useMountedRef'
import { formatFolderWorkspaceCreateError } from '@/lib/folder-workspace-path-status'
import { WorkDocumentFolderField } from '@/components/sidebar/WorkDocumentFolderField'
import { translate } from '@/i18n/i18n'
import {
  canSubmitAutomationWork,
  createAutomationWork,
  EMPTY_AUTOMATION_WORK_DRAFT,
  type AutomationWorkDraft
} from './automation-work-creation'
import type { AutomationFolderWorkspaceOption } from './automation-target-options'

/**
 * Creates a Work ("일") from inside the automation editor so an assistant can be
 * set up without leaving for the sidebar first. Only the name and the document
 * folder are asked for — see `automation-work-creation.ts` for why the rest of a
 * Work's slots stay empty.
 */
export function AutomationCreateWorkDialog({
  open,
  onOpenChange,
  onCreated
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (option: AutomationFolderWorkspaceOption) => void
}): React.JSX.Element {
  const createProjectGroup = useAppStore((s) => s.createProjectGroup)
  const createFolderWorkspace = useAppStore((s) => s.createFolderWorkspace)
  const mountedRef = useMountedRef()
  const [draft, setDraft] = useState<AutomationWorkDraft>(EMPTY_AUTOMATION_WORK_DRAFT)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) {
      setDraft(EMPTY_AUTOMATION_WORK_DRAFT)
      setSubmitting(false)
    }
  }, [open])

  const handleFolderChange = useCallback(
    (next: { folderPath: string; status: AutomationWorkDraft['status'] }) => {
      setDraft((current) => ({ ...current, ...next }))
    },
    []
  )

  const handleSubmit = useCallback(
    async (event?: React.FormEvent<HTMLFormElement>) => {
      event?.preventDefault()
      if (!canSubmitAutomationWork(draft) || submitting) {
        return
      }
      setSubmitting(true)
      try {
        const option = await createAutomationWork(draft, {
          createProjectGroup,
          createFolderWorkspace
        })
        toast.success(
          translate(
            'auto.components.automations.AutomationCreateWorkDialog.created',
            'Work created'
          ),
          { description: option.workName ?? option.folderWorkspace.name }
        )
        onCreated(option)
        onOpenChange(false)
      } catch (error) {
        const { title, description } = formatFolderWorkspaceCreateError(error)
        toast.error(title, { description })
        if (mountedRef.current) {
          setSubmitting(false)
        }
      }
    },
    [
      createFolderWorkspace,
      createProjectGroup,
      draft,
      mountedRef,
      onCreated,
      onOpenChange,
      submitting
    ]
  )

  return (
    <Dialog open={open} onOpenChange={submitting ? undefined : onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {translate('auto.components.automations.AutomationCreateWorkDialog.title', 'New Work')}
          </DialogTitle>
          <DialogDescription>
            {translate(
              'auto.components.automations.AutomationCreateWorkDialog.description',
              'Creates a Work with just a document folder, and points this automation at it.'
            )}
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-4" onSubmit={(event) => void handleSubmit(event)}>
          <div className="space-y-1.5">
            <Label className="text-xs" htmlFor="automation-work-name">
              {translate('auto.components.automations.AutomationCreateWorkDialog.name', 'Name')}
            </Label>
            <Input
              id="automation-work-name"
              value={draft.name}
              disabled={submitting}
              autoFocus
              spellCheck={false}
              className="h-8 text-xs"
              placeholder={translate(
                'auto.components.automations.AutomationCreateWorkDialog.namePlaceholder',
                'Defaults to the folder’s name'
              )}
              onChange={(event) =>
                setDraft((current) => ({ ...current, name: event.target.value }))
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">
              {translate(
                'auto.components.automations.AutomationCreateWorkDialog.folder',
                'Document folder'
              )}
            </Label>
            <WorkDocumentFolderField
              folderPath={draft.folderPath}
              status={draft.status}
              disabled={submitting}
              onChange={handleFolderChange}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              {translate('auto.components.automations.AutomationCreateWorkDialog.cancel', 'Cancel')}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submitting || !canSubmitAutomationWork(draft)}
            >
              {submitting
                ? translate(
                    'auto.components.automations.AutomationCreateWorkDialog.creating',
                    'Creating…'
                  )
                : translate(
                    'auto.components.automations.AutomationCreateWorkDialog.submit',
                    'Create Work'
                  )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
