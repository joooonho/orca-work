import { open } from 'node:fs/promises'
import { HOOK_WAKE_LIMIT_TRACE } from './orchestration-wake-delivery'

// Why: a refused wake is one short transcript line; the tail since the wake is all that matters.
const TRANSCRIPT_TAIL_BYTES = 128 * 1024
// Why: transcript timestamps and Date.now() can disagree by a little; don't miss a trace written right at the wake.
const CLOCK_SLACK_MS = 2_000

/**
 * Claude Code records a wake it refused as a task-notification whose summary
 * ends with "(started no turn: hook wake limit reached)" (2.1.346). Look for
 * one written at or after `since`.
 */
export async function hasClaudeWakeLimitTrace(
  transcriptPath: string,
  since: number
): Promise<boolean> {
  let handle: Awaited<ReturnType<typeof open>> | null = null
  try {
    handle = await open(transcriptPath, 'r')
    const { size } = await handle.stat()
    const length = Math.min(size, TRANSCRIPT_TAIL_BYTES)
    const buffer = Buffer.alloc(length)
    await handle.read(buffer, 0, length, size - length)
    return transcriptTailHasWakeLimitTrace(buffer.toString('utf8'), since)
  } catch {
    return false
  } finally {
    await handle?.close().catch(() => {})
  }
}

export function transcriptTailHasWakeLimitTrace(tail: string, since: number): boolean {
  for (const line of tail.split('\n')) {
    if (!line.includes(HOOK_WAKE_LIMIT_TRACE)) {
      continue
    }
    try {
      const entry = JSON.parse(line) as { timestamp?: unknown }
      const at = typeof entry.timestamp === 'string' ? Date.parse(entry.timestamp) : Number.NaN
      if (Number.isFinite(at) && at >= since - CLOCK_SLACK_MS) {
        return true
      }
    } catch {
      // A line cut by the tail window can't be dated; skip it.
    }
  }
  return false
}
