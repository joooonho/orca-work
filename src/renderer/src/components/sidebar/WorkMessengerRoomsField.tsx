import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Check, ChevronsUpDown, Loader2, TriangleAlert, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import {
  WORK_LINKED_SOURCES_MAX,
  type WorkLinkedSource
} from '../../../../shared/work-linked-sources'
import { describeConnectorFailure, describeIntakeError } from '../intake/intake-error-copy'
import { roomKindLabel } from '../intake/intake-judgement-copy'
import {
  findLinkedRoom,
  isLinkedSourcesFull,
  isSameRoom,
  linkRoom,
  linkableRooms,
  unlinkRoom,
  type LinkableRoom
} from '../../../../shared/work-room-links'
import { filterLinkableRooms, roomDisplayName } from './work-messenger-rooms'
import {
  WorkAllRoomsFooter,
  allRoomsFailureMessage,
  type AllRoomsListing
} from './WorkAllRoomsFooter'
import { WorkRoomDirectSendToggle } from './WorkRoomDirectSendToggle'
import { WorkRoomGrantsControl } from './WorkRoomGrantsControl'
import { WorkRoomNotifyControl } from './WorkRoomNotifyControl'

type RoomListing =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | {
      phase: 'ready'
      connectorId: string
      rooms: LinkableRoom[]
      /** 'all' after [Search all rooms]; `complete` false when the connector hit its page limit. */
      scope: 'recent' | 'all'
      complete: boolean
    }
  | { phase: 'failed'; message: string }

export type WorkMessengerRoomsFieldProps = {
  value: readonly WorkLinkedSource[]
  disabled?: boolean
  onChange: (linkedSources: WorkLinkedSource[]) => void
  /** Edit only: the stored Work, whose saved rooms each get a direct-send switch. */
  savedWork?: { id: string; linkedSources: readonly WorkLinkedSource[] }
}

