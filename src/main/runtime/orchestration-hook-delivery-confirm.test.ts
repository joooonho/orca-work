import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_ORCHESTRATION_DELIVERY_ATTEMPTS, OrchestrationDb } from './orchestration/db'
import type { MessageRow } from './orchestration/types'
import { OrchestrationWakeDelivery, WAKE_CONFIRM_TIMEOUT_MS } from './orchestration-wake-delivery'
import { HOOK_DELIVERY_RECHECK_MS } from './orchestration-hook-delivery-confirm'
import {
  parseTranscriptDeliveryRecords,
  TRANSCRIPT_BACKTRACK_BYTES
} from './claude-transcript-delivery-trace'
import {
  hookCancelledLine,
  hookContextLine,
  toolOutputLine
} from './claude-transcript-delivery-trace.test-fixtures'

const PANE = 'tab-1:11111111-1111-4111-8111-111111111111'
const HANDLE = 'term_receiver'
const TRANSCRIPT = '/fake/session.jsonl'
const TOOL_USE = 'toolu_hook'

/** In-memory stand-in for the receiving session's transcript file. */
function fakeTranscript() {
  let text = ''
  let unreadable = false
  const reads: number[] = []
  return {
    append: (line: string): void => {
      text += `${line}\n`
    },
    breakIt: (): void => {
      unreadable = true
    },
    reads,
    reader: {
      size: async (path: string): Promise<number> => {
        if (unreadable || path !== TRANSCRIPT) {
          throw new Error('ENOENT')
        }
        return Buffer.byteLength(text)
      },
      readRecordsFrom: async (path: string, offset: number) => {
        if (unreadable || path !== TRANSCRIPT) {
          throw new Error('ENOENT')
        }
        reads.push(offset)
        const start = Math.max(0, offset - TRANSCRIPT_BACKTRACK_BYTES)
        return parseTranscriptDeliveryRecords(Buffer.from(text).subarray(start).toString('utf8'))
      }
    }
  }
}

function setup(db = new OrchestrationDb(':memory:')) {
  const transcript = fakeTranscript()
  const reverted: { handle: string; via: string }[] = []
  let pollOpen = false
  const woken: string[] = []
  const delivery = new OrchestrationWakeDelivery({
    getStore: () => db,
    polls: {
      deliver: (_paneKey, banner) => {
        woken.push(banner)
        return true
      },
      hasOpenPoll: () => pollOpen
    },
    onReverted: (handle, via) => reverted.push({ handle, via }),
    transcript: transcript.reader
  })
  const send = (subject: string, type: MessageRow['type'] = 'status'): MessageRow =>
    db.insertMessage({ from: 'term_pm', to: HANDLE, subject, type })
  const handOff = (
    overrides: Partial<{ transcriptPath: string | null; hookEventName: string }> = {}
  ): string | null =>
    delivery.takeHookDelivery(HANDLE, PANE, {
      hookEventName: overrides.hookEventName ?? 'PostToolUse',
      toolUseId: TOOL_USE,
      transcriptPath: overrides.transcriptPath === undefined ? TRANSCRIPT : overrides.transcriptPath
    })
  const openPoll = (): void => {
    pollOpen = true
  }
  return { db, delivery, transcript, reverted, woken, send, handOff, openPoll }
}

