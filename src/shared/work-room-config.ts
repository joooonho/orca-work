import {
  normalizeNotifyKeywords,
  workRoomNotifyMode,
  type WorkLinkedSource,
  type WorkRoomNotifyMode
} from './work-linked-sources'
import type { WorkRoomGroupSummary, WorkRoomIdentity } from './work-room-types'

/** A linked room's settings as they act: `notify` resolved to its default, keywords always a list. */
export type WorkRoomSettings = {
  allowDirectSend: boolean
  notify: WorkRoomNotifyMode
  notifyKeywords: string[]
}

/** What `work.roomConfig` may change; an absent field stays as stored, `[]` clears the keywords. */
export type WorkRoomConfigChange = Partial<WorkRoomSettings>

export const WORK_ROOM_SETTING_NAMES = ['allowDirectSend', 'notify', 'notifyKeywords'] as const
export type WorkRoomSettingName = (typeof WORK_ROOM_SETTING_NAMES)[number]

export type WorkRoomConfigView = {
  group: WorkRoomGroupSummary
  room: WorkRoomIdentity & WorkRoomSettings
  /** The settings before this call; equal to `room`'s when `changed` is false. */
  previous: WorkRoomSettings
  /** False when every given value was already stored: nothing was written. */
  changed: boolean
}

export function workRoomSettings(
  source: Pick<WorkLinkedSource, 'allowDirectSend' | 'notify' | 'notifyKeywords'>
): WorkRoomSettings {
  return {
    allowDirectSend: source.allowDirectSend,
    notify: workRoomNotifyMode(source),
    notifyKeywords: normalizeNotifyKeywords(source.notifyKeywords)
  }
}

function sameSetting(a: WorkRoomSettings, b: WorkRoomSettings, name: WorkRoomSettingName) {
  return name === 'notifyKeywords'
    ? a.notifyKeywords.length === b.notifyKeywords.length &&
        a.notifyKeywords.every((word, index) => word === b.notifyKeywords[index])
    : a[name] === b[name]
}

export function changedWorkRoomSettings(
  before: WorkRoomSettings,
  after: WorkRoomSettings
): WorkRoomSettingName[] {
  return WORK_ROOM_SETTING_NAMES.filter((name) => !sameSetting(before, after, name))
}

/**
 * The room with only the given settings replaced. A stored room without `notify`
 * keeps it absent unless a mode is given, so an untouched default stays a default.
 */
export function applyWorkRoomConfig<T extends WorkLinkedSource>(
  source: T,
  change: WorkRoomConfigChange
): T {
  const { notifyKeywords: storedKeywords, ...rest } = source
  const keywords =
    change.notifyKeywords !== undefined
      ? normalizeNotifyKeywords(change.notifyKeywords)
      : normalizeNotifyKeywords(storedKeywords)
  return {
    ...rest,
    ...(change.allowDirectSend !== undefined ? { allowDirectSend: change.allowDirectSend } : {}),
    ...(change.notify !== undefined ? { notify: change.notify } : {}),
    ...(keywords.length > 0 ? { notifyKeywords: keywords } : {})
  } as T
}
