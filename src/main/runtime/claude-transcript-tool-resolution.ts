import { readTranscriptTail } from './claude-transcript-tail'

// Why: a wait lasts about a minute; the answer to it sits near the end of the transcript.
const TOOL_RESOLUTION_TAIL_BYTES = 2 * 1024 * 1024
const INTERRUPT_MARKER = '[Request interrupted by user'

type TranscriptLine = {
  type?: unknown
  timestamp?: unknown
  message?: { content?: unknown }
}

function contentParts(line: TranscriptLine): Record<string, unknown>[] {
  const content = line.message?.content
  return Array.isArray(content)
    ? content.filter(
        (part): part is Record<string, unknown> => typeof part === 'object' && part !== null
      )
    : []
}

/**
 * Whether the transcript shows the tool call answered, denied or interrupted: its
 * `tool_result`, or (without a call id) any tool result or interrupt after `since`.
 * Claude Code 2.1.352 sends no hook when a human denies a prompt or presses Esc.
 */
export function transcriptChunkResolvesToolCall(
  chunk: string,
  toolUseId: string | null,
  since: number
): boolean {
  for (const raw of chunk.split('\n')) {
    if (!raw.includes('"user"')) {
      continue
    }
    if (
      toolUseId
        ? !raw.includes(toolUseId)
        : !raw.includes('tool_result') && !raw.includes(INTERRUPT_MARKER)
    ) {
      continue
    }
    let line: TranscriptLine
    try {
      line = JSON.parse(raw) as TranscriptLine
    } catch {
      continue
    }
    if (line.type !== 'user') {
      continue
    }
    const parts = contentParts(line)
    if (toolUseId) {
      if (parts.some((part) => part.type === 'tool_result' && part.tool_use_id === toolUseId)) {
        return true
      }
      continue
    }
    const at = typeof line.timestamp === 'string' ? Date.parse(line.timestamp) : Number.NaN
    if (!Number.isFinite(at) || at < since) {
      continue
    }
    if (
      parts.some(
        (part) =>
          part.type === 'tool_result' ||
          (part.type === 'text' &&
            typeof part.text === 'string' &&
            part.text.startsWith(INTERRUPT_MARKER))
      )
    ) {
      return true
    }
  }
  return false
}

/** Reads the transcript tail; rejects when the file can't be read. */
export async function transcriptResolvesToolCall(
  transcriptPath: string,
  toolUseId: string | null,
  since: number
): Promise<boolean> {
  return transcriptChunkResolvesToolCall(
    await readTranscriptTail(transcriptPath, TOOL_RESOLUTION_TAIL_BYTES),
    toolUseId,
    since
  )
}
