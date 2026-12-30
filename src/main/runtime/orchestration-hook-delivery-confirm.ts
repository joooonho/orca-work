import type {
  TranscriptDeliveryReader,
  TranscriptDeliveryRecord
} from './claude-transcript-delivery-trace'

// Why: past Claude's 10s hook timeout and curl's 1.5s, a dropped reply has usually left its trace (56).
export const HOOK_DELIVERY_RECHECK_MS = 12_000
// Why: transcript timestamps and Date.now() can disagree by a little.
const CLOCK_SLACK_MS = 2_000

export type HookHandOff = {
  hookEventName: string
  toolUseId: string | null
  transcriptPath: string | null
}

/** The in-flight table that owns the hand-off; this class only judges evidence. */
export type HookDeliveryOwner = {
  /** The given ids still in flight under this hand-off. */
  pendingIds: (token: number, ids: readonly string[]) => string[]
  /** True once `check`/`reply` consumed the message (E2). */
  isConsumed: (messageId: string) => boolean
  confirm: (ids: readonly string[]) => void
  revert: (token: number, ids: readonly string[]) => void
}

type Timer = ReturnType<typeof setTimeout>

type HookGroup = {
  token: number
  ids: readonly string[]
  paneKey: string
  sentAt: number
  hookEventName: string
  toolUseId: string | null
  transcriptPath: string
  offset: Promise<number | null>
  nextHookChecked: boolean
  timers: Timer[]
  chain: Promise<void>
}

export type OrchestrationHookDeliveryConfirmDeps = {
  owner: HookDeliveryOwner
  transcript: TranscriptDeliveryReader
  confirmTimeoutMs: number
  setTimer: (callback: () => void, ms: number) => Timer
  clearTimer: (timer: Timer) => void
}

/**
 * Settles a message handed out in a hook reply (A) from what the receiving
 * session recorded: its hook context line confirms it (E1), a cancelled hook
 * reverts it early (E3), and silence reverts it at the confirm deadline. Reads
 * only happen after the reply went out, at the next hook, ~12s and the deadline.
 */
export class OrchestrationHookDeliveryConfirm {
  private readonly groups = new Map<number, HookGroup>()

  constructor(private readonly deps: OrchestrationHookDeliveryConfirmDeps) {}

  track(
    token: number,
    ids: readonly string[],
    paneKey: string,
    sentAt: number,
    handOff: HookHandOff & { transcriptPath: string }
  ): void {
    const group: HookGroup = {
      token,
      ids,
      paneKey,
      sentAt,
      hookEventName: handOff.hookEventName,
      toolUseId: handOff.toolUseId,
      transcriptPath: handOff.transcriptPath,
      // Why: started here but awaited only after the hook reply returned, so the reply never waits on disk.
      offset: this.deps.transcript.size(handOff.transcriptPath).catch(() => null),
      nextHookChecked: false,
      timers: [],
      chain: Promise.resolve()
    }
    this.groups.set(token, group)
    group.timers.push(
      this.deps.setTimer(() => this.enqueue(group, false), HOOK_DELIVERY_RECHECK_MS),
      this.deps.setTimer(() => this.enqueue(group, true), this.deps.confirmTimeoutMs)
    )
    void group.offset.then((offset) => {
      if (offset === null) {
        this.enqueue(group, false)
      }
    })
  }

  /** Any later Claude hook in the pane: the hand-off's hook has finished by now, so look once. */
  observeHook(paneKey: string): void {
    for (const group of this.groups.values()) {
      if (group.paneKey === paneKey && !group.nextHookChecked) {
        group.nextHookChecked = true
        this.enqueue(group, false)
      }
    }
  }

  dispose(): void {
    for (const group of this.groups.values()) {
      this.clearTimers(group)
    }
    this.groups.clear()
  }

  private enqueue(group: HookGroup, final: boolean): void {
    group.chain = group.chain
      .then(() => this.check(group, final))
      .catch((err) => console.error('[orchestration] hook delivery check failed', err))
  }

  private async check(group: HookGroup, final: boolean): Promise<void> {
    const { owner } = this.deps
    if (!this.groups.has(group.token)) {
      return
    }
    const consumed = owner.pendingIds(group.token, group.ids).filter(owner.isConsumed)
    owner.confirm(consumed)
    if (owner.pendingIds(group.token, group.ids).length === 0) {
      this.finish(group)
      return
    }
    const records = await this.readRecords(group)
    const pending = owner.pendingIds(group.token, group.ids)
    if (records === null) {
      // Why (59 §3.1): with no evidence to wait for, an endless resend would cost more than this rare loss.
      console.warn(
        '[orchestration] cannot read the transcript; marking hook-delivered messages delivered',
        {
          paneKey: group.paneKey,
          messageIds: pending
        }
      )
      this.finish(group)
      owner.confirm(pending)
      return
    }
    const seen = pending.filter((id) =>
      records.some((record) => record.kind === 'context' && record.text.includes(id))
    )
    owner.confirm(seen)
    const remaining = pending.filter((id) => !seen.includes(id))
    if (remaining.length === 0) {
      this.finish(group)
      return
    }
    if (final || this.wasCancelled(group, records)) {
      this.finish(group)
      owner.revert(group.token, remaining)
    }
  }

  private async readRecords(group: HookGroup): Promise<TranscriptDeliveryRecord[] | null> {
    const offset = await group.offset
    if (offset === null) {
      return null
    }
    try {
      return await this.deps.transcript.readRecordsFrom(group.transcriptPath, offset)
    } catch {
      return null
    }
  }

  private wasCancelled(group: HookGroup, records: readonly TranscriptDeliveryRecord[]): boolean {
    return records.some((record) => {
      if (record.kind !== 'cancelled' || record.hookEvent !== group.hookEventName) {
        return false
      }
      if (group.toolUseId && record.toolUseId) {
        return record.toolUseId === group.toolUseId
      }
      // Why: UserPromptSubmit has no tool use id to match, so only a cancellation after the hand-off counts.
      return record.at !== null && record.at >= group.sentAt - CLOCK_SLACK_MS
    })
  }

  private finish(group: HookGroup): void {
    this.clearTimers(group)
    this.groups.delete(group.token)
  }

  private clearTimers(group: HookGroup): void {
    for (const timer of group.timers) {
      this.deps.clearTimer(timer)
    }
    group.timers = []
  }
}
