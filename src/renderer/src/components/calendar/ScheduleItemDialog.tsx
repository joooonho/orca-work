import React, { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import type { ScheduleItem } from '../../../../shared/types'
import { isWorkGroup } from '../../../../shared/project-groups'
import { ScheduleItemForm, type ScheduleItemDraft } from './ScheduleItemForm'

export type ScheduleItemDialogState =
  | { mode: 'closed' }
  | { mode: 'create'; date: string }
  | { mode: 'edit'; item: ScheduleItem }

function draftFor(state: ScheduleItemDialogState): ScheduleItemDraft {
  if (state.mode === 'edit') {
    return {
      title: state.item.title,
      date: state.item.date,
      time: state.item.time ?? '',
      projectGroupId: state.item.projectGroupId,
      note: state.item.note ?? '',
      color: state.item.color ?? ''
    }
  }
  return {
    title: '',
    date: state.mode === 'create' ? state.date : '',
    time: '',
    projectGroupId: null,
    note: '',
    color: ''
  }
}

/** Create or edit one schedule item with an explicit Save — no per-field autosave. */
export function ScheduleItemDialog({
  state,
  onClose
}: {
  state: ScheduleItemDialogState
  onClose: () => void
}): React.JSX.Element {
  const projectGroups = useAppStore((s) => s.projectGroups)
  const createScheduleItem = useAppStore((s) => s.createScheduleItem)
  const updateScheduleItem = useAppStore((s) => s.updateScheduleItem)
  const deleteScheduleItem = useAppStore((s) => s.deleteScheduleItem)
  const [draft, setDraft] = useState<ScheduleItemDraft>(() => draftFor(state))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const works = projectGroups.filter(isWorkGroup)
  const open = state.mode !== 'closed'

  // Why: the dialog stays mounted; reseed the draft whenever it opens for a different target.
  useEffect(() => {
    setDraft(draftFor(state))
    setError(null)
  }, [state])

  const canSave = draft.title.trim().length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(draft.date) && !saving

  const save = async (): Promise<void> => {
    if (!canSave) {
      return
    }
    setSaving(true)
    setError(null)
    const payload = {
      title: draft.title.trim(),
      date: draft.date,
      time: draft.time,
      projectGroupId: draft.projectGroupId,
      note: draft.note.trim(),
      color: draft.color
    }
    const ok =
      state.mode === 'edit'
        ? await updateScheduleItem(state.item.id, payload)
        : (await createScheduleItem({
            ...payload,
            ...(payload.time ? {} : { time: undefined })
          })) !== null
    setSaving(false)
    if (ok) {
      onClose()
    } else {
      setError(
        translate(
          'auto.components.calendar.ScheduleItemDialog.saveFailed',
          'Could not save the item.'
        )
      )
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent className="max-w-md" data-schedule-item-dialog>
        <DialogHeader>
          <DialogTitle>
            {state.mode === 'edit'
              ? translate('auto.components.calendar.ScheduleItemDialog.editTitle', 'Edit item')
              : translate('auto.components.calendar.ScheduleItemDialog.createTitle', 'New item')}
          </DialogTitle>
        </DialogHeader>
        <ScheduleItemForm
          draft={draft}
          works={works}
          onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
          onSubmit={() => void save()}
        />
        {error ? (
          <p className="text-xs text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <DialogFooter className="flex items-center sm:justify-between">
          <div className="flex items-center gap-1">
            {state.mode === 'edit' ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 gap-1 px-2 text-xs text-destructive hover:text-destructive"
                  onClick={() => {
                    void deleteScheduleItem(state.item.id)
                    onClose()
                  }}
                >
                  <Trash2 className="size-3.5" />
                  {translate('auto.components.calendar.ScheduleItemDialog.delete', 'Delete')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 text-xs"
                  onClick={() => {
                    void updateScheduleItem(state.item.id, { done: !state.item.done })
                    onClose()
                  }}
                >
                  {state.item.done
                    ? translate('auto.components.calendar.ScheduleItemDialog.reopen', 'Reopen')
                    : translate(
                        'auto.components.calendar.ScheduleItemDialog.markDone',
                        'Mark done'
                      )}
                </Button>
              </>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="h-8" onClick={onClose}>
              {translate('auto.components.calendar.ScheduleItemDialog.cancel', 'Cancel')}
            </Button>
            <Button size="sm" className="h-8" disabled={!canSave} onClick={() => void save()}>
              {translate('auto.components.calendar.ScheduleItemDialog.save', 'Save')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
