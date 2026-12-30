import { recordRendererCrashBreadcrumb } from '@/lib/crash-breadcrumb-recorder'
import { parseWorkspaceKey } from '../../../../shared/workspace-scope'

/**
 * Diagnostic timeline of one terminal reveal (tab switch or workspace return).
 *
 * Why: reveal flicker can come from WebGL reattach, shared atlas resets, or the
 * hidden-output snapshot replay, and only the order and gaps between those steps
 * tell them apart. Steps collect in memory and leave as ONE breadcrumb per
 * transition, so the trace is cheap enough to stay on in daily use.
 */
export const TERMINAL_REVEAL_TRACE_BREADCRUMB = 'terminal_reveal_trace'

// Why: the replay guard can take seconds to release a wedged restore; keep the window open past it.
const TRACE_WINDOW_MS = 8000
// Why: a runaway step loop must not grow one breadcrumb without bound.
const MAX_STEPS_PER_TRACE = 80

export type TerminalRevealTraceStart = {
  worktreeId: string
  tabId: string
  mode: 'light-tab' | 'heavy'
  firstResume: boolean
  wasVisible: boolean
  terminals: readonly { paneId: number; terminal: object }[]
}

type ActiveTrace = {
  id: string
  startedAt: number
  data: Record<string, string | number | boolean>
  stepCount: number
}

type Clock = { now: () => number; wallNow: () => number }

const defaultClock: Clock = {
  now: () => globalThis.performance?.now() ?? Date.now(),
  wallNow: () => Date.now()
}

let clock: Clock = defaultClock
let traceCounter = 0
const openTraces = new Set<ActiveTrace>()
const traceByTerminal = new WeakMap<object, { trace: ActiveTrace; paneId: number }>()

function addStep(trace: ActiveTrace, name: string): void {
  if (trace.stepCount >= MAX_STEPS_PER_TRACE) {
    return
  }
  // Why: bursts and retries repeat a step; number the repeats instead of dropping them.
  let key = `${name}_ms`
  for (let repeat = 2; key in trace.data; repeat++) {
    key = `${name}_${repeat}_ms`
  }
  trace.stepCount += 1
  trace.data[key] = Math.round(clock.now() - trace.startedAt)
}

function flushTrace(trace: ActiveTrace): void {
  if (!openTraces.delete(trace)) {
    return
  }
  recordRendererCrashBreadcrumb(TERMINAL_REVEAL_TRACE_BREADCRUMB, trace.data)
}

export function beginTerminalRevealTrace(start: TerminalRevealTraceStart): void {
  traceCounter += 1
  const id = `rv-${clock.wallNow().toString(36)}-${traceCounter}`
  const trace: ActiveTrace = {
    id,
    startedAt: clock.now(),
    stepCount: 0,
    data: {
      transition_id: id,
      wall_start: clock.wallNow(),
      workspace_id: start.worktreeId,
      workspace_kind:
        parseWorkspaceKey(start.worktreeId)?.type === 'folder' ? 'folder' : 'worktree',
      tab_id: start.tabId,
      mode: start.mode,
      first_resume: start.firstResume,
      was_visible: start.wasVisible,
      panes: start.terminals.map((entry) => entry.paneId).join(','),
      visible_ms: 0
    }
  }
  openTraces.add(trace)
  for (const { paneId, terminal } of start.terminals) {
    traceByTerminal.set(terminal, { trace, paneId })
  }
  setTimeout(() => flushTrace(trace), TRACE_WINDOW_MS)
}

/** Records a step on the transition that revealed this terminal, if one is still open. */
export function markTerminalRevealStep(terminal: object, step: string): void {
  const entry = traceByTerminal.get(terminal)
  if (!entry || !openTraces.has(entry.trace)) {
    return
  }
  addStep(entry.trace, `p${entry.paneId}_${step}`)
}

/** Records a registry-wide step (e.g. a shared atlas reset) on every open transition. */
export function markTerminalRevealGlobalStep(step: string): void {
  for (const trace of openTraces) {
    addStep(trace, step)
  }
}

export function setTerminalRevealTraceClockForTests(next: Clock | null): void {
  clock = next ?? defaultClock
}

export function flushTerminalRevealTracesForTests(): void {
  for (const trace of Array.from(openTraces)) {
    flushTrace(trace)
  }
}
