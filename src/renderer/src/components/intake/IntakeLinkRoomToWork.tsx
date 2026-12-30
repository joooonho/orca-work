import React, { useEffect, useMemo, useState } from 'react'
import { Check, Link2, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useAppStore } from '@/store'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import type { IntakeSourceView } from '../../../../shared/intake-hub-types'
import { isWorkGroup } from '../../../../shared/project-groups'
import { WORK_LINKED_SOURCES_MAX } from '../../../../shared/work-linked-sources'
import {
  findLinkedRoom,
  isLinkedSourcesFull,
  linkRoom,
  linkableRoomOf
} from '../../../../shared/work-room-links'
import { prefetchLinkedRooms } from '../sidebar/work-messenger-rooms'

/** [Link this room to a Work] in the conversation sheet; names the Works that already link the room. */
export function IntakeLinkRoomToWork({
  source
}: {
  source: IntakeSourceView
}): React.JSX.Element | null {
  const room = useMemo(() => linkableRoomOf(source), [source])
  const projectGroups = useAppStore((s) => s.projectGroups)
  const updateProjectGroup = useAppStore((s) => s.updateProjectGroup)
  const [connectorId, setConnectorId] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [savingId, setSavingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!room) {
      return
    }
    let cancelled = false
    void window.api.intake
      .settings()
      .then((settings) => {
        if (!cancelled) {
          setConnectorId(settings.connectorId)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [room])

  const works = useMemo(() => projectGroups.filter(isWorkGroup), [projectGroups])
  if (!room) {
    return null
  }
  const linksRoom = (group: (typeof works)[number]): boolean =>
    connectorId !== null &&
    findLinkedRoom(group.linkedSources ?? [], room, connectorId) !== undefined
  const linkedWorks = works.filter(linksRoom)
  const needle = query.trim().toLocaleLowerCase()
  const listed = needle
    ? works.filter((group) => group.name.toLocaleLowerCase().includes(needle))
    : works

  const link = async (groupId: string): Promise<void> => {
    // Why: read the Work at click time so a link saved elsewhere since render is not dropped.
    const group = useAppStore.getState().projectGroups.find((entry) => entry.id === groupId)
    if (!group || connectorId === null) {
      return
    }
    const current = group.linkedSources ?? []
    const next = linkRoom(current, room, connectorId, Date.now())
    if (next.length === current.length) {
      return
    }
    setSavingId(groupId)
    setError(null)
    const saved = await updateProjectGroup(groupId, { linkedSources: next })
    setSavingId(null)
    if (!saved) {
      setError(
        translate(
          'auto.components.intake.IntakeLinkRoomToWork.failed',
          'The room could not be linked. Try again.'
        )
      )
      return
    }
    prefetchLinkedRooms(groupId, [room])
    setOpen(false)
    setQuery('')
    toast.success(
      translate('auto.components.intake.IntakeLinkRoomToWork.linked', 'Room linked to {{work}}', {
        work: group.name
      }),
      {
        description: translate(
          'auto.components.intake.IntakeLinkRoomToWork.linkedDesc',
          "Fetching its last 14 days for the Work's agents."
        )
      }
    )
  }

  return (
    <div className="space-y-2">
      {linkedWorks.length > 0 ? (
        <p
          className="flex items-center gap-1.5 text-xs text-muted-foreground"
          data-testid="intake-room-linked-works"
        >
          <Link2 className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">
            {translate(
              'auto.components.intake.IntakeLinkRoomToWork.linkedTo',
              'Linked to {{works}}',
              { works: linkedWorks.map((group) => group.name).join(', ') }
            )}
          </span>
        </p>
      ) : null}
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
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
            className="w-full"
            disabled={connectorId === null || savingId !== null}
            data-testid="intake-link-room"
          >
            {savingId !== null ? <Loader2 className="animate-spin" /> : <Link2 />}
            {translate(
              'auto.components.intake.IntakeLinkRoomToWork.button',
              'Link this room to a Work'
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput
              value={query}
              onValueChange={setQuery}
              placeholder={translate(
                'auto.components.intake.IntakeLinkRoomToWork.searchPlaceholder',
                'Search Works by name'
              )}
            />
            <CommandList>
              {listed.length === 0 ? (
                <CommandEmpty>
                  {translate('auto.components.intake.IntakeLinkRoomToWork.noWorks', 'No Works.')}
                </CommandEmpty>
              ) : (
                listed.map((group) => {
                  const linked = linksRoom(group)
                  const full = !linked && isLinkedSourcesFull(group.linkedSources ?? [])
                  return (
                    <CommandItem
                      key={group.id}
                      value={group.id}
                      disabled={linked || full}
                      onSelect={() => void link(group.id)}
                      className="text-xs"
                    >
                      <Check className={cn('size-3.5', linked ? 'opacity-100' : 'opacity-0')} />
                      <span className="min-w-0 truncate">{group.name}</span>
                      {linked || full ? (
                        <span className="ml-auto shrink-0 text-muted-foreground">
                          {linked
                            ? translate(
                                'auto.components.intake.IntakeLinkRoomToWork.alreadyLinked',
                                'Linked'
                              )
                            : translate(
                                'auto.components.intake.IntakeLinkRoomToWork.full',
                                '{{max}} rooms linked',
                                { max: WORK_LINKED_SOURCES_MAX }
                              )}
                        </span>
                      ) : null}
                    </CommandItem>
                  )
                })
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  )
}
