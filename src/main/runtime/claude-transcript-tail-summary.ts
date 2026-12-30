import { readTranscriptTail } from './claude-transcript-tail'

const SUMMARY_TAIL_BYTES = 2 * 1024 * 1024
const PROMPT_MAX_CHARS = 200
const TOOL_INPUT_MAX_CHARS = 80
const ERROR_MAX_CHARS = 300

export type TranscriptTurn = {
  startedAt: string | null
  /** Start of the prompt that opened the turn; null when it lies before the part that was read. */
  prompt: string | null
  /** What Claude said and the tools it called, in order. */
  entries: ({ kind: 'text'; text: string } | { kind: 'tool'; name: string; input: string })[]
}

export type TranscriptTailSummary = {
  turns: TranscriptTurn[]
  /** The latest failed tool call or API error, unless a later turn moved past it. */
  lastError: { at: string | null; text: string } | null
  /** Older turns or text were left out. */
  truncated: boolean
}

type Part = Record<string, unknown>
type TranscriptLine = {
  type?: unknown
  isMeta?: unknown
  isSidechain?: unknown
  isApiErrorMessage?: unknown
  timestamp?: unknown
  message?: { content?: unknown }
}

function oneLine(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max)}…` : flat
}

function readParts(content: unknown): Part[] {
  if (typeof content === 'string') {
    return [{ type: 'text', text: content }]
  }
  return Array.isArray(content)
    ? content.filter((part): part is Part => typeof part === 'object' && part !== null)
    : []
}

function readText(parts: readonly Part[]): string {
  return parts
    .flatMap((part) => (part.type === 'text' && typeof part.text === 'string' ? [part.text] : []))
    .join('\n')
    .trim()
}

function describeToolInput(input: unknown): string {
  if (typeof input !== 'object' || input === null) {
    return ''
  }
  // Why: the command or path says more in 80 characters than the start of the JSON.
  const fields = input as Record<string, unknown>
  const main = [fields.command, fields.file_path, fields.pattern, fields.url].find(
    (value): value is string => typeof value === 'string'
  )
  return oneLine(main ?? JSON.stringify(input), TOOL_INPUT_MAX_CHARS)
}

/** Keeps the newest text within `maxChars`; older entries go first. */
function fitTurns(
  turns: readonly TranscriptTurn[],
  maxChars: number
): { turns: TranscriptTurn[]; truncated: boolean } {
  let left = maxChars
  let truncated = false
  const kept: TranscriptTurn[] = []
  for (const turn of turns.toReversed()) {
    if (left <= 0) {
      truncated = true
      break
    }
    left -= turn.prompt?.length ?? 0
    const entries: TranscriptTurn['entries'] = []
    for (const entry of turn.entries.toReversed()) {
      if (left <= 0) {
        truncated = true
        break
      }
      if (entry.kind === 'text' && entry.text.length > left) {
        entries.unshift({ kind: 'text', text: `…${entry.text.slice(-left)}` })
        truncated = true
        left = 0
        continue
      }
      left -= entry.kind === 'text' ? entry.text.length : entry.name.length + entry.input.length
      entries.unshift(entry)
    }
    kept.unshift({ ...turn, entries })
  }
  return { turns: kept, truncated }
}

/** The last turns of the main conversation; subagent and meta lines are skipped. */
export function summarizeTranscriptChunk(
  chunk: string,
  options: { turns: number; maxChars: number }
): TranscriptTailSummary {
  const turns: TranscriptTurn[] = []
  let lastError: TranscriptTailSummary['lastError'] = null
  for (const raw of chunk.split('\n')) {
    if (!raw.includes('"user"') && !raw.includes('"assistant"')) {
      continue
    }
    let line: TranscriptLine
    try {
      line = JSON.parse(raw) as TranscriptLine
    } catch {
      // The first line is usually cut by the read window.
      continue
    }
    if (line.isSidechain === true || line.isMeta === true) {
      continue
    }
    const at = typeof line.timestamp === 'string' ? line.timestamp : null
    const parts = readParts(line.message?.content)
    if (line.type === 'user') {
      const failed = parts.find((part) => part.type === 'tool_result' && part.is_error === true)
      if (failed) {
        lastError = { at, text: oneLine(readText(readParts(failed.content)), ERROR_MAX_CHARS) }
      }
      if (!parts.some((part) => part.type === 'tool_result')) {
        turns.push({
          startedAt: at,
          prompt: oneLine(readText(parts), PROMPT_MAX_CHARS),
          entries: []
        })
        lastError = null
      }
      continue
    }
    if (line.type !== 'assistant') {
      continue
    }
    if (turns.length === 0) {
      turns.push({ startedAt: null, prompt: null, entries: [] })
    }
    const { entries } = turns.at(-1)!
    for (const part of parts) {
      if (part.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
        entries.push({ kind: 'text', text: part.text.trim() })
      } else if (part.type === 'tool_use' && typeof part.name === 'string') {
        entries.push({ kind: 'tool', name: part.name, input: describeToolInput(part.input) })
      }
    }
    if (line.isApiErrorMessage === true) {
      lastError = { at, text: oneLine(readText(parts), ERROR_MAX_CHARS) }
    }
  }
  const fitted = fitTurns(turns.slice(-options.turns), options.maxChars)
  return {
    turns: fitted.turns,
    lastError,
    truncated: fitted.truncated || turns.length > options.turns
  }
}

/** Rejects when the transcript can't be read. */
export async function summarizeTranscriptTail(
  transcriptPath: string,
  options: { turns: number; maxChars: number }
): Promise<TranscriptTailSummary> {
  return summarizeTranscriptChunk(
    await readTranscriptTail(transcriptPath, SUMMARY_TAIL_BYTES),
    options
  )
}
