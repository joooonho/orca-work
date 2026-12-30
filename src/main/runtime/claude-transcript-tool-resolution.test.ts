import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  transcriptChunkResolvesToolCall,
  transcriptResolvesToolCall
} from './claude-transcript-tool-resolution'

// Lines as Claude Code 2.1.352 wrote them after a denied permission prompt (PR-2 S-1).
const TOOL_USE = JSON.stringify({
  type: 'assistant',
  timestamp: '2026-12-18T04:22:17.697Z',
  message: {
    content: [{ type: 'tool_use', id: 'toolu_01D8J93D1Tgjq8bwqYobGsYM', name: 'Bash', input: {} }]
  }
})
const DENIED = JSON.stringify({
  type: 'user',
  timestamp: '2026-12-18T04:22:27.940Z',
  message: {
    content: [
      {
        type: 'tool_result',
        content: "The user doesn't want to proceed with this tool use. The tool use was rejected",
        is_error: true,
        tool_use_id: 'toolu_01D8J93D1Tgjq8bwqYobGsYM'
      }
    ]
  }
})
const INTERRUPTED = JSON.stringify({
  type: 'user',
  timestamp: '2026-12-18T04:22:27.940Z',
  message: { content: [{ type: 'text', text: '[Request interrupted by user for tool use]' }] }
})
const SINCE = Date.parse('2026-12-18T04:22:17.000Z')

describe('transcript tool-call resolution', () => {
  let dir: string | null = null
  afterEach(() => {
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
      dir = null
    }
  })

  it('sees a denied or Esc-cancelled call by its tool_result', () => {
    expect(transcriptChunkResolvesToolCall(TOOL_USE, 'toolu_01D8J93D1Tgjq8bwqYobGsYM', SINCE)).toBe(
      false
    )
    expect(
      transcriptChunkResolvesToolCall(
        `${TOOL_USE}\n${DENIED}\n`,
        'toolu_01D8J93D1Tgjq8bwqYobGsYM',
        SINCE
      )
    ).toBe(true)
    expect(transcriptChunkResolvesToolCall(`${TOOL_USE}\n${DENIED}\n`, 'toolu_other', SINCE)).toBe(
      false
    )
  })

  it('without a call id, takes any tool result or interrupt after the wait began', () => {
    expect(transcriptChunkResolvesToolCall(INTERRUPTED, null, SINCE)).toBe(true)
    expect(transcriptChunkResolvesToolCall(DENIED, null, SINCE)).toBe(true)
    expect(
      transcriptChunkResolvesToolCall(INTERRUPTED, null, Date.parse('2026-12-18T04:30:00Z'))
    ).toBe(false)
  })

  it('does not take the id quoted in an assistant line or a cut line', () => {
    expect(
      transcriptChunkResolvesToolCall(
        `${TOOL_USE}\n${DENIED.slice(0, 80)}`,
        'toolu_01D8J93D1Tgjq8bwqYobGsYM',
        SINCE
      )
    ).toBe(false)
  })

  it('reads the file tail and rejects an unreadable path', async () => {
    dir = mkdtempSync(join(tmpdir(), 'orca-tool-res-'))
    const path = join(dir, 't.jsonl')
    writeFileSync(path, `${TOOL_USE}\n${DENIED}\n`)
    await expect(
      transcriptResolvesToolCall(path, 'toolu_01D8J93D1Tgjq8bwqYobGsYM', SINCE)
    ).resolves.toBe(true)
    await expect(
      transcriptResolvesToolCall(join(dir, 'missing.jsonl'), null, SINCE)
    ).rejects.toThrow()
  })
})
