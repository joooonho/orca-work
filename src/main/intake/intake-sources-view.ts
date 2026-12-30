import type {
  IntakeRoomJudgement,
  IntakeRoomJudgementCounts,
  IntakeSourcesView
} from '../../shared/intake-hub-types'
import type { IntakeCandidate } from '../../shared/intake-types'
import { isConnectorRef } from '../../shared/work-linked-sources'
import type { ConnectorSourcesReport } from './connector-hub-output'

function judgementOf(candidate: IntakeCandidate): IntakeRoomJudgement {
  return {
    candidateId: candidate.id,
    state: candidate.state,
    kind: candidate.kind,
    title: candidate.title,
    reviewReasons: candidate.reviewReasons,
    ...(candidate.excludedReason ? { excludedReason: candidate.excludedReason } : {}),
    sender: candidate.origin.sender,
    ...(candidate.origin.at ? { at: candidate.origin.at } : {}),
    excerpt: candidate.origin.excerpt,
    updatedAt: candidate.updatedAt
  }
}

function emptyCounts(): IntakeRoomJudgementCounts {
  return { pending: 0, registered: 0, excluded: 0 }
}

/** Joins each room the connector lists with what Orca stored from it, so the hub shows why a room did or did not register. */
export function buildIntakeSourcesView(
  report: ConnectorSourcesReport,
  candidates: readonly IntakeCandidate[],
  connectorId: string
): IntakeSourcesView {
  const latest = new Map<string, IntakeCandidate>()
  const counts = new Map<string, IntakeRoomJudgementCounts>()
  for (const candidate of candidates) {
    if (candidate.origin.connectorId !== connectorId) {
      continue
    }
    const room = candidate.origin.roomRef
    const current = latest.get(room)
    // Why `>=`: rows saved in one round share a timestamp; the later stored row is the newer judgement.
    if (!current || candidate.updatedAt >= current.updatedAt) {
      latest.set(room, candidate)
    }
    const roomCounts = counts.get(room) ?? emptyCounts()
    if (candidate.state === 'pending') {
      roomCounts.pending += 1
    } else if (candidate.state === 'registered' || candidate.state === 'attached') {
      roomCounts.registered += 1
    } else if (candidate.state === 'excluded' || candidate.state === 'dismissed') {
      roomCounts.excluded += 1
    }
    counts.set(room, roomCounts)
  }
  return {
    sources: report.sources.map((source) => {
      const row = latest.get(source.ref)
      return {
        ref: source.ref,
        label: source.label,
        kind: source.kind,
        source: source.source,
        hasNew: source.hasNew,
        ...(source.lastRef !== undefined ? { lastRef: source.lastRef } : {}),
        ...(source.fetchKey !== undefined
          ? // Why: a Work passes this key to the connector's argv, so an unsafe value must never reach the form.
            { fetchKey: isConnectorRef(source.fetchKey) ? source.fetchKey : null }
          : {}),
        ...(source.newCount !== undefined ? { newCount: source.newCount } : {}),
        ...(source.unseen !== undefined ? { unseen: source.unseen } : {}),
        ...(source.total !== undefined ? { total: source.total } : {}),
        latest: row ? judgementOf(row) : null,
        counts: counts.get(source.ref) ?? emptyCounts()
      }
    }),
    errors: (report.errors ?? []).map((entry) => ({
      source: entry.source,
      kind: entry.error.kind,
      message: entry.error.message
    })),
    ...(report.complete !== undefined ? { complete: report.complete } : {})
  }
}
