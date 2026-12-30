import { mkdtempSync, writeFileSync, appendFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  parseTranscriptDeliveryRecords,
  readTranscriptDeliveryRecords,
  readTranscriptSize,
  TRANSCRIPT_BACKTRACK_BYTES
} from './claude-transcript-delivery-trace'
import {
  hookCancelledLine,
  hookContextLine,
  toolOutputLine
} from './claude-transcript-delivery-trace.test-fixtures'

describe('parseTranscriptDeliveryRecords', () => {
  it('reads hook context and hook cancellations and nothing else', () => {
    const chunk = [
      hookContextLine({
        content: '--- Orchestration Messages (1) ---\n[Reply: ... --id msg_aaa ...]',
        toolUseId: 'toolu_a',
        timestamp: '2026-12-16T03:23:03.514Z'
      }),
      hookCancelledLine({ hookEvent: 'PostToolUse', toolUseId: 'toolu_b' }),
      // Why: a tool that printed a transcript (or a banner) must not count as the banner arriving.
      toolOutputLine('{"type":"hook_additional_context","content":["--id msg_bbb"]}'),
      '{"type":"attachment","attachment":{"type":"hook_additional_context","content":["cut'
    ].join('\n')

    const records = parseTranscriptDeliveryRecords(chunk)
    expect(records).toEqual([
      {
        kind: 'context',
        hookEvent: 'PostToolUse',
        toolUseId: 'toolu_a',
        text: '--- Orchestration Messages (1) ---\n[Reply: ... --id msg_aaa ...]',
        at: Date.parse('2026-12-16T03:23:03.514Z')
      },
      expect.objectContaining({ kind: 'cancelled', hookEvent: 'PostToolUse', toolUseId: 'toolu_b' })
    ])
  })

  it('accepts a string content as well as the list form', () => {
    const line = JSON.stringify({
      type: 'attachment',
      attachment: { type: 'hook_additional_context', content: 'msg_ccc', hookEvent: 'Stop' }
    })
    expect(parseTranscriptDeliveryRecords(line)[0]).toMatchObject({
      kind: 'context',
      text: 'msg_ccc',
      at: null,
      toolUseId: null
    })
  })
})

describe('readTranscriptDeliveryRecords', () => {
  let dir: string | null = null
  afterEach(() => {
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
      dir = null
    }
  })

  it('reads from 64KB before the offset to the end, not the whole file', async () => {
    dir = mkdtempSync(join(tmpdir(), 'orca-transcript-trace-'))
    const path = join(dir, 'session.jsonl')
    const old = hookContextLine({ content: '--id msg_old' })
    writeFileSync(path, `${old}\n${'x'.repeat(TRANSCRIPT_BACKTRACK_BYTES * 2)}\n`)
    const offset = await readTranscriptSize(path)
    // Why: Claude may write the line between the hook reply and Orca's stat, so the window reaches back.
    const racy = hookContextLine({ content: '--id msg_racy' })
    appendFileSync(path, `${racy}\n`)
    const later = hookCancelledLine({ toolUseId: 'toolu_late' })
    appendFileSync(path, `${later}\n`)

    const records = await readTranscriptDeliveryRecords(path, offset + racy.length + 1)
    expect(records.map((record) => record.text || record.toolUseId)).toEqual([
      '--id msg_racy',
      'toolu_late'
    ])
  })

  it('rejects when the transcript cannot be read', async () => {
    await expect(readTranscriptSize('/nonexistent/orca/transcript.jsonl')).rejects.toThrow()
    await expect(
      readTranscriptDeliveryRecords('/nonexistent/orca/transcript.jsonl', 0)
    ).rejects.toThrow()
  })
})
