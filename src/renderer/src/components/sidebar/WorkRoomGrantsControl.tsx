import React, { useCallback, useEffect, useState } from 'react'
import { BellRing, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useConfirmationDialog } from '@/components/confirmation-dialog'
import { translate } from '@/i18n/i18n'
import type { WorkLinkedSource } from '../../../../shared/work-linked-sources'
import type { WorkRoomGrantTerminal } from '../../../../shared/work-room-grant-preload-api'
import type { WorkRoomGrantView } from '../../../../shared/work-room-grant-views'
import type { WorkRoomGrantLevel } from '../../../../shared/work-room-grants'
import type { WorkRoomFailure } from '../../../../shared/work-room-types'
import { describeSendRefusal } from '../intake/work-room-send-copy'
import { roomDisplayName } from './work-messenger-rooms'
import { grantRows, grantableTerminals, type WorkRoomGrantRow } from './work-room-grant-rows'

type Loaded = { grants: WorkRoomGrantView[]; terminals: WorkRoomGrantTerminal[] }

function failureText(failure: Partial<WorkRoomFailure> | null | undefined): string {
  if (failure?.reason === 'not-available') {
    return describeSendRefusal({ reason: 'not-available', errorKind: '', message: '' })
  }
  return translate(
    'auto.components.sidebar.WorkRoomGrantsControl.failed',
    'Could not change who is notified ({{kind}}).',
    { kind: failure?.errorKind || 'unavailable' }
  )
}

function levelLabel(level: WorkRoomGrantLevel): string {
  return level === 'send'
    ? translate('auto.components.sidebar.WorkRoomGrantsControl.levelSend', 'Notice + direct send')
    : translate('auto.components.sidebar.WorkRoomGrantsControl.levelRead', 'Notice only')
}

function stateNote(row: WorkRoomGrantRow): string | null {
  if (row.grant.state === 'sleeping') {
    return translate('auto.components.sidebar.WorkRoomGrantsControl.asleep', 'asleep')
  }
  if (row.grant.state === 'absent') {
    return translate('auto.components.sidebar.WorkRoomGrantsControl.absent', 'not running')
  }
  return row.workspaceLabel
}

/**
 * Which agents hear about a saved room, and which may send to it directly (36).
 * Saves at once through its own IPC, apart from the edit form.
 */