describe('hook reply hand-off (A): delivered only on evidence', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('confirms from the hook context line at the next hook (E1)', async () => {
    const { db, delivery, transcript, send, handOff } = setup()
    const message = send('more work')

    const banner = handOff()
    expect(banner).toContain(`--id ${message.id}`)
    expect(db.getMessageById(message.id)?.delivered_at).toBeNull()
    expect(delivery.isInFlight(message.id)).toBe(true)

    transcript.append(hookContextLine({ content: banner!, toolUseId: TOOL_USE }))
    delivery.observeHook(PANE)
    await vi.advanceTimersByTimeAsync(0)

    expect(db.getMessageById(message.id)?.delivered_at).not.toBeNull()
    expect(db.getMessageById(message.id)?.read).toBe(0)
    expect(delivery.isInFlight(message.id)).toBe(false)
  })

  it('confirms a UserPromptSubmit hand-off the same way', async () => {
    const { db, delivery, transcript, send, handOff } = setup()
    const message = send('typed while busy')
    const banner = handOff({ hookEventName: 'UserPromptSubmit' })
    transcript.append(hookContextLine({ content: banner!, hookEvent: 'UserPromptSubmit' }))
    delivery.observeHook(PANE)
    await vi.advanceTimersByTimeAsync(0)
    expect(db.getMessageById(message.id)?.delivered_at).not.toBeNull()
  })

  it('reverts at once on a hook timeout (E3) and resends with a resent header', async () => {
    const { db, delivery, transcript, reverted, send, handOff } = setup()
    const message = send('lost to a hook timeout')
    handOff()

    transcript.append(hookCancelledLine({ hookEvent: 'PostToolUse', toolUseId: TOOL_USE }))
    delivery.observeHook(PANE)
    await vi.advanceTimersByTimeAsync(0)

    expect(delivery.isInFlight(message.id)).toBe(false)
    expect(db.getMessageById(message.id)?.delivered_at).toBeNull()
    expect(reverted).toEqual([{ handle: HANDLE, via: 'hook' }])

    const resent = handOff()
    expect(resent).toContain(
      `--- Orchestration Messages (1) [resent: ${message.id} — skip any you already handled] ---`
    )
  })

  it('ignores a cancellation of a different tool call', async () => {
    const { delivery, transcript, send, handOff } = setup()
    const message = send('other hook timed out')
    handOff()
    transcript.append(hookCancelledLine({ hookEvent: 'PostToolUse', toolUseId: 'toolu_other' }))
    delivery.observeHook(PANE)
    await vi.advanceTimersByTimeAsync(0)
    expect(delivery.isInFlight(message.id)).toBe(true)
  })

  it('reverts after the confirm window when curl dropped the reply without a trace', async () => {
    const { db, delivery, reverted, send, handOff } = setup()
    const message = send('lost to a curl timeout')
    handOff()

    delivery.observeHook(PANE)
    await vi.advanceTimersByTimeAsync(WAKE_CONFIRM_TIMEOUT_MS - 1)
    expect(delivery.isInFlight(message.id)).toBe(true)
    await vi.advanceTimersByTimeAsync(1)

    expect(delivery.isInFlight(message.id)).toBe(false)
    expect(db.getMessageById(message.id)?.delivered_at).toBeNull()
    expect(reverted).toEqual([{ handle: HANDLE, via: 'hook' }])
  })

  it('confirms at the recheck when the context line is written late', async () => {
    const { db, delivery, transcript, reverted, send, handOff } = setup()
    const message = send('slow transcript write')
    const banner = handOff()
    delivery.observeHook(PANE)
    await vi.advanceTimersByTimeAsync(0)
    expect(delivery.isInFlight(message.id)).toBe(true)

    transcript.append(hookContextLine({ content: banner! }))
    await vi.advanceTimersByTimeAsync(HOOK_DELIVERY_RECHECK_MS)

    expect(db.getMessageById(message.id)?.delivered_at).not.toBeNull()
    await vi.advanceTimersByTimeAsync(WAKE_CONFIRM_TIMEOUT_MS)
    expect(reverted).toEqual([])
  })

  it('stamps delivered at once, with a warning, when the transcript is unknown or unreadable', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { db, delivery, transcript, reverted, send, handOff } = setup()
    const unknown = send('no transcript path')
    expect(handOff({ transcriptPath: null })).toContain(unknown.id)
    expect(db.getMessageById(unknown.id)?.delivered_at).not.toBeNull()
    expect(delivery.isInFlight(unknown.id)).toBe(false)

    transcript.breakIt()
    const unreadable = send('transcript gone')
    handOff()
    await vi.advanceTimersByTimeAsync(0)
    expect(db.getMessageById(unreadable.id)?.delivered_at).not.toBeNull()
    expect(delivery.isInFlight(unreadable.id)).toBe(false)
    expect(warn).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(WAKE_CONFIRM_TIMEOUT_MS)
    expect(reverted).toEqual([])
  })

  it('confirms once the receiver consumed the message through check or reply (E2)', async () => {
    const { db, delivery, reverted, send, handOff } = setup()
    const checked = send('read by check')
    const replied = send('answered by reply')
    handOff()

    delivery.observeConsumed([checked.id])
    expect(db.getMessageById(checked.id)?.delivered_at).not.toBeNull()
    expect(delivery.isInFlight(checked.id)).toBe(false)
    expect(delivery.isInFlight(replied.id)).toBe(true)

    // Why: a read that reached no runtime notice (the coordinator loop) still counts at the deadline.
    db.markAsRead([replied.id])
    await vi.advanceTimersByTimeAsync(WAKE_CONFIRM_TIMEOUT_MS)
    expect(db.getMessageById(replied.id)?.delivered_at).not.toBeNull()
    expect(reverted).toEqual([])
  })

  it('keeps an in-flight hook message away from the wake and from a second hook reply', () => {
    const { delivery, woken, send, handOff, openPoll } = setup()
    const message = send('one path at a time')
    handOff()

    openPoll()
    expect(delivery.tryWake(HANDLE, PANE)).toBe(false)
    expect(woken).toEqual([])
    expect(handOff()).toBeNull()
    expect(delivery.inFlightCount(HANDLE)).toBe(1)
    expect(delivery.isInFlight(message.id)).toBe(true)
  })

  it('stops handing a message out after three resends and leaves it for check', async () => {
    const { db, delivery, transcript, send, handOff } = setup()
    const message = send('never lands')
    for (let attempt = 1; attempt <= MAX_ORCHESTRATION_DELIVERY_ATTEMPTS; attempt += 1) {
      expect(handOff()).toContain(message.id)
      transcript.append(hookCancelledLine({ toolUseId: TOOL_USE }))
      delivery.observeHook(PANE)
      await vi.advanceTimersByTimeAsync(0)
      expect(db.getMessageById(message.id)?.delivery_attempts).toBe(attempt)
    }

    expect(handOff()).toBeNull()
    expect(db.getMessageById(message.id)?.delivered_at).toBeNull()
    expect(db.getDeliveryCappedMessages(HANDLE).map((row) => row.id)).toEqual([message.id])
    expect(db.getUnreadMessages(HANDLE).map((row) => row.id)).toEqual([message.id])
  })

  it('does not take a message id printed by a tool as the banner arriving', async () => {
    const { db, delivery, transcript, reverted, send, handOff } = setup()
    const message = send('id shows up in output')
    const banner = handOff()
    transcript.append(toolOutputLine(`grep found: ${banner} "hook_additional_context"`))
    delivery.observeHook(PANE)
    await vi.advanceTimersByTimeAsync(WAKE_CONFIRM_TIMEOUT_MS)
    expect(db.getMessageById(message.id)?.delivered_at).toBeNull()
    expect(reverted).toEqual([{ handle: HANDLE, via: 'hook' }])
  })
})

describe('hook reply hand-off across an app restart', () => {
  let dir: string | null = null
  afterEach(() => {
    vi.useRealTimers()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
      dir = null
    }
  })

  it('resends a message left in flight at quit, marked as resent, and keeps counting', () => {
    vi.useFakeTimers()
    dir = mkdtempSync(join(tmpdir(), 'orca-hook-delivery-'))
    const path = join(dir, 'orchestration.db')
    const before = setup(new OrchestrationDb(path))
    const message = before.send('in flight at quit')
    expect(before.handOff()).not.toContain('[resent:')
    before.delivery.dispose()
    before.db.close()

    const after = setup(new OrchestrationDb(path))
    expect(after.db.getMessageById(message.id)?.delivered_at).toBeNull()
    expect(after.handOff()).toContain(`[resent: ${message.id}`)
    expect(after.db.getMessageById(message.id)?.delivery_attempts).toBe(2)
    after.delivery.dispose()
    after.db.close()
  })
})
