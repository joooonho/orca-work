// Why: a turn woken by orchestration mail carries the whole message banner as its prompt (PTY
// injection, the waiter hook's "Stop hook feedback" wake, or a hibernated pane's resume prompt).
// The 200-char status field would keep only the banner wrapper, so compact it to the parts a
// row title needs — count, type, sender handle, subject — in a form that re-parses idempotently.

import { findOrcaDispatchTaskMarkerIndex } from './orca-dispatch-status-prompt'

export const ORCHESTRATION_MESSAGES_MARKER = '--- Orchestration Messages ('

// Why: the waiter hook's wake wraps the banner in Claude's task-notification/system-reminder text.
const BANNER_WRAPPER_SCAN_LIMIT = 1024
// Why: real banners fit the wake cap (multi-KB dispatch preambles); bound regex work on pastes.
const BANNER_SOURCE_SCAN_LIMIT = 32_768
const COMPACT_SUBJECT_MAX_CHARS = 60
// Why: the subject stops at the next header too, since the status form folds every banner onto one line.
const HEADER_PATTERN =
  /──── From: [^\n(]*\(([^)\s]+)\)(?: \[[A-Z]+\])? \(([^)\s]+)\) ────\s*(?:Subject: ([^\n]*?)(?= ──── From: |\r?\n|$))?/g
// Why: a resent hand-off names its ids between the count and the dashes (59 §3.1).
const COUNT_PATTERN = /^--- Orchestration Messages \((\d+)\)(?: \[resent: [^\]\n]*\])? ---/

export type OrchestrationBannerMessage = {
  type: string
  fromHandle: string
  subject: string
}

export type OrchestrationBannerSummary = {
  count: number
  messages: OrchestrationBannerMessage[]
}

function findBannerStart(value: string): number {
  const scan = value.slice(0, BANNER_WRAPPER_SCAN_LIMIT)
  let index = scan.indexOf(ORCHESTRATION_MESSAGES_MARKER)
  while (index !== -1) {
    const before = scan.slice(0, index).trim()
    // Why: only a prompt that IS the delivery (bare, or inside a hook-feedback wrapper) is a message turn;
    // a human prompt quoting a banner mid-text keeps its own title.
    if (before === '' || before.startsWith('<task-notification>') || /\bhook\b/i.test(before)) {
      return index
    }
    index = scan.indexOf(ORCHESTRATION_MESSAGES_MARKER, index + 1)
  }
  return -1
}

export function isOrchestrationMessagesPrompt(value: string): boolean {
  return findBannerStart(value) !== -1
}

function readDispatchTaskPreview(body: string): string {
  const markerIndex = findOrcaDispatchTaskMarkerIndex(body)
  if (markerIndex === -1) {
    return ''
  }
  for (const line of body.slice(markerIndex).split(/\r?\n/).slice(1)) {
    const preview = line.trim()
    if (preview) {
      return preview
    }
  }
  return ''
}

/** Parse a raw or compacted banner prompt; null when the prompt is not a message delivery. */
export function parseOrchestrationMessagesPrompt(value: string): OrchestrationBannerSummary | null {
  const start = findBannerStart(value)
  if (start === -1) {
    return null
  }
  const banner = value.slice(start, start + BANNER_SOURCE_SCAN_LIMIT)
  const countMatch = COUNT_PATTERN.exec(banner)
  if (!countMatch) {
    return null
  }
  const messages: OrchestrationBannerMessage[] = []
  const headers = [...banner.matchAll(HEADER_PATTERN)]
  headers.forEach((header, index) => {
    let subject = (header[3] ?? '').trim()
    if (header[2] === 'dispatch') {
      const bodyEnd = headers[index + 1]?.index ?? banner.length
      const taskPreview = readDispatchTaskPreview(banner.slice(header.index, bodyEnd))
      if (taskPreview) {
        subject = taskPreview
      }
    }
    messages.push({ fromHandle: header[1], type: header[2], subject })
  })
  return { count: Number(countMatch[1]), messages }
}

/** Single-line status form: `--- Orchestration Messages (N) --- ──── From: (h) (type) ──── Subject: s …`. */
export function compactOrchestrationMessagesPromptForStatus(
  value: string,
  maxLength: number,
  normalizeSingleLine: (value: string, maxLength: number) => string
): string | null {
  const summary = parseOrchestrationMessagesPrompt(value)
  if (!summary) {
    return null
  }
  let compact = `--- Orchestration Messages (${summary.count}) ---`
  for (const message of summary.messages) {
    const subject = normalizeSingleLine(message.subject, COMPACT_SUBJECT_MAX_CHARS)
    const subjectPart = subject ? ` Subject: ${subject}` : ''
    const segment = ` ──── From: (${message.fromHandle}) (${message.type}) ────${subjectPart}`
    // Why: drop whole segments rather than truncating one, so re-normalizing the status form is a no-op.
    if (compact.length + segment.length > maxLength) {
      break
    }
    compact += segment
  }
  return normalizeSingleLine(compact, maxLength)
}