export function WorkRoomGrantsControl({
  groupId,
  room,
  saved,
  disabled
}: {
  groupId: string
  room: WorkLinkedSource
  saved: WorkLinkedSource | undefined
  disabled?: boolean
}): React.JSX.Element {
  const confirm = useConfirmationDialog()
  const [open, setOpen] = useState(false)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [busy, setBusy] = useState(false)
  const [terminal, setTerminal] = useState('')
  const [level, setLevel] = useState<WorkRoomGrantLevel>('read')
  const name = roomDisplayName(room)

  const load = useCallback(async (): Promise<void> => {
    try {
      const [grants, terminals] = await Promise.all([
        window.api.workRoomGrants.list({ groupId }),
        window.api.workRoomGrants.terminals({ groupId })
      ])
      setLoaded({
        grants: grants.ok ? grants.grants : [],
        terminals: terminals.ok ? terminals.terminals : []
      })
    } catch {
      setLoaded({ grants: [], terminals: [] })
    }
  }, [groupId])

  useEffect(() => {
    if (saved) {
      void load()
    }
  }, [saved, load, open])

  const rows = loaded ? grantRows(loaded.grants, loaded.terminals, room.ref) : []
  const pickable = loaded ? grantableTerminals(loaded.terminals, rows) : []

  const grant = async (): Promise<void> => {
    if (
      level === 'send' &&
      !(await confirm({
        title: translate(
          'auto.components.sidebar.WorkRoomGrantsControl.confirmTitle',
          'Let this agent talk in {{room}} without your review?',
          { room: name }
        ),
        description: translate(
          'auto.components.sidebar.WorkRoomGrantsControl.confirmBody',
          'It gets every new message and its replies go out directly, until its task ends, its terminal closes, or you revoke it.'
        ),
        confirmLabel: translate('auto.components.sidebar.WorkRoomGrantsControl.confirm', 'Allow')
      }))
    ) {
      return
    }
    setBusy(true)
    try {
      const result = await window.api.workRoomGrants.grant({
        groupId,
        room: room.ref,
        level,
        terminal
      })
      if (!result.ok) {
        toast.error(failureText(result))
      }
      setTerminal('')
      await load()
    } catch {
      toast.error(failureText(null))
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (row: WorkRoomGrantRow): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.api.workRoomGrants.revoke({
        groupId,
        room: room.ref,
        grantId: row.grant.id
      })
      if (!result.ok) {
        toast.error(failureText(result))
      }
      await load()
    } catch {
      toast.error(failureText(null))
    } finally {
      setBusy(false)
    }
  }

  return (
    <span className="flex items-center border-l border-border pl-1">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-5 px-1 font-normal text-muted-foreground"
            disabled={disabled || !saved}
            aria-label={translate(
              'auto.components.sidebar.WorkRoomGrantsControl.ariaLabel',
              'Agents notified about {{room}}',
              { room: name }
            )}
            data-testid="work-room-grants"
            data-room={room.ref}
          >
            <BellRing />
            {rows.length > 0
              ? translate(
                  'auto.components.sidebar.WorkRoomGrantsControl.count',
                  '{{count}} notified',
                  { count: rows.length }
                )
              : translate('auto.components.sidebar.WorkRoomGrantsControl.none', 'Nobody notified')}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 space-y-2 p-3 text-xs">
          <p className="font-medium">
            {translate(
              'auto.components.sidebar.WorkRoomGrantsControl.title',
              'Agents notified about {{room}}',
              { room: name }
            )}
          </p>
          {!loaded ? (
            <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
          ) : rows.length === 0 ? (
            <p className="text-muted-foreground">
              {translate(
                'auto.components.sidebar.WorkRoomGrantsControl.empty',
                'No agent hears about this room. Pick a terminal below.'
              )}
            </p>
          ) : (
            <ul className="space-y-1" data-testid="work-room-grant-rows">
              {rows.map((row) => (
                <li key={row.grant.id} className="flex items-center gap-1.5">
                  <span className="min-w-0 truncate">{row.name}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {levelLabel(row.grant.level)}
                    {stateNote(row) ? ` · ${stateNote(row)}` : ''}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="ml-auto size-4 shrink-0 rounded-full"
                    disabled={busy}
                    onClick={() => void revoke(row)}
                    aria-label={translate(
                      'auto.components.sidebar.WorkRoomGrantsControl.revoke',
                      'Stop notifying {{name}}',
                      { name: row.name }
                    )}
                  >
                    <X className="size-3" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-center gap-1 border-t border-border pt-2">
            <Select value={terminal} onValueChange={setTerminal} disabled={busy}>
              <SelectTrigger size="sm" className="h-6 min-w-0 flex-1 text-xs">
                <SelectValue
                  placeholder={translate(
                    'auto.components.sidebar.WorkRoomGrantsControl.pick',
                    'Terminal'
                  )}
                />
              </SelectTrigger>
              <SelectContent>
                {pickable.map((entry) => (
                  <SelectItem key={entry.handle} value={entry.handle} className="text-xs">
                    {`${entry.title || entry.handle} · ${entry.workspaceLabel}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={level}
              onValueChange={(next) => setLevel(next as WorkRoomGrantLevel)}
              disabled={busy}
            >
              <SelectTrigger size="sm" className="h-6 w-auto text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(['read', 'send'] as const).map((entry) => (
                  <SelectItem key={entry} value={entry} className="text-xs">
                    {levelLabel(entry)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              size="xs"
              disabled={busy || !terminal}
              onClick={() => void grant()}
            >
              {translate('auto.components.sidebar.WorkRoomGrantsControl.add', 'Add')}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </span>
  )
}
