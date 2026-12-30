import { describe, expect, it } from 'vitest'
import { formatMessagesForInjection } from './orchestration/formatter'
import type { MessageRow } from './orchestration/types'
import { normalizeAgentStatusPayload } from '../../shared/agent-status-types'
import { createHookListenerState, normalizeHookPayload } from '../../shared/agent-hook-listener'
import {
  isOrchestrationMessagesPrompt,
  parseOrchestrationMessagesPrompt
} from '../../shared/orchestration-message-status-prompt'
import { makePaneKey } from '../../shared/stable-pane-id'

const PM = 'term_dc76eb2f-b719-47c1-8849-30044a47817f'
const WB = 'term_67736a07-7f34-49bc-9b1e-0a1b2c3d4e5f'

function message(overrides: Partial<MessageRow>): MessageRow {
  return {
    id: 'msg_1',
    from_handle: WB,
    to_handle: PM,
    subject: 'Done: LNB fixed',
    body: 'what I did. what I found. what is left.',
    type: 'worker_done',
    priority: 'normal',
    thread_id: null,
    payload: '{"taskId":"task_1","dispatchId":"ctx_1"}',
    read: 0,
    sequence: 1,
    created_at: '2026-12-15T05:00:00Z',
    delivered_at: null,
    sender_pane_key: null,
    delivery_attempts: 0,
    ...overrides
  }
}

// Why: the three ways a banner becomes a turn's prompt (52·53): PTY injection, the waiter
// hook's wake (Claude wraps its stdout), and a hibernated pane's resume prompt (trimmed).
function wakePrompt(banner: string): string {
  return `<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "Stop": ${banner}\n</system-reminder>`
}

function statusPrompt(prompt: string): string {
  return normalizeAgentStatusPayload({ state: 'working', prompt })?.prompt ?? ''
}

describe('orchestration message prompts in agent status (53)', () => {
  const one = formatMessagesForInjection([message({})])

  it.each([
    ['PTY injection', one],
    ['waiter hook wake', wakePrompt(one)],
    ['resume prompt', one.trim()]
  ])('keeps type, sender and subject of a %s banner in the 200-char status prompt', (_, raw) => {
    const prompt = statusPrompt(raw)
    expect(prompt.length).toBeLessThanOrEqual(200)
    expect(parseOrchestrationMessagesPrompt(prompt)).toEqual({
      count: 1,
      messages: [{ type: 'worker_done', fromHandle: WB, subject: 'Done: LNB fixed' }]
    })
  })

  it('reads a resent banner the same way (59 PR-1)', () => {
    const resent = formatMessagesForInjection([message({ delivery_attempts: 1 })])
    expect(resent).toContain('[resent: msg_1')
    expect(parseOrchestrationMessagesPrompt(statusPrompt(wakePrompt(resent)))).toEqual({
      count: 1,
      messages: [{ type: 'worker_done', fromHandle: WB, subject: 'Done: LNB fixed' }]
    })
  })

  it('stays stable when the renderer re-normalizes the status prompt', () => {
    const once = statusPrompt(wakePrompt(one))
    expect(statusPrompt(once)).toBe(once)
  })

  it('keeps the count and whole leading messages when several banners arrive together', () => {
    const raw = formatMessagesForInjection([
      message({ id: 'msg_1' }),
      message({ id: 'msg_2', from_handle: PM, type: 'status', subject: 'second' }),
      message({ id: 'msg_3', type: 'escalation', subject: 'third' })
    ])
    const prompt = statusPrompt(wakePrompt(raw))
    const summary = parseOrchestrationMessagesPrompt(prompt)
    expect(summary?.count).toBe(3)
    expect(summary?.messages[0]).toEqual({
      type: 'worker_done',
      fromHandle: WB,
      subject: 'Done: LNB fixed'
    })
    // Why: a segment that would not fit whole is dropped, never cut mid-handle.
    for (const parsed of summary?.messages ?? []) {
      expect([WB, PM]).toContain(parsed.fromHandle)
    }
    expect(statusPrompt(prompt)).toBe(prompt)
  })

  it('titles a dispatch banner by its task line instead of the machine subject', () => {
    const raw = formatMessagesForInjection([
      message({
        type: 'dispatch',
        from_handle: PM,
        subject: 'Task task_1 dispatched (ctx_1)',
        body: 'You are working inside Orca, a multi-agent IDE.\n…\n=== TASK ===\nFix the LNB status rows\nmore detail'
      })
    ])
    expect(parseOrchestrationMessagesPrompt(statusPrompt(raw))?.messages[0]).toEqual({
      type: 'dispatch',
      fromHandle: PM,
      subject: 'Fix the LNB status rows'
    })
  })

  it('leaves a human prompt that merely quotes a banner alone', () => {
    const quoted = `why does the row show this?\n${one}`
    expect(isOrchestrationMessagesPrompt(quoted)).toBe(false)
    expect(statusPrompt(quoted).startsWith('why does the row show this?')).toBe(true)
  })

  it('compacts the UserPromptSubmit prompt of a woken Claude turn in the hook listener', () => {
    const state = createHookListenerState()
    const paneKey = makePaneKey('tab-1', '11111111-1111-4111-8111-111111111111')
    const result = normalizeHookPayload(
      state,
      'claude',
      { paneKey, payload: { hook_event_name: 'UserPromptSubmit', prompt: wakePrompt(one) } },
      'production'
    )
    expect(parseOrchestrationMessagesPrompt(result?.payload.prompt ?? '')?.messages).toEqual([
      { type: 'worker_done', fromHandle: WB, subject: 'Done: LNB fixed' }
    ])
  })
})
