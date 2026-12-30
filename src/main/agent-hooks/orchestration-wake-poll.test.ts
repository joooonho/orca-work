import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  OrchestrationWakePolls,
  WAKE_POLL_DELIVER_STATUS,
  WAKE_POLL_RECONNECT_STATUS,
  WAKE_POLL_RELEASE_STATUS,
  WAKE_POLL_REPOLL_STATUS,
  type WakePollResponder
} from './orchestration-wake-poll'

type FakeResponder = WakePollResponder & {
  answers: { status: number; body?: string }[]
  hangUp: () => void
}

function fakeResponder(): FakeResponder {
  const answers: { status: number; body?: string }[] = []
  let closeCallback: (() => void) | null = null
  return {
    answers,
    respond: (status, body) => {
      answers.push({ status, ...(body !== undefined ? { body } : {}) })
    },
    onClose: (callback) => {
      closeCallback = callback
    },
    hangUp: () => closeCallback?.()
  }
}

const PANE = 'tab-1:11111111-1111-4111-8111-111111111111'

describe('OrchestrationWakePolls', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps one poll per pane and releases the older one', () => {
    const polls = new OrchestrationWakePolls()
    const first = fakeResponder()
    const second = fakeResponder()
    polls.open(PANE, 's1', first)
    polls.open(PANE, 's1', second)

    expect(first.answers).toEqual([{ status: WAKE_POLL_RELEASE_STATUS }])
    expect(second.answers).toEqual([])
    expect(polls.deliver(PANE, 'banner')).toBe(true)
    expect(second.answers).toEqual([{ status: WAKE_POLL_DELIVER_STATUS, body: 'banner' }])
    // Why: a poll is answered at most once; the waiter must re-poll after exiting.
    expect(polls.deliver(PANE, 'again')).toBe(false)
  })

  it('ends an idle poll window with a re-poll answer', () => {
    const polls = new OrchestrationWakePolls({ windowMs: 50_000 })
    const responder = fakeResponder()
    polls.open(PANE, 's1', responder)
    vi.advanceTimersByTime(49_999)
    expect(responder.answers).toEqual([])
    vi.advanceTimersByTime(1)
    expect(responder.answers).toEqual([{ status: WAKE_POLL_REPOLL_STATUS }])
    expect(polls.hasOpenPoll(PANE)).toBe(false)
    expect(polls.isRegistered(PANE)).toBe(true)
  })

  it('drops a poll whose client hung up', () => {
    const polls = new OrchestrationWakePolls()
    const responder = fakeResponder()
    polls.open(PANE, 's1', responder)
    responder.hangUp()
    expect(polls.hasOpenPoll(PANE)).toBe(false)
    expect(polls.deliver(PANE, 'banner')).toBe(false)
    expect(responder.answers).toEqual([])
  })

  it('tells the runtime when a poll opens', () => {
    const opened: string[] = []
    const polls = new OrchestrationWakePolls({ onPollOpened: (paneKey) => opened.push(paneKey) })
    polls.open(PANE, 's1', fakeResponder())
    expect(opened).toEqual([PANE])
  })

  it('forgets the registration when another session posts after the registered one stopped polling', () => {
    const polls = new OrchestrationWakePolls()
    const responder = fakeResponder()
    polls.open(PANE, 'session-a', responder)
    polls.observeSession(PANE, 'session-a')
    expect(polls.isRegistered(PANE)).toBe(true)

    // Why: an exiting claude signals its waiter, which hangs up; a later session never polled.
    responder.hangUp()
    polls.observeSession(PANE, 'session-b')
    expect(polls.isRegistered(PANE)).toBe(false)
    expect(polls.registeredSession(PANE)).toBeNull()
  })

  it('keeps the main session while a nested claude -p posts from the same pane', () => {
    const polls = new OrchestrationWakePolls()
    const main = fakeResponder()
    polls.open(PANE, 'session-main', main)

    // A `claude -p` run from the worker's Bash inherits ORCA_PANE_KEY: its hooks and its waiter name this pane.
    polls.observeSession(PANE, 'session-nested')
    const nested = fakeResponder()
    polls.open(PANE, 'session-nested', nested)

    expect(nested.answers).toEqual([{ status: WAKE_POLL_RELEASE_STATUS }])
    expect(main.answers).toEqual([])
    expect(polls.registeredSession(PANE)).toBe('session-main')
    expect(polls.deliver(PANE, 'banner')).toBe(true)
    expect(main.answers).toEqual([{ status: WAKE_POLL_DELIVER_STATUS, body: 'banner' }])

    // The main session's next hook still finds itself registered.
    polls.observeSession(PANE, 'session-main')
    expect(polls.isRegistered(PANE)).toBe(true)
  })

  it('lets a nested session take over once the main waiter is gone, and the main take it back', () => {
    const polls = new OrchestrationWakePolls()
    const main = fakeResponder()
    polls.open(PANE, 'session-main', main)
    main.hangUp()
    const other = fakeResponder()
    polls.open(PANE, 'session-other', other)
    expect(polls.registeredSession(PANE)).toBe('session-other')
    other.hangUp()
    polls.open(PANE, 'session-main', fakeResponder())
    expect(polls.registeredSession(PANE)).toBe('session-main')
  })

  it('ignores hooks without a session id', () => {
    const polls = new OrchestrationWakePolls()
    polls.open(PANE, 'session-a', fakeResponder())
    polls.observeSession(PANE, null)
    expect(polls.isRegistered(PANE)).toBe(true)
  })

  it('releases polls and registrations on pane teardown and shutdown', () => {
    const polls = new OrchestrationWakePolls()
    const a = fakeResponder()
    polls.open(PANE, 's1', a)
    polls.forgetPane(PANE)
    expect(a.answers).toEqual([{ status: WAKE_POLL_RELEASE_STATUS }])
    expect(polls.isRegistered(PANE)).toBe(false)

    const b = fakeResponder()
    polls.open(PANE, 's1', b)
    polls.closeAll()
    // Why: shutdown is usually a restart; the waiter should re-attach to the next Orca, not exit.
    expect(b.answers).toEqual([{ status: WAKE_POLL_RECONNECT_STATUS }])
    expect(polls.isRegistered(PANE)).toBe(false)
  })
})
