import React, { useId, useState } from 'react'
import { toast } from 'sonner'
import { Checkbox } from '@/components/ui/checkbox'
import { useConfirmationDialog } from '@/components/confirmation-dialog'
import { translate } from '@/i18n/i18n'
import type { WorkLinkedSource } from '../../../../shared/work-linked-sources'
import type { WorkRoomFailure } from '../../../../shared/work-room-types'
import { describeSendRefusal } from '../intake/work-room-send-copy'
import { roomDisplayName } from './work-messenger-rooms'

function toggleFailure(failure: Partial<WorkRoomFailure> | null | undefined): string {
  if (failure?.reason === 'room-not-linked') {
    return translate(
      'auto.components.sidebar.WorkRoomDirectSendToggle.roomNotLinked',
      'This room is no longer linked to the Work. Reopen the Work to see its rooms.'
    )
  }
  if (failure?.reason === 'not-available') {
    return describeSendRefusal({ reason: 'not-available', errorKind: '', message: '' })
  }
  return translate(
    'auto.components.sidebar.WorkRoomDirectSendToggle.failed',
    'Could not change direct send for all agents ({{kind}}).',
    { kind: failure?.errorKind || 'unavailable' }
  )
}

/**
 * A linked room's "direct send for all agents" switch (23 S3). It saves at once through
 * its own IPC, apart from the edit form, which never writes direct sending.
 */
export function WorkRoomDirectSendToggle({
  groupId,
  room,
  saved,
  disabled
}: {
  groupId: string
  room: WorkLinkedSource
  /** The room as stored; undefined for a room linked in this edit and not saved yet. */
  saved: WorkLinkedSource | undefined
  disabled?: boolean
}): React.JSX.Element {
  const confirm = useConfirmationDialog()
  const id = useId()
  const [answered, setAnswered] = useState<{ over: boolean | undefined; value: boolean } | null>(
    null
  )
  const [saving, setSaving] = useState(false)
  const stored = saved?.allowDirectSend
  // Why: the answer stands only until the store's refresh after the write lands, then the store is the truth.
  const checked = answered && answered.over === stored ? answered.value : (stored ?? false)
  const name = roomDisplayName(room)

  const change = async (allow: boolean): Promise<void> => {
    if (
      allow &&
      !(await confirm({
        title: translate(
          'auto.components.sidebar.WorkRoomDirectSendToggle.confirmTitle',
          'Let every agent of this Work send to {{room}} without your review?',
          { room: name }
        ),
        description:
          room.kind === 'group'
            ? translate(
                'auto.components.sidebar.WorkRoomDirectSendToggle.confirmGroup',
                '{{room}} is a group room. Every agent of this Work will be able to post messages everyone in it sees, without your review.',
                { room: name }
              )
            : translate(
                'auto.components.sidebar.WorkRoomDirectSendToggle.confirmDirect',
                'Every agent of this Work will be able to send messages to {{room}} without your review.',
                { room: name }
              ),
        confirmLabel: translate(
          'auto.components.sidebar.WorkRoomDirectSendToggle.confirmLabel',
          'Turn on'
        )
      }))
    ) {
      return
    }
    setSaving(true)
    try {
      const result = await window.api.workRoomSends.setDirectSend({
        groupId,
        room: room.ref,
        allow
      })
      if (result?.ok) {
        setAnswered({ over: stored, value: result.allowDirectSend })
      } else {
        toast.error(toggleFailure(result))
      }
    } catch {
      toast.error(toggleFailure(null))
    } finally {
      setSaving(false)
    }
  }

  return (
    <span className="flex items-center gap-1 border-l border-border pl-1.5">
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled || saving || !saved}
        onCheckedChange={(next) => void change(next === true)}
        className="size-3.5"
        aria-label={translate(
          'auto.components.sidebar.WorkRoomDirectSendToggle.ariaLabel',
          'Every agent sends to {{room}} directly',
          { room: name }
        )}
        data-testid="work-room-direct-send"
        data-room={room.ref}
      />
      <label htmlFor={id} className="text-muted-foreground">
        {translate(
          'auto.components.sidebar.WorkRoomDirectSendToggle.label',
          'Direct send for all agents'
        )}
      </label>
    </span>
  )
}
