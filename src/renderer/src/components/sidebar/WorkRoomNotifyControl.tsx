import React, { useEffect, useState } from 'react'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { translate } from '@/i18n/i18n'
import {
  normalizeNotifyKeywords,
  workRoomNotifyMode,
  WORK_ROOM_NOTIFY_MODES,
  type WorkLinkedSource,
  type WorkRoomNotifyMode
} from '../../../../shared/work-linked-sources'
import { roomDisplayName } from './work-messenger-rooms'

function modeLabel(mode: WorkRoomNotifyMode): string {
  switch (mode) {
    case 'off':
      return translate(
        'auto.components.sidebar.WorkRoomNotifyControl.off',
        'Linking agent notices: off'
      )
    case 'mentions':
      return translate(
        'auto.components.sidebar.WorkRoomNotifyControl.mentions',
        'Linking agent notices: mentions'
      )
    case 'all':
      return translate(
        'auto.components.sidebar.WorkRoomNotifyControl.all',
        'Linking agent notices: all'
      )
  }
}

/**
 * Whether the PM hears about new messages in this room right away (room
 * watcher). Part of the edit form: it changes the draft and saves with it.
 */
export function WorkRoomNotifyControl({
  room,
  disabled,
  onChange
}: {
  room: WorkLinkedSource
  disabled?: boolean
  onChange: (room: WorkLinkedSource) => void
}): React.JSX.Element {
  const mode = workRoomNotifyMode(room)
  const storedKeywords = (room.notifyKeywords ?? []).join(', ')
  const [keywords, setKeywords] = useState(storedKeywords)
  // Why: the room may change under the input (room-config while the pane is open); show what will be saved.
  useEffect(() => setKeywords(storedKeywords), [storedKeywords])
  const name = roomDisplayName(room)
  const commitKeywords = (): void => {
    const words = normalizeNotifyKeywords(keywords)
    setKeywords(words.join(', '))
    const { notifyKeywords: _old, ...rest } = room
    onChange(words.length > 0 ? { ...rest, notifyKeywords: words } : rest)
  }
  return (
    <span className="flex items-center gap-1 border-l border-border pl-1.5">
      <Select
        value={mode}
        disabled={disabled}
        onValueChange={(next) => onChange({ ...room, notify: next as WorkRoomNotifyMode })}
      >
        <SelectTrigger
          size="sm"
          className="h-5 gap-1 border-none px-1 text-xs text-muted-foreground shadow-none"
          aria-label={translate(
            'auto.components.sidebar.WorkRoomNotifyControl.ariaLabel',
            'Tell the agents that linked {{room}} about its new messages',
            { room: name }
          )}
          data-testid="work-room-notify"
          data-room={room.ref}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {WORK_ROOM_NOTIFY_MODES.map((entry) => (
            <SelectItem key={entry} value={entry} className="text-xs">
              {modeLabel(entry)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {mode === 'mentions' ? (
        <Input
          value={keywords}
          disabled={disabled}
          onChange={(event) => setKeywords(event.target.value)}
          onBlur={commitKeywords}
          placeholder={translate(
            'auto.components.sidebar.WorkRoomNotifyControl.keywords',
            'Keywords, comma-separated'
          )}
          aria-label={translate(
            'auto.components.sidebar.WorkRoomNotifyControl.keywordsAria',
            'Extra keywords that count as a mention in {{room}}',
            { room: name }
          )}
          className="h-5 w-32 px-1 text-xs"
          data-testid="work-room-notify-keywords"
        />
      ) : null}
    </span>
  )
}
