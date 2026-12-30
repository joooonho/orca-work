import type { DashboardAgentRow } from '@/components/dashboard/useDashboardData'
import { statusEntryFromHibernatedRecord } from '@/lib/woken-agent-row'
import type { SleepingAgentSessionRecord } from '../../../../shared/agent-session-resume'
import { parsePaneKey } from '../../../../shared/stable-pane-id'
import type { TerminalTab } from '../../../../shared/types'

export type WorktreeAgentPaneNotices = {
  exitedPaneKeys?: Record<string, true>
  heldMessageCountByPaneKey?: Record<string, number>
  hibernatedRecordByPaneKey?: Record<string, SleepingAgentSessionRecord>
}

function tabOfPane(tabs: TerminalTab[], paneKey: string): TerminalTab | undefined {
  return tabs.find((candidate) => candidate.id === parsePaneKey(paneKey)?.tabId)
}

/** Why: the sleeping record is persisted and the status row is not, so after a restart only the record is left. */
function rowFromHibernatedRecord(
  record: SleepingAgentSessionRecord,
  tab: TerminalTab
): DashboardAgentRow {
  return {
    paneKey: record.paneKey,
    entry: statusEntryFromHibernatedRecord(record),
    tab,
    agentType: record.agent,
    rowSource: 'retained',
    state: 'done',
    startedAt: record.updatedAt
  }
}

/** Mark rows whose pane lost its agent, sleeps (54), or holds orchestration mail (53). */
export function applyPaneNotices(
  rows: DashboardAgentRow[],
  tabs: TerminalTab[],
  notices: WorktreeAgentPaneNotices | undefined,
  now: number
): DashboardAgentRow[] {
  const exited = notices?.exitedPaneKeys ?? {}
  const held = notices?.heldMessageCountByPaneKey ?? {}
  const hibernated = notices?.hibernatedRecordByPaneKey ?? {}
  if (
    Object.keys(exited).length === 0 &&
    Object.keys(held).length === 0 &&
    Object.keys(hibernated).length === 0
  ) {
    return rows
  }
  const statusPaneKeys = new Set(rows.map((row) => row.paneKey))
  const sleepingOnlyRows = Object.values(hibernated).flatMap((record) => {
    const tab = statusPaneKeys.has(record.paneKey) ? undefined : tabOfPane(tabs, record.paneKey)
    return tab ? [rowFromHibernatedRecord(record, tab)] : []
  })
  const annotated = [...rows, ...sleepingOnlyRows].map((row) => {
    if (row.rowSource === 'subagent') {
      return row
    }
    // Why: a working hook row is fresher evidence than a shell read taken before the agent started.
    const agentExited = exited[row.paneKey] === true && row.state !== 'working'
    const heldMessageCount = held[row.paneKey] ?? 0
    const record = hibernated[row.paneKey]
    // Why: anything the pane reported after it was put to sleep proves the record is a leftover.
    const agentSleeping =
      !agentExited &&
      row.state === 'done' &&
      record !== undefined &&
      row.entry.updatedAt <= record.updatedAt
    if (!agentExited && !agentSleeping && heldMessageCount === 0) {
      return row
    }
    return {
      ...row,
      ...(agentExited ? { agentExited: true } : {}),
      ...(agentSleeping ? { agentSleeping: true } : {}),
      ...(heldMessageCount > 0 ? { heldMessageCount } : {})
    }
  })
  const rowPaneKeys = new Set(annotated.map((row) => row.paneKey))
  for (const [paneKey, count] of Object.entries(held)) {
    const tab = rowPaneKeys.has(paneKey) ? undefined : tabOfPane(tabs, paneKey)
    if (!tab || count <= 0) {
      continue
    }
    // Why: held mail must stay visible even when the pane kept no status row to hang it on.
    const agentType = tab.launchAgent ?? 'claude'
    // Why: a stable clock keeps the row's sort slot and age label from moving on every rebuild.
    const since = tab.createdAt > 0 ? tab.createdAt : now
    annotated.push({
      paneKey,
      entry: {
        state: 'done',
        prompt: '',
        updatedAt: since,
        stateStartedAt: since,
        paneKey,
        agentType,
        stateHistory: []
      },
      tab,
      agentType,
      rowSource: 'live',
      state: 'done',
      startedAt: since,
      ...(exited[paneKey] === true ? { agentExited: true } : {}),
      heldMessageCount: count
    })
  }
  return annotated
}
