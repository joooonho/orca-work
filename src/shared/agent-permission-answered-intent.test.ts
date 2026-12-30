import { describe, expect, it } from 'vitest'
import {
  advancePermissionPromptCursor,
  INITIAL_PERMISSION_PROMPT_CURSOR,
  isClaudePermissionWait,
  type PermissionPromptCursor
} from './agent-permission-answered-intent'

function feed(keys: string[]): { cursor: PermissionPromptCursor; answers: (string | null)[] } {
  let cursor = INITIAL_PERMISSION_PROMPT_CURSOR
  const answers: (string | null)[] = []
  for (const key of keys) {
    const next = advancePermissionPromptCursor(cursor, key)
    cursor = next.cursor
    answers.push(next.answer)
  }
  return { cursor, answers }
}

describe('advancePermissionPromptCursor (measured on Claude Code 2.1.345)', () => {
  it.each([
    ['digit 1', ['1']],
    ['digit 1 sent with --enter', ['1\r']],
    ['Enter on the first row', ['\r']],
    ['kitty-encoded Enter', ['\x1b[13u']],
    ['down, up, Enter', ['\x1b[B', '\x1b[A', '\r']],
    ['Tab feedback on No', ['\x1b[B', '\x1b[B', '\x1b[B', '\t', 'n', 'o', '\r']],
    ['Tab feedback sent as one terminal-send chunk', ['\t', 'do step 2 instead\r']]
  ])('%s resumes the turn', (_label, keys) => {
    expect(feed(keys).answers.at(-1)).toBe('resumed')
    expect(
      feed(keys)
        .answers.slice(0, -1)
        .every((answer) => answer === null)
    ).toBe(true)
  })

  it('Esc on the menu cancels the turn', () => {
    expect(feed(['\x1b']).answers).toEqual(['cancelled'])
  })

  it.each([
    ['digit 2 (row meaning varies by layout)', ['2']],
    ['digit 4 (No in a four-row menu)', ['4']],
    ['Enter on a lower row', ['\x1b[B', '\r']],
    ['Up from the first row may wrap to No', ['\x1b[A', '\x1b[B', '\r']],
    ['Esc inside the feedback editor', ['\t', '\x1b']],
    ['plain text on the menu', ['y']]
  ])('%s stays unclassified', (_label, keys) => {
    expect(feed(keys).answers.every((answer) => answer === null)).toBe(true)
  })

  it('a digit typed into the feedback editor is text, not a menu pick', () => {
    expect(feed(['\t', '1']).answers).toEqual([null, null])
  })
})

describe('isClaudePermissionWait', () => {
  it('matches only a Claude wait that is not an AskUserQuestion card', () => {
    expect(isClaudePermissionWait('claude', 'waiting', 'Bash')).toBe(true)
    expect(isClaudePermissionWait('claude', 'waiting', undefined)).toBe(true)
    expect(isClaudePermissionWait('claude', 'waiting', 'AskUserQuestion')).toBe(false)
    expect(isClaudePermissionWait('claude', 'working', 'Bash')).toBe(false)
    expect(isClaudePermissionWait('codex', 'waiting', 'Bash')).toBe(false)
  })
})
