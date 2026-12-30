import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrchestrationDb } from './orchestration/db'
import { formatMessagesForInjection } from './orchestration/formatter'
import type { MessageRow } from './orchestration/types'
import {
  OrchestrationWakeDelivery,
  selectWakeBatch,
  WAKE_CONFIRM_TIMEOUT_MS
} from './orchestration-wake-delivery'
import { transcriptTailHasWakeLimitTrace } from './claude-wake-limit-trace'

const PANE = 'tab-1:11111111-1111-4111-8111-111111111111'
const OTHER_PANE = 'tab-2:22222222-2222-4222-8222-222222222222'
const HANDLE = 'term_receiver'

// Why: a woken turn's UserPromptSubmit prompt, as Claude Code 2.1.347 builds it from the waiter's stdout.
function wakePrompt(banner: string): string {
  return `<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "Stop": ${banner}\n</system-reminder>`
}

function setup(
  options: {
    hasWakeLimitTrace?: (paneKey: string, since: number) => Promise<boolean>
    maxBannerChars?: number
  } = {}
) {
  const db = new OrchestrationDb(':memory:')
  const delivered: { paneKey: string; banner: string }[] = []
  let pollOpen = true
  const reverted: { handle: string; via: string }[] = []
  const delivery = new OrchestrationWakeDelivery({
    getStore: () => db,
    polls: {
      deliver: (paneKey, banner) => {
        if (!pollOpen) {
          return false
        }
        pollOpen = false
        delivered.push({ paneKey, banner })
        return true
      },
      hasOpenPoll: () => pollOpen
    },
    onReverted: (handle, via) => reverted.push({ handle, via }),
    ...(options.hasWakeLimitTrace ? { hasWakeLimitTrace: options.hasWakeLimitTrace } : {}),
    ...(options.maxBannerChars ? { maxBannerChars: options.maxBannerChars } : {})
  })
  const send = (subject: string, type: MessageRow['type'] = 'status', body = ''): MessageRow =>
    db.insertMessage({ from: 'term_sender', to: HANDLE, subject, type, body })
  const reopenPoll = (): void => {
    pollOpen = true
  }
  return { db, delivery, delivered, reverted, send, reopenPoll }
}

