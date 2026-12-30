import { formatMessagesForInjection } from './orchestration/formatter'
import type { MessageRow } from './orchestration/types'
import type { TranscriptDeliveryReader } from './claude-transcript-delivery-trace'
import {
  OrchestrationHookDeliveryConfirm,
  type HookHandOff
} from './orchestration-hook-delivery-confirm'

// Why: a woken turn's UserPromptSubmit arrives within ~1s; 30s covers a busy main process without leaving a lost message parked for long.
export const WAKE_CONFIRM_TIMEOUT_MS = 30_000
// Why: Claude Code keeps only the first and last 50k characters of a hook output over 100k (2.1.347); staying well below keeps every message id intact.
export const WAKE_BANNER_MAX_CHARS = 40_000
// Why: a woken turn's UserPromptSubmit prompt is the task-notification wrapper, never human text.
const WAKE_PROMPT_PREFIX = '<task-notification>'
export const HOOK_WAKE_LIMIT_TRACE = 'hook wake limit reached'

type WakeMessageStore = {
  getUndeliveredUnreadMessages: (toHandle: string) => MessageRow[]
  markAsDelivered: (ids: string[]) => void
  recordDeliveryAttempt: (ids: readonly string[]) => void
  getMessageById: (id: string) => MessageRow | undefined
}

type WakePolls = {
  deliver: (paneKey: string, banner: string) => boolean
  hasOpenPoll: (paneKey: string) => boolean
}

export type WakeDeliveryVia = 'wake' | 'resume' | 'hook'

type InFlight = {
  via: WakeDeliveryVia
  messageId: string
  handle: string
  paneKey: string
  sentAt: number
  /** One per hand-off; a later hand-off of the same id must not be settled by an earlier one's timer. */
  token: number
  timer: ReturnType<typeof setTimeout> | null
}

export type OrchestrationWakeDeliveryDeps = {
  getStore: () => WakeMessageStore | null
  polls: WakePolls
  /** Messages another path is mid-way through delivering (terminal Enter pending). */
  isMessageClaimedElsewhere?: (messageId: string) => boolean
  /** Re-run delivery for a handle once its unconfirmed messages are back in the queue. */
  onReverted?: (handle: string, via: WakeDeliveryVia) => void
  /** True when the pane's transcript shows Claude refused the wake (`hook wake limit reached`) since `since`. */
  hasWakeLimitTrace?: (paneKey: string, since: number) => Promise<boolean>
  /** Reads the receiving session's transcript to confirm hook-reply hand-offs; without it they are stamped at once. */
  transcript?: TranscriptDeliveryReader
  confirmTimeoutMs?: number
  maxBannerChars?: number
  now?: () => number
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void
}

/** Pick what one wake carries: everything queued that fits, never a heartbeat-only wake. */
export function selectWakeBatch(messages: readonly MessageRow[], maxChars: number): MessageRow[] {
  const pick = (candidates: readonly MessageRow[]): MessageRow[] => {
    const batch: MessageRow[] = []
    for (const message of candidates) {
      const next = [...batch, message]
      // Why: always take the first message so an oversized one still goes (Claude keeps its head and tail, where the id is).
      if (batch.length > 0 && formatMessagesForInjection(next).length > maxChars) {
        break
      }
      batch.push(message)
    }
    return batch
  }
  if (messages.every((message) => message.type === 'heartbeat')) {
    return []
  }
  const batch = pick(messages)
  return batch.every((message) => message.type === 'heartbeat')
    ? pick(messages.filter((message) => message.type !== 'heartbeat'))
    : batch
}

/**
 * Two-phase hand-off for messages Orca gives Claude: a hook reply (busy), an
 * asyncRewake poll (idle) or a `--resume` prompt (hibernated). They stay
 * in_flight until the receiving session shows their ids (transcript hook
 * context, or the UserPromptSubmit prompt) or consumes them via check/reply,
 * so a dropped hook reply or an orphaned waiter can't swallow them.
 */
export class OrchestrationWakeDelivery {
  private readonly inFlightById = new Map<string, InFlight>()
  private readonly wakeLimitedPaneKeys = new Set<string>()
  private readonly deps: OrchestrationWakeDeliveryDeps
  private readonly now: () => number
  private readonly setTimer: NonNullable<OrchestrationWakeDeliveryDeps['setTimer']>
  private readonly clearTimer: NonNullable<OrchestrationWakeDeliveryDeps['clearTimer']>
  private readonly hookConfirm: OrchestrationHookDeliveryConfirm | null
  private nextToken = 0

