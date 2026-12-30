import type { WorkRoomEvent, WorkRoomMessage } from './work-room-types'

const EVENT_LABELS: Record<WorkRoomEvent, string> = {
  ROOMJOIN: '(입장)',
  ROOMLEAVE: '(퇴장)',
  ROOMKICKOUT: '(강제 퇴장)'
}
const KB = 1024
const MB = 1024 * 1024

/** `812B`, `13KB`, `1.2MB`: short enough for one message line. */
export function formatAttachmentSize(bytes: number): string {
  if (bytes < KB) {
    return `${bytes}B`
  }
  if (bytes < MB) {
    return `${Math.round(bytes / KB)}KB`
  }
  return `${(bytes / MB).toFixed(1)}MB`
}

/**
 * What stands in for a message whose text says little by itself: an attachment
 * (whose text is just its file name), a join or leave notice, or an empty body.
 * Null for an ordinary message.
 */
export function workRoomMessageMarker(message: WorkRoomMessage): string | null {
  if (message.attachment) {
    const { attachment } = message
    const kind = attachment.image ? '이미지' : '파일'
    return `[${kind} ${formatAttachmentSize(attachment.size)}] ${attachment.name}`
  }
  if (message.event) {
    return EVENT_LABELS[message.event]
  }
  // Why neutral: the empty bodies measured were leave notices, not attachments (30 §2).
  if (message.empty || message.text.length === 0) {
    return '(본문 없음)'
  }
  return null
}
