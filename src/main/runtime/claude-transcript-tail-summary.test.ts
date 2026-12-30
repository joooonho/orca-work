import { describe, expect, it } from 'vitest'
import { summarizeTranscriptChunk } from './claude-transcript-tail-summary'

const line = (value: Record<string, unknown>): string =>
  JSON.stringify({ timestamp: '2026-12-22T05:00:00.000Z', isSidechain: false, ...value })
const user = (content: unknown, extra = {}): string =>
  line({ type: 'user', message: { content }, ...extra })
const assistant = (content: unknown[], extra = {}): string =>
  line({ type: 'assistant', message: { content }, ...extra })
const text = (value: string) => ({ type: 'text', text: value })
const LIMITS = { turns: 3, maxChars: 6_000 }

describe('summarizeTranscriptChunk', () => {
  it('shows what Claude said and one line per tool call, turn by turn', () => {
    const chunk = [
      '{"type":"assistant","message":{"content":[{"ty',
      user('fix the\n build'),
      assistant([text('Looking.')]),
      assistant([{ type: 'tool_use', name: 'Bash', input: { command: `ls ${'x'.repeat(100)}` } }]),
      user([{ type: 'tool_result', content: 'ok' }]),
      assistant([text('Done.')])
    ].join('\n')
    const { turns, lastError, truncated } = summarizeTranscriptChunk(chunk, LIMITS)
    expect(turns).toHaveLength(1)
    expect(turns[0].prompt).toBe('fix the build')
    expect(turns[0].entries).toEqual([
      { kind: 'text', text: 'Looking.' },
      { kind: 'tool', name: 'Bash', input: `ls ${'x'.repeat(77)}…` },
      { kind: 'text', text: 'Done.' }
    ])
    expect(lastError).toBeNull()
    expect(truncated).toBe(false)
  })

  it('skips subagent and meta lines', () => {
    const chunk = [
      user('go'),
      user('caveat', { isMeta: true }),
      assistant([text('from a subagent')], { isSidechain: true }),
      assistant([text('main')])
    ].join('\n')
    expect(summarizeTranscriptChunk(chunk, LIMITS).turns).toMatchObject([
      { prompt: 'go', entries: [{ kind: 'text', text: 'main' }] }
    ])
  })

  it('keeps the last error until a new turn starts', () => {
    const failed = [
      user('go'),
      user([{ type: 'tool_result', is_error: true, content: 'Exit code 1' }])
    ]
    expect(summarizeTranscriptChunk(failed.join('\n'), LIMITS).lastError?.text).toBe('Exit code 1')
    const api = [user('go'), assistant([text('API Error: 500')], { isApiErrorMessage: true })]
    expect(summarizeTranscriptChunk(api.join('\n'), LIMITS).lastError?.text).toBe('API Error: 500')
    expect(
      summarizeTranscriptChunk([...api, user('again')].join('\n'), LIMITS).lastError
    ).toBeNull()
  })

  it('returns only the last turns and the newest text that fits', () => {
    const chunk = [
      user('one'),
      assistant([text('a')]),
      user('two'),
      assistant([text('b')]),
      user('three'),
      assistant([text(`${'old '.repeat(50)}END`)])
    ].join('\n')
    const byTurns = summarizeTranscriptChunk(chunk, { turns: 2, maxChars: 6_000 })
    expect(byTurns.turns.map((turn) => turn.prompt)).toEqual(['two', 'three'])
    expect(byTurns.truncated).toBe(true)
    const byChars = summarizeTranscriptChunk(chunk, { turns: 3, maxChars: 20 })
    expect(byChars.turns).toHaveLength(1)
    expect(byChars.turns[0].entries).toEqual([
      { kind: 'text', text: expect.stringMatching(/^….*END$/) }
    ])
  })
})