  constructor(deps: OrchestrationWakeDeliveryDeps) {
    this.deps = deps
    this.now = deps.now ?? Date.now
    this.setTimer = deps.setTimer ?? ((callback, ms) => setTimeout(callback, ms))
    this.clearTimer = deps.clearTimer ?? ((timer) => clearTimeout(timer))
    this.hookConfirm = deps.transcript
      ? new OrchestrationHookDeliveryConfirm({
          transcript: deps.transcript,
          confirmTimeoutMs: deps.confirmTimeoutMs ?? WAKE_CONFIRM_TIMEOUT_MS,
          setTimer: this.setTimer,
          clearTimer: this.clearTimer,
          owner: {
            pendingIds: (token, ids) => this.pendingIds(token, ids),
            isConsumed: (messageId) => this.isConsumed(messageId),
            confirm: (ids) => this.confirm(ids),
            revert: (token, ids) => void this.revert(ids, token)
          }
        })
      : null
  }

  isInFlight(messageId: string): boolean {
    return this.inFlightById.has(messageId)
  }

  isWakeLimited(paneKey: string): boolean {
    return this.wakeLimitedPaneKeys.has(paneKey)
  }

  inFlightCount(handle: string): number {
    let count = 0
    for (const entry of this.inFlightById.values()) {
      if (entry.handle === handle) {
        count += 1
      }
    }
    return count
  }

  /** Hand queued messages to the pane's open poll. The caller has checked the agent is at rest. */
  tryWake(handle: string, paneKey: string): boolean {
    if (this.wakeLimitedPaneKeys.has(paneKey) || !this.deps.polls.hasOpenPoll(paneKey)) {
      return false
    }
    const batch = this.takeBatch(handle)
    if (batch.length === 0) {
      return false
    }
    const banner = formatMessagesForInjection(batch)
    if (!this.deps.polls.deliver(paneKey, banner)) {
      return false
    }
    this.markInFlight(
      'wake',
      batch,
      handle,
      paneKey,
      this.deps.confirmTimeoutMs ?? WAKE_CONFIRM_TIMEOUT_MS
    )
    return true
  }

  /** A: the banner for a busy agent's hook reply. Its messages stay in flight until the transcript or a check/reply shows them. */
  takeHookDelivery(handle: string, paneKey: string, handOff: HookHandOff): string | null {
    const batch = this.takeBatch(handle)
    if (batch.length === 0) {
      return null
    }
    const banner = formatMessagesForInjection(batch)
    const ids = batch.map((message) => message.id)
    const transcriptPath = handOff.transcriptPath
    if (!transcriptPath || !this.hookConfirm) {
      // Why (59 §3.1): with no transcript there is no evidence to wait for; an endless resend would cost more than a rare loss.
      console.warn(
        '[orchestration] no transcript for a hook reply; marking its messages delivered',
        {
          paneKey,
          messageIds: ids
        }
      )
      this.deps.getStore()?.markAsDelivered(ids)
      return banner
    }
    const token = this.markInFlight('hook', batch, handle, paneKey, null)
    this.hookConfirm.track(token, ids, paneKey, this.now(), { ...handOff, transcriptPath })
    return banner
  }

  /** Any Claude hook from the pane; an earlier hook reply's outcome is on disk by now. */
  observeHook(paneKey: string): void {
    this.hookConfirm?.observeHook(paneKey)
  }

  /** E2: the receiver read these through check/reply, so they reached it whatever path carried them. */
  observeConsumed(ids: readonly string[]): void {
    this.confirm(ids.filter((id) => this.inFlightById.has(id)))
  }

  /** Build the `--resume` prompt for a hibernated pane and hold its messages in flight until the resumed session submits it. */
  takeResumePrompt(handle: string, paneKey: string, confirmTimeoutMs: number): string | null {
    const batch = this.takeBatch(handle)
    if (batch.length === 0) {
      return null
    }
    this.markInFlight('resume', batch, handle, paneKey, confirmTimeoutMs)
    return formatMessagesForInjection(batch).trim()
  }

