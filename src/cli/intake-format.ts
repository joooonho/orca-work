import type {
  IntakeCandidate,
  IntakeCandidateState,
  IntakeRound,
  IntakeRoundLookup,
  IntakeRoundSource,
  IntakeRunningRound,
  IntakeRunNowResult,
  IntakeSettings
} from '../shared/intake-types'
import type {
  IntakeConnectorCallResult,
  IntakeReadView,
  IntakeSourcesView
} from '../shared/intake-hub-types'
import type { ProjectGroup, ScheduleItem } from '../shared/types'

type ConnectorOutcome =
  | {
      ok: true
      value: {
        state: string
        account?: string | null
        error?: { kind: string; message: string }
      }
    }
  | { ok: false; errorKind: string; message: string }

export type IntakeStatus =
  | { available: false; reason: string }
  | {
      available: true
      settings: IntakeSettings
      runningRound: IntakeRunningRound | null
      lastRound: IntakeRound | null
      counts: Record<IntakeCandidateState, number>
      probe?: 'ran' | 'skipped-round-running' | 'not-requested' | 'not-configured'
      connector: ConnectorOutcome | null
    }

function localTime(epochMs: number): string {
  const date = new Date(epochMs)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Only a round limited to one source says so; a round without one read both. */
function scopeOf(source: IntakeRoundSource): string {
  return `${source} only`
}

export function formatIntakeRound(round: IntakeRound): string {
  const parts = [
    localTime(round.startedAt),
    round.outcome,
    ...(round.source ? [scopeOf(round.source)] : []),
    `exit ${round.exitCode ?? '-'}`,
    round.acked ? 'acked' : 'not acked',
    `read ${round.read.rooms} rooms/${round.read.mails} mails`,
    `candidates ${round.counts.candidates} · excluded ${round.counts.excluded} · pending ${round.counts.pending}`,
    ...(round.costUsd !== undefined ? [`$${round.costUsd.toFixed(3)}`] : []),
    `id:${round.id}`
  ]
  const errors = (round.errors ?? []).map(
    (error) =>
      `    ! ${error.kind ?? 'error'}${error.roomLabel ? ` (${error.roomLabel})` : ''}: ${error.message}`
  )
  return [parts.join('  '), ...errors].join('\n')
}

export function formatRunningRound(running: IntakeRunningRound): string {
  return [
    localTime(running.startedAt),
    'running',
    running.trigger,
    ...(running.source ? [scopeOf(running.source)] : []),
    `id:${running.id}`
  ].join('  ')
}

export function formatRunStart(run: IntakeRunNowResult): string {
  const scope = run.source ? ` (${scopeOf(run.source)})` : ''
  return run.alreadyRunning
    ? `A round${scope} is already running since ${localTime(run.startedAt)}; not starting another.  id:${run.id}`
    : `Started round${scope} id:${run.id}. It runs in the app; see it with \`orca intake rounds\`.`
}

export function formatIntakeCandidate(candidate: IntakeCandidate): string {
  const due = candidate.due
    ? `due ${candidate.due.date}${candidate.due.time ? ` ${candidate.due.time}` : ''}`
    : 'no date'
  const who = [candidate.origin.sender, candidate.origin.roomLabel].filter(Boolean).join(' · ')
  const why =
    candidate.state === 'excluded'
      ? `excluded: ${candidate.excludedReason ?? 'unknown'}`
      : candidate.reviewReasons.length > 0
        ? `review: ${candidate.reviewReasons.join(', ')}`
        : ''
  const duplicate = candidate.duplicateOf
    ? `dup of ${candidate.duplicateOf.kind} "${candidate.duplicateOf.title}" (${candidate.duplicateOf.basis})`
    : ''
  return [
    `[${candidate.state}] ${candidate.kind}`,
    due,
    candidate.title || '(no title)',
    `${who} (${candidate.origin.roomKind})`,
    why,
    duplicate,
    `id:${candidate.id}`
  ]
    .filter(Boolean)
    .join('  ')
}

export function formatSettings(settings: IntakeSettings): string {
  const rule = settings.folderRule
  return [
    `Connector: ${settings.connectorPath ?? '(not configured)'} [${settings.connectorId}]`,
    `Document folders: ${rule.baseFolder ?? '(base folder not configured)'}/${rule.subPathFormat} (weeks start on day ${rule.weekStartDay})`,
    `Undated items: ${settings.undatedItem}`
  ].join('\n')
}

function formatSession(connector: ConnectorOutcome | null): string {
  if (!connector) {
    return ''
  }
  if (!connector.ok) {
    return `Session: ${connector.errorKind}: ${connector.message}`
  }
  const { state, account, error } = connector.value
  return `Session: ${state}${account ? ` as ${account}` : ''}${error ? ` (${error.kind}: ${error.message})` : ''}`
}

export function formatStatus(status: IntakeStatus): string {
  if (!status.available) {
    return `Intake: unavailable (${status.reason})`
  }
  const connector =
    status.probe === 'skipped-round-running'
      ? 'Session: not checked, because a round is running and the connector runs one command at a time'
      : formatSession(status.connector)
  const counts = Object.entries(status.counts)
    .map(([state, count]) => `${count} ${state}`)
    .join(' · ')
  return [
    `Intake: available${status.runningRound ? ` (round running since ${localTime(status.runningRound.startedAt)}  id:${status.runningRound.id})` : ''}`,
    formatSettings(status.settings),
    connector,
    `Candidates: ${counts}`,
    `Last round: ${status.lastRound ? formatIntakeRound(status.lastRound) : '(none yet)'}`
  ]
    .filter(Boolean)
    .join('\n')
}

export type AcceptResult = {
  candidate: IntakeCandidate
  work?: ProjectGroup
  item?: ScheduleItem
  folderPath?: string
}

export function formatAccept(result: AcceptResult): string {
  const { candidate } = result
  if (candidate.state === 'attached') {
    return `attached ${candidate.id} to Work "${result.work?.name}" (${result.work?.id})`
  }
  if (result.item) {
    return `registered item "${result.item.title}" on ${result.item.date}${result.item.time ? ` ${result.item.time}` : ''} (${result.item.id})`
  }
  return `registered Work "${result.work?.name}" (${result.work?.id}), pending${result.folderPath ? `\nfolder: ${result.folderPath}` : ''}`
}

export type RevertResult = {
  candidate: IntakeCandidate
  deletedFiles: string[]
  keptEditedFiles?: string[]
  keptFolder?: string
  returnedToReview: string[]
}

export function formatRevert(result: RevertResult): string {
  return [
    `${result.candidate.state === 'pending' ? 'detached' : 'reverted'} ${result.candidate.id}`,
    ...result.deletedFiles.map((file) => `deleted ${file}`),
    ...(result.keptEditedFiles ?? []).map((file) => `kept ${file} (changed after the accept)`),
    ...(result.keptFolder ? [`kept folder ${result.keptFolder} (it holds other files)`] : []),
    ...result.returnedToReview.map((id) => `back to review: ${id}`)
  ].join('\n')
}

export type RunNowWaitResult = { run: IntakeRunNowResult } & IntakeRoundLookup

export function formatRunNowWait(value: RunNowWaitResult, timeoutMs: number): string {
  if (value.state === 'finished') {
    return formatIntakeRound(value.round)
  }
  return `Round still running after ${Math.round(timeoutMs / 1000)} s; it keeps going in the app. Check it with \`orca intake rounds\`.  id:${value.running.id}`
}

function formatCallFailure(failure: {
  reason: string
  errorKind: string
  message: string
}): string {
  return `${failure.reason} (${failure.errorKind}): ${failure.message}`
}

export function formatSources(result: IntakeConnectorCallResult<IntakeSourcesView>): string {
  if (!result.ok) {
    return formatCallFailure(result)
  }
  const rows = result.sources.map((source) => {
    const judged = source.latest
      ? `${source.latest.state}${source.latest.excludedReason ? `:${source.latest.excludedReason}` : ''} "${source.latest.title}"`
      : '-'
    return `${source.hasNew ? '*' : ' '} ${source.ref}  ${source.label} (${source.kind})  pending ${source.counts.pending} · registered ${source.counts.registered} · excluded ${source.counts.excluded}  latest ${judged}`
  })
  const errors = result.errors.map((error) => `! ${error.source} ${error.kind}: ${error.message}`)
  return [...rows, ...errors].join('\n') || '(no sources)'
}

export function formatRead(result: IntakeConnectorCallResult<IntakeReadView>): string {
  if (!result.ok) {
    return formatCallFailure(result)
  }
  const header = `${result.room.label} (${result.room.ref}) since ${result.since ?? 'the last 7 days'}`
  const bundles = result.bundles.flatMap((bundle) => [
    `${bundle.at ?? '-'}  ${bundle.sender}`,
    ...bundle.texts.map((text, index) => `  [${bundle.refs[index]}] ${text}`)
  ])
  const mails = result.mails.map(
    (mail) => `[${mail.ref}] ${mail.at ?? '-'}  ${mail.sender}  ${mail.subject}`
  )
  return [header, ...bundles, ...mails].join('\n')
}
