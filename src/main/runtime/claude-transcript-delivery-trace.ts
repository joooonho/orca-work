import { open, stat } from 'node:fs/promises'

// Why: Claude may write the hook context line between Orca's reply and its stat of the file; ids are unique, so reading a little earlier never misjudges.
export const TRANSCRIPT_BACKTRACK_BYTES = 64 * 1024
// Why: one confirm window of a busy session rarely writes more; the lines that matter sit near the hand-off offset.
const TRANSCRIPT_READ_MAX_BYTES = 16 * 1024 * 1024

/** A hook result Claude Code recorded in the session transcript (2.1.348 `attachment` lines). */
export type TranscriptDeliveryRecord = {
  kind: 'context' | 'cancelled'
  hookEvent: string | null
  toolUseId: string | null
  /** The additionalContext text Claude kept; empty for a cancellation. */
  text: string
  at: number | null
}

export type TranscriptDeliveryReader = {
  size: (transcriptPath: string) => Promise<number>
  readRecordsFrom: (transcriptPath: string, offset: number) => Promise<TranscriptDeliveryRecord[]>
}

export async function readTranscriptSize(transcriptPath: string): Promise<number> {
  return (await stat(transcriptPath)).size
}

/** Hook records from `offset - 64KB` to the end of the transcript. Rejects when the file can't be read. */
export async function readTranscriptDeliveryRecords(
  transcriptPath: string,
  offset: number
): Promise<TranscriptDeliveryRecord[]> {
  const handle = await open(transcriptPath, 'r')
  try {
    const { size } = await handle.stat()
    const start = Math.max(0, Math.min(offset, size) - TRANSCRIPT_BACKTRACK_BYTES)
    const length = Math.min(size - start, TRANSCRIPT_READ_MAX_BYTES)
    const buffer = Buffer.alloc(length)
    await handle.read(buffer, 0, length, start)
    return parseTranscriptDeliveryRecords(buffer.toString('utf8'))
  } finally {
    await handle.close().catch(() => {})
  }
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function readContent(value: unknown): string {
  if (typeof value === 'string') {
    return value
  }
  return Array.isArray(value) ? value.filter((part) => typeof part === 'string').join('\n') : ''
}

/** Only `attachment` lines count: a message id in a tool's output is not the banner arriving. */
export function parseTranscriptDeliveryRecords(chunk: string): TranscriptDeliveryRecord[] {
  const records: TranscriptDeliveryRecord[] = []
  for (const line of chunk.split('\n')) {
    if (!line.includes('"hook_additional_context"') && !line.includes('"hook_cancelled"')) {
      continue
    }
    let entry: { type?: unknown; timestamp?: unknown; attachment?: Record<string, unknown> }
    try {
      entry = JSON.parse(line)
    } catch {
      // A line cut by the read window can't be judged; skip it.
      continue
    }
    const attachment = entry.attachment
    if (entry.type !== 'attachment' || typeof attachment !== 'object' || attachment === null) {
      continue
    }
    const kind =
      attachment.type === 'hook_additional_context'
        ? 'context'
        : attachment.type === 'hook_cancelled'
          ? 'cancelled'
          : null
    if (!kind) {
      continue
    }
    const timestamp = readString(entry.timestamp)
    const at = timestamp ? Date.parse(timestamp) : Number.NaN
    records.push({
      kind,
      hookEvent: readString(attachment.hookEvent),
      toolUseId: readString(attachment.toolUseID),
      text: kind === 'context' ? readContent(attachment.content) : '',
      at: Number.isFinite(at) ? at : null
    })
  }
  return records
}