  /** UserPromptSubmit: a prompt that carries an in-flight id proves the session received it. */
  observeUserPrompt(paneKey: string, prompt: string | null): void {
    if (prompt && !prompt.startsWith(WAKE_PROMPT_PREFIX)) {
      // Why: Claude lifts the wake limit once a human message arrives.
      this.wakeLimitedPaneKeys.delete(paneKey)
    }
    if (!prompt) {
      return
    }
    const confirmed: InFlight[] = []
    for (const entry of this.inFlightById.values()) {
      if (entry.paneKey === paneKey && prompt.includes(entry.messageId)) {
        confirmed.push(entry)
      }
    }
    this.confirm(confirmed.map((entry) => entry.messageId))
  }

  forgetPane(paneKey: string): void {
    this.wakeLimitedPaneKeys.delete(paneKey)
  }

  dispose(): void {
    for (const entry of this.inFlightById.values()) {
      if (entry.timer) {
        this.clearTimer(entry.timer)
      }
    }
    this.inFlightById.clear()
    this.wakeLimitedPaneKeys.clear()
    this.hookConfirm?.dispose()
  }

  private takeBatch(handle: string): MessageRow[] {
    const store = this.deps.getStore()
    if (!store) {
      return []
    }
    const queued = store
      .getUndeliveredUnreadMessages(handle)
      .filter(
        (message) =>
          !this.inFlightById.has(message.id) &&
          !(this.deps.isMessageClaimedElsewhere?.(message.id) ?? false)
      )
    return selectWakeBatch(queued, this.deps.maxBannerChars ?? WAKE_BANNER_MAX_CHARS)
  }

  /** `timeoutMs` null: the hook confirmer owns the deadline. */
  private markInFlight(
    via: WakeDeliveryVia,
    batch: readonly MessageRow[],
    handle: string,
    paneKey: string,
    timeoutMs: number | null
  ): number {
    const sentAt = this.now()
    this.nextToken += 1
    const token = this.nextToken
    const ids = batch.map((message) => message.id)
    this.deps.getStore()?.recordDeliveryAttempt(ids)
    const timer =
      timeoutMs === null ? null : this.setTimer(() => void this.revert(ids, token), timeoutMs)
    for (const messageId of ids) {
      this.inFlightById.set(messageId, { via, messageId, handle, paneKey, sentAt, token, timer })
    }
    return token
  }

  private pendingIds(token: number, ids: readonly string[]): string[] {
    return ids.filter((id) => this.inFlightById.get(id)?.token === token)
  }

  private isConsumed(messageId: string): boolean {
    return this.deps.getStore()?.getMessageById(messageId)?.read === 1
  }

  private confirm(ids: readonly string[]): void {
    const confirmed = ids.filter((id) => this.inFlightById.has(id))
    if (confirmed.length === 0) {
      return
    }
    for (const id of confirmed) {
      const entry = this.inFlightById.get(id)!
      this.inFlightById.delete(id)
      const sharesTimer = [...this.inFlightById.values()].some(
        (other) => other.token === entry.token
      )
      if (entry.timer && !sharesTimer) {
        this.clearTimer(entry.timer)
      }
    }
    this.deps.getStore()?.markAsDelivered(confirmed)
  }

  private async revert(ids: readonly string[], token: number): Promise<void> {
    const pending = this.pendingIds(token, ids)
    const first = pending.length > 0 ? this.inFlightById.get(pending[0]) : undefined
    if (!first) {
      return
    }
    const { via, handle, paneKey, sentAt } = first
    // Why (E2): a message the receiver already pulled with check/reply reached it; resending would only repeat it.
    const consumed = pending.filter((id) => this.isConsumed(id))
    this.confirm(consumed)
    let reverted = 0
    for (const id of pending) {
      if (!consumed.includes(id) && this.inFlightById.delete(id)) {
        reverted += 1
      }
    }
    if (reverted === 0) {
      return
    }
    let limited = false
    // Why: only an asyncRewake can be refused by the wake limit; a resume prompt is a real user message.
    if (via === 'wake') {
      try {
        limited = (await this.deps.hasWakeLimitTrace?.(paneKey, sentAt)) ?? false
      } catch {
        limited = false
      }
    }
    if (limited) {
      // Why: Claude queues the refused wake for the next human message; more wakes would only pile up behind it.
      this.wakeLimitedPaneKeys.add(paneKey)
      console.warn(
        '[orchestration] Claude hit its hook wake limit; holding messages for the next prompt',
        {
          paneKey,
          reverted
        }
      )
    }
    this.deps.onReverted?.(handle, via)
  }
}