describe('OrchestrationWakeDelivery', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('hands queued messages to the poll and stamps delivered_at only after UserPromptSubmit shows them', () => {
    const { db, delivery, delivered, send } = setup()
    const message = send('worker report')

    expect(delivery.tryWake(HANDLE, PANE)).toBe(true)
    expect(delivered).toHaveLength(1)
    expect(delivered[0].banner).toContain(`--id ${message.id}`)
    expect(delivery.isInFlight(message.id)).toBe(true)
    expect(db.getMessageById(message.id)?.delivered_at).toBeNull()

    delivery.observeUserPrompt(PANE, wakePrompt(delivered[0].banner))
    const row = db.getMessageById(message.id)
    expect(row?.delivered_at).not.toBeNull()
    expect(row?.read).toBe(0)
    expect(delivery.isInFlight(message.id)).toBe(false)
  })

  it('puts unconfirmed messages back in the queue after the confirm window', async () => {
    const { db, delivery, reverted, send, reopenPoll } = setup()
    const message = send('lost to an orphaned waiter')
    expect(delivery.tryWake(HANDLE, PANE)).toBe(true)

    await vi.advanceTimersByTimeAsync(WAKE_CONFIRM_TIMEOUT_MS - 1)
    expect(delivery.isInFlight(message.id)).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(delivery.isInFlight(message.id)).toBe(false)
    expect(db.getMessageById(message.id)?.delivered_at).toBeNull()
    expect(reverted).toEqual([{ handle: HANDLE, via: 'wake' }])

    reopenPoll()
    expect(delivery.tryWake(HANDLE, PANE)).toBe(true)
  })

  it('does not let a prompt in another pane confirm the message', () => {
    const { db, delivery, delivered, send } = setup()
    const message = send('for PANE only')
    delivery.tryWake(HANDLE, PANE)
    delivery.observeUserPrompt(OTHER_PANE, wakePrompt(delivered[0].banner))
    expect(db.getMessageById(message.id)?.delivered_at).toBeNull()
    expect(delivery.isInFlight(message.id)).toBe(true)
  })

  it('never wakes for heartbeats alone, but lets them ride along', () => {
    const { delivery, delivered, send, reopenPoll } = setup()
    send('alive', 'heartbeat')
    expect(delivery.tryWake(HANDLE, PANE)).toBe(false)
    expect(delivered).toEqual([])

    reopenPoll()
    send('real instruction')
    expect(delivery.tryWake(HANDLE, PANE)).toBe(true)
    expect(delivered[0].banner).toContain('--- Orchestration Messages (2) ---')
  })

  it('does nothing without an open poll', () => {
    const { delivery, delivered, send } = setup()
    send('instruction')
    delivery.tryWake(HANDLE, PANE)
    expect(delivery.tryWake(HANDLE, PANE)).toBe(false)
    expect(delivered).toHaveLength(1)
  })

  it('bundles everything queued into one wake and leaves the overflow for the next one', () => {
    const { delivery, delivered, send, reopenPoll } = setup({ maxBannerChars: 1_600 })
    const first = send('report 1', 'worker_done', 'x'.repeat(400))
    const second = send('report 2', 'worker_done', 'y'.repeat(400))
    const third = send('report 3', 'worker_done', 'z'.repeat(400))

    expect(delivery.tryWake(HANDLE, PANE)).toBe(true)
    expect(delivered[0].banner).toContain(first.id)
    expect(delivered[0].banner).toContain(second.id)
    expect(delivered[0].banner).not.toContain(third.id)
    expect(delivered[0].banner.length).toBeLessThanOrEqual(1_600)

    reopenPoll()
    expect(delivery.tryWake(HANDLE, PANE)).toBe(true)
    expect(delivered[1].banner).toContain(third.id)
  })

  it('holds the pane after a wake-limit trace until a human prompt arrives', async () => {
    const { db, delivery, reverted, send, reopenPoll } = setup({
      hasWakeLimitTrace: async () => true
    })
    const message = send('refused wake')
    delivery.tryWake(HANDLE, PANE)
    await vi.advanceTimersByTimeAsync(WAKE_CONFIRM_TIMEOUT_MS)

    expect(db.getMessageById(message.id)?.delivered_at).toBeNull()
    expect(delivery.isWakeLimited(PANE)).toBe(true)
    expect(reverted).toEqual([{ handle: HANDLE, via: 'wake' }])
    reopenPoll()
    expect(delivery.tryWake(HANDLE, PANE)).toBe(false)

    // Why: a woken turn's prompt is not human input and does not lift the limit.
    delivery.observeUserPrompt(PANE, wakePrompt('other'))
    expect(delivery.isWakeLimited(PANE)).toBe(true)
    delivery.observeUserPrompt(PANE, 'human typed this')
    expect(delivery.isWakeLimited(PANE)).toBe(false)
    expect(delivery.tryWake(HANDLE, PANE)).toBe(true)
  })

  it('holds resume-prompt messages in flight until the resumed session submits them', async () => {
    const { db, delivery, reverted, send } = setup()
    const message = send('task for a slept worker', 'dispatch')
    const prompt = delivery.takeResumePrompt(HANDLE, PANE, 150_000)
    expect(prompt).toContain('--- Orchestration Messages (1) ---')
    expect(prompt?.startsWith('\n')).toBe(false)
    expect(delivery.isInFlight(message.id)).toBe(true)
    expect(delivery.inFlightCount(HANDLE)).toBe(1)

    // Why (S3): the resume argument is submitted as a real user message.
    delivery.observeUserPrompt(PANE, prompt)
    expect(db.getMessageById(message.id)?.delivered_at).not.toBeNull()

    const late = send('never confirmed', 'dispatch')
    delivery.takeResumePrompt(HANDLE, PANE, 150_000)
    await vi.advanceTimersByTimeAsync(150_000)
    expect(db.getMessageById(late.id)?.delivered_at).toBeNull()
    expect(reverted).toEqual([{ handle: HANDLE, via: 'resume' }])
  })
})

describe('selectWakeBatch', () => {
  const row = (id: string, type: MessageRow['type'], body = ''): MessageRow => ({
    id,
    from_handle: 'term_a',
    to_handle: 'term_b',
    subject: id,
    body,
    type,
    priority: 'normal',
    thread_id: null,
    payload: null,
    read: 0,
    sequence: 0,
    created_at: '2026-12-15 00:00:00',
    delivered_at: null,
    sender_pane_key: null,
    delivery_attempts: 0
  })

  it('takes an oversized first message on its own', () => {
    const big = row('msg_big', 'dispatch', 'b'.repeat(5_000))
    const next = row('msg_next', 'status')
    expect(selectWakeBatch([big, next], 1_000).map((m) => m.id)).toEqual(['msg_big'])
  })

  it('drops heartbeats rather than wake with heartbeats only', () => {
    const heartbeat = row('msg_hb', 'heartbeat', 'h'.repeat(600))
    const real = row('msg_real', 'worker_done', 'r'.repeat(600))
    const batch = selectWakeBatch([heartbeat, real], 1_000)
    expect(batch.map((m) => m.id)).toEqual(['msg_real'])
    expect(formatMessagesForInjection(batch).length).toBeLessThanOrEqual(1_000)
  })
})

describe('transcriptTailHasWakeLimitTrace', () => {
  const line = (timestamp: string): string =>
    JSON.stringify({
      type: 'user',
      timestamp,
      message: {
        content:
          '<task-notification>\n<summary>Stop hook feedback (started no turn: hook wake limit reached)</summary>\n</task-notification>'
      }
    })

  it('finds a trace written since the wake and ignores older ones', () => {
    const since = Date.parse('2026-12-15T03:00:00.000Z')
    expect(transcriptTailHasWakeLimitTrace(line('2026-12-15T03:00:05.000Z'), since)).toBe(true)
    expect(transcriptTailHasWakeLimitTrace(line('2026-12-15T02:50:00.000Z'), since)).toBe(false)
    expect(transcriptTailHasWakeLimitTrace(`partial ${line('x').slice(10)}`, since)).toBe(false)
  })
})
