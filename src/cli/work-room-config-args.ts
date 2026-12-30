import {
  WORK_ROOM_NOTIFY_KEYWORDS_MAX,
  WORK_ROOM_NOTIFY_MODES,
  normalizeNotifyKeywords
} from '../shared/work-linked-sources'
import type { WorkRoomConfigChange } from '../shared/work-room-config'
import { RuntimeClientError } from './runtime-client'

/** The `room-config` options that change a setting; none of them means "show the settings". */
export const WORK_ROOM_CONFIG_SETTING_FLAGS = [
  'direct-send',
  'notify',
  'keywords',
  'clear-keywords'
] as const

function invalid(message: string): RuntimeClientError {
  return new RuntimeClientError('invalid_argument', message)
}

function directSend(value: string | boolean): boolean {
  if (value === 'on' || value === 'off') {
    return value === 'on'
  }
  throw invalid('--direct-send takes on or off')
}

function notifyMode(value: string | boolean): NonNullable<WorkRoomConfigChange['notify']> {
  const mode = WORK_ROOM_NOTIFY_MODES.find((entry) => entry === value)
  if (!mode) {
    throw invalid(`--notify takes ${WORK_ROOM_NOTIFY_MODES.join(', ')}`)
  }
  return mode
}

function keywords(value: string | boolean): string[] {
  const words =
    typeof value === 'string'
      ? [...new Set(value.split(',').map((word) => word.trim()))].filter(Boolean)
      : []
  if (words.length === 0) {
    throw invalid(
      '--keywords takes comma-separated words, e.g. "배포,장애"; use --clear-keywords to remove them all'
    )
  }
  // Why: the store keeps the first 10 silently; refusing here keeps the user's list from being cut unseen.
  if (words.length > WORK_ROOM_NOTIFY_KEYWORDS_MAX) {
    throw invalid(`--keywords takes at most ${WORK_ROOM_NOTIFY_KEYWORDS_MAX} words`)
  }
  return normalizeNotifyKeywords(words)
}

/** The settings `room-config` was told to change; empty when it only shows them. */
export function parseWorkRoomConfigFlags(
  flags: Map<string, string | boolean>
): WorkRoomConfigChange {
  if (flags.has('keywords') && flags.has('clear-keywords')) {
    throw invalid('Pass --keywords or --clear-keywords, not both')
  }
  const change: WorkRoomConfigChange = {}
  const direct = flags.get('direct-send')
  if (direct !== undefined) {
    change.allowDirectSend = directSend(direct)
  }
  const notify = flags.get('notify')
  if (notify !== undefined) {
    change.notify = notifyMode(notify)
  }
  const words = flags.get('keywords')
  if (words !== undefined) {
    change.notifyKeywords = keywords(words)
  }
  if (flags.has('clear-keywords')) {
    change.notifyKeywords = []
  }
  return change
}
