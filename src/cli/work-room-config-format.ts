import type { WorkRoomNotifyMode } from '../shared/work-linked-sources'
import {
  changedWorkRoomSettings,
  type WorkRoomConfigView,
  type WorkRoomSettingName,
  type WorkRoomSettings
} from '../shared/work-room-config'
import type { WorkRoomGroupSummary, WorkRoomIdentity } from '../shared/work-room-types'
import { workRoomCommand, type WorkRoomCommandContext } from './work-room-format'

/** What `room-config` without options prints: the room's settings as they act now. */
export type WorkRoomSettingsView = {
  group: WorkRoomGroupSummary
  room: WorkRoomIdentity & WorkRoomSettings
}

// Why Korean: the PM relays these lines to the user as is, in the screen's own words.
const LABELS: Record<WorkRoomSettingName, string> = {
  allowDirectSend: '모든 에이전트 바로 보내기',
  notify: '연결한 에이전트 알림',
  notifyKeywords: '알림 키워드'
}

const NOTIFY_WORDS: Record<WorkRoomNotifyMode, string> = {
  off: '끔',
  mentions: '멘션만',
  all: '전체'
}

function settingText(settings: WorkRoomSettings, name: WorkRoomSettingName): string {
  if (name === 'allowDirectSend') {
    return settings.allowDirectSend ? '켬' : '끔'
  }
  if (name === 'notify') {
    return NOTIFY_WORDS[settings.notify]
  }
  return settings.notifyKeywords.length > 0 ? settings.notifyKeywords.join(', ') : '없음'
}

function describeRoom(view: WorkRoomSettingsView): string {
  const { room, group } = view
  return `Room ${room.label || room.ref} (${room.kind}, room=${room.ref}) in Work "${group.name}" (${group.id})`
}

function settingLines(settings: WorkRoomSettings): string[] {
  return (Object.keys(LABELS) as WorkRoomSettingName[]).map(
    (name) => `  ${LABELS[name]}: ${settingText(settings, name)}`
  )
}

export function formatWorkRoomSettings(
  view: WorkRoomSettingsView,
  context: WorkRoomCommandContext = {}
): string {
  return [
    `${describeRoom(view)}:`,
    ...settingLines(view.room),
    `Change only as the user tells you: ${workRoomCommand(context, `room-config --room ${view.room.ref} [--direct-send on|off] [--notify off|mentions|all] [--keywords "<a,b>" | --clear-keywords]`)}`
  ].join('\n')
}

/** Each changed setting as `이전 → 이후`, the rest marked unchanged, for the PM to tell the user as is. */
export function formatWorkRoomConfig(view: WorkRoomConfigView): string {
  if (!view.changed) {
    return [
      `${describeRoom(view)}: nothing changed; the room already has these settings.`,
      ...settingLines(view.room)
    ].join('\n')
  }
  const changed = new Set(changedWorkRoomSettings(view.previous, view.room))
  const lines = [`${describeRoom(view)}: settings changed. Tell the user as is:`]
  for (const name of Object.keys(LABELS) as WorkRoomSettingName[]) {
    const now = settingText(view.room, name)
    lines.push(
      changed.has(name)
        ? `  ${LABELS[name]}: ${settingText(view.previous, name)} → ${now}`
        : `  ${LABELS[name]}: ${now} (그대로)`
    )
  }
  if (changed.has('allowDirectSend') && view.room.allowDirectSend) {
    lines.push(
      '  이제 이 일의 모든 에이전트가 이 방에 보내는 메시지는 사용자의 검토 없이 바로 나갑니다.'
    )
  }
  return lines.join('\n')
}