/** Links messenger rooms to a Work; its agents may search and read these rooms and no others. */
export function WorkMessengerRoomsField({
  value,
  disabled,
  onChange,
  savedWork
}: WorkMessengerRoomsFieldProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [listing, setListing] = useState<RoomListing>({ phase: 'idle' })
  const [allRooms, setAllRooms] = useState<AllRoomsListing>({ phase: 'idle' })
  const requestIdRef = useRef(0)
  const scopeRef = useRef<'recent' | 'all'>('recent')
  const full = isLinkedSourcesFull(value)

  // Why: the room list asks the portal, so it is read only once the picker opens.
  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current
    scopeRef.current = 'recent'
    setListing({ phase: 'loading' })
    setAllRooms({ phase: 'idle' })
    try {
      const [settings, result] = await Promise.all([
        window.api.intake.settings(),
        window.api.intake.sources()
      ])
      if (requestId !== requestIdRef.current) {
        return
      }
      // Why: the web client's preload answers intake calls with undefined instead of rejecting.
      if (!settings || !result) {
        setListing({ phase: 'failed', message: describeIntakeError('intake_unavailable') })
        return
      }
      setListing(
        result.ok
          ? {
              phase: 'ready',
              connectorId: settings.connectorId,
              rooms: linkableRooms(result.sources),
              scope: 'recent',
              complete: true
            }
          : { phase: 'failed', message: describeConnectorFailure(result) }
      )
    } catch (error) {
      if (requestId === requestIdRef.current) {
        setListing({ phase: 'failed', message: describeIntakeError(error) })
      }
    }
  }, [])

  // Why (43): every room is a slower, paged portal read, so only an explicit click asks for it.
  const loadAll = useCallback(async () => {
    const requestId = ++requestIdRef.current
    setAllRooms({ phase: 'loading' })
    try {
      const [settings, result] = await Promise.all([
        window.api.intake.settings(),
        window.api.intake.allSources()
      ])
      if (requestId !== requestIdRef.current) {
        return
      }
      if (!settings || !result) {
        setAllRooms({ phase: 'failed', message: describeIntakeError('intake_unavailable') })
        return
      }
      if (!result.ok) {
        setAllRooms({ phase: 'failed', message: allRoomsFailureMessage(result) })
        return
      }
      scopeRef.current = 'all'
      setAllRooms({ phase: 'idle' })
      setListing({
        phase: 'ready',
        connectorId: settings.connectorId,
        rooms: linkableRooms(result.sources),
        scope: 'all',
        complete: result.complete ?? true
      })
    } catch (error) {
      if (requestId === requestIdRef.current) {
        setAllRooms({ phase: 'failed', message: describeIntakeError(error) })
      }
    }
  }, [])

  useEffect(() => {
    if (open) {
      void load()
    }
  }, [load, open])

  // Why: sources is refused while an intake round runs; the busy copy promises a refresh when it ends.
  useEffect(() => {
    if (!open) {
      return
    }
    return window.api.intake.onChanged((event) => {
      // Why: refreshing would swap every room back for the recent ones under the user's search.
      if (event.reason === 'round-finished' && scopeRef.current === 'recent') {
        void load()
      }
    })
  }, [load, open])

  const toggle = (room: LinkableRoom, connectorId: string): void => {
    const linked = findLinkedRoom(value, room, connectorId)
    onChange(linked ? unlinkRoom(value, linked) : linkRoom(value, room, connectorId, Date.now()))
  }

  const ready = listing.phase === 'ready' ? listing : null
  const rooms = ready ? filterLinkableRooms(ready.rooms, query) : []

  return (
    <div className="space-y-2">
      {value.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" data-testid="work-messenger-room-chips">
          {value.map((room) => (
            <li key={`${room.connectorId}:${room.source}:${room.ref}`} className="min-w-0">
              <Badge variant="outline" className="max-w-full gap-1 pr-0.5 font-normal">
                <span className="min-w-0 truncate">{roomDisplayName(room)}</span>
                <span className="text-muted-foreground">{roomKindLabel(room.kind)}</span>
                {savedWork ? (
                  <WorkRoomDirectSendToggle
                    groupId={savedWork.id}
                    room={room}
                    saved={savedWork.linkedSources.find((entry) => isSameRoom(entry, room))}
                    disabled={disabled}
                  />
                ) : null}
                {savedWork ? (
                  <WorkRoomGrantsControl
                    groupId={savedWork.id}
                    room={room}
                    saved={savedWork.linkedSources.find((entry) => isSameRoom(entry, room))}
                    disabled={disabled}
                  />
                ) : null}
                <WorkRoomNotifyControl
                  room={room}
                  disabled={disabled}
                  onChange={(next) =>
                    onChange(value.map((entry) => (isSameRoom(entry, room) ? next : entry)))
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="size-4 rounded-full"
                  disabled={disabled}
                  onClick={() => onChange(unlinkRoom(value, room))}
                  aria-label={translate(
                    'auto.components.sidebar.WorkMessengerRoomsField.unlink',
                    'Unlink {{room}}',
                    { room: roomDisplayName(room) }
                  )}
                >
                  <X className="size-3" />
                </Button>
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (!next) {
            setQuery('')
          }
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className="h-8 w-full justify-between text-xs font-normal"
          >
            <span className="min-w-0 truncate text-muted-foreground">
              {translate(
                'auto.components.sidebar.WorkMessengerRoomsField.placeholder',
                'Link a messenger room (optional)'
              )}
            </span>
            <ChevronsUpDown className="size-3.5 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput
              value={query}
              onValueChange={setQuery}
              placeholder={translate(
                'auto.components.sidebar.WorkMessengerRoomsField.searchPlaceholder',
                'Search rooms by name'
              )}
            />
            <CommandList>
              {!ready && listing.phase !== 'failed' ? (
                <div className="flex items-center gap-2 px-3 py-4 text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" />
                  {translate(
                    'auto.components.sidebar.WorkMessengerRoomsField.loading',
                    'Loading rooms...'
                  )}
                </div>
              ) : !ready ? (
                <p className="px-3 py-4 text-xs text-muted-foreground" role="status">
                  {listing.phase === 'failed' ? listing.message : null}
                </p>
              ) : rooms.length === 0 ? (
                <CommandEmpty>
                  {ready.rooms.length === 0
                    ? translate(
                        'auto.components.sidebar.WorkMessengerRoomsField.noRooms',
                        'The connector lists no messenger rooms to link.'
                      )
                    : translate(
                        'auto.components.sidebar.WorkMessengerRoomsField.noMatch',
                        'No rooms match.'
                      )}
                </CommandEmpty>
              ) : (
                rooms.map((room) => {
                  const linked = findLinkedRoom(value, room, ready.connectorId) !== undefined
                  return (
                    <CommandItem
                      key={`${room.source}:${room.ref}`}
                      value={`${room.source}:${room.ref}`}
                      disabled={!linked && full}
                      onSelect={() => toggle(room, ready.connectorId)}
                      className="text-xs"
                    >
                      <Check className={cn('size-3.5', linked ? 'opacity-100' : 'opacity-0')} />
                      <span className="min-w-0 truncate">{roomDisplayName(room)}</span>
                      <span className="ml-auto shrink-0 text-muted-foreground">
                        {roomKindLabel(room.kind)}
                      </span>
                    </CommandItem>
                  )
                })
              )}
            </CommandList>
            {ready ? (
              <WorkAllRoomsFooter
                scope={ready.scope}
                complete={ready.complete}
                count={ready.rooms.length}
                allRooms={allRooms}
                onSearch={loadAll}
              />
            ) : null}
          </Command>
        </PopoverContent>
      </Popover>
      {savedWork &&
      value.some((room) => !savedWork.linkedSources.some((entry) => isSameRoom(entry, room))) ? (
        <p className="text-xs text-muted-foreground" data-testid="work-messenger-unsaved-note">
          {translate(
            'auto.components.sidebar.WorkMessengerRoomsField.unsavedDirectSend',
            'Save the Work first to turn on direct send for all agents or pick who is notified for a newly linked room.'
          )}
        </p>
      ) : null}
      {full ? (
        <p className="text-xs text-muted-foreground">
          {translate(
            'auto.components.sidebar.WorkMessengerRoomsField.full',
            'A Work links up to {{max}} rooms. Unlink one to add another.',
            { max: WORK_LINKED_SOURCES_MAX }
          )}
        </p>
      ) : null}
      {value.some((room) => room.kind === 'group') ? (
        <p
          className="flex items-center gap-1.5 text-xs text-muted-foreground"
          data-testid="work-messenger-group-warning"
        >
          <TriangleAlert className="size-3.5 shrink-0" />
          {translate(
            'auto.components.sidebar.WorkMessengerRoomsField.groupWarning',
            "Everything said in a linked group room, colleagues' messages included, becomes readable by this Work's agents."
          )}
        </p>
      ) : null}
    </div>
  )
}
