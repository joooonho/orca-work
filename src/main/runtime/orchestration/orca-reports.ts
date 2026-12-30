import type { OrchestrationDb } from './db'
import type { MessagePriority, MessageRow } from './types'
import type { ClaudeStartupDialog } from './claude-startup-dialog'
import { WORKER_START_TIMEOUT_MS } from './worker-start-watch'
import type { WorkerReport, WorkerReportKind } from './worker-report'

/** `from_handle` of every message Orca files on its own (59 D2); no terminal has this handle. */
export const ORCA_REPORT_SENDER = 'orca'

const LAST_WORDS_MAX_CHARS = 600
const TOOL_INPUT_MAX_CHARS = 300
// Why: in-memory guard against a burst before the row is written; the DB check covers restarts.
const MAX_REMEMBERED_KEYS = 2_000

export type OrcaReportPayload = {
  key: string
  kind: WorkerReportKind
  dispatchId: string
  taskId: string
  worker: string
  turnKey: string
  error?: string
  resetsAt?: string
  toolName?: string
  toolUseId?: string
  permissionRequestId?: string
  permissionExpiresAt?: string
  exitCode?: number
  startupDialog?: ClaudeStartupDialog
}

export type OrcaReportStore = Pick<
  OrchestrationDb,
  'getDispatchContextById' | 'getTask' | 'hasOrcaReport' | 'insertMessage'
>

export type OrcaReportsDeps = {
  getStore: () => OrcaReportStore | null
  /** Hands the new message to the coordinator now (hook reply, wake, check --wait). */
  wake: (coordinatorHandle: string) => void
  /** The worker's tab title, for the coordinator to recognise it. */
  describeWorker?: (workerHandle: string) => string | null
  /** The CLI name the coordinator's terminal uses (`orca`, `orca-dev`, …). */
  cliCommand?: (coordinatorHandle: string) => string
  log?: (message: string) => void
}

const STARTUP_DIALOG_NAMES: Record<ClaudeStartupDialog, string> = {
  trust: '폴더 신뢰 확인',
  'startup-menu': '시작 설정 확인'
}

const SUBJECTS: Record<WorkerReportKind, (report: WorkerReport) => string> = {
  errored: (report) => `[Orca] 작업자가 오류로 멈춤: ${report.error ?? 'unknown'}`,
  'finished-silent': () => '[Orca] 작업자가 보고 없이 턴을 끝냄',
  'waiting-human': (report) =>
    `[Orca] 작업자가 사람 응답을 기다림${report.toolName ? `: ${report.toolName}` : ''}`,
  'start-blocked': (report) =>
    `[Orca] 작업자가 시작 창에서 막힘: ${STARTUP_DIALOG_NAMES[report.startupDialog ?? 'startup-menu']}`,
  'never-ready': () => '[Orca] 작업자가 시작되지 않음',
  exited: () => '[Orca] 작업자 종료',
  lost: () => '[Orca] 작업자 사라짐(앱 재시작)'
}

const PRIORITIES: Record<WorkerReportKind, MessagePriority> = {
  errored: 'high',
  'finished-silent': 'normal',
  'waiting-human': 'high',
  'start-blocked': 'high',
  'never-ready': 'high',
  exited: 'high',
  lost: 'high'
}

function tail(text: string, max: number): string {
  return text.length > max ? `…${text.slice(-max)}` : text
}

function head(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function clockTime(ms: number): string {
  return new Date(ms).toTimeString().slice(0, 8)
}

/**
 * Who hears about (and may answer for) a dispatch: its coordinator, else the task's creator.
 * Null when neither is known or it is the worker itself.
 */
export function findDispatchCoordinator(
  store: Pick<OrchestrationDb, 'getDispatchContextById' | 'getTask'>,
  dispatchId: string,
  taskId: string,
  workerHandle: string | null
): string | null {
  const row = store.getDispatchContextById(dispatchId)
  const coordinator = row?.coordinator_handle ?? store.getTask(taskId)?.created_by_terminal_handle
  // Why: a worker that dispatched its own task would only be told about itself.
  return coordinator && coordinator !== workerHandle ? coordinator : null
}

export function orcaReportKey(report: Pick<WorkerReport, 'dispatch' | 'kind' | 'turnKey'>): string {
  return `${report.dispatch.dispatchId}:${report.kind}:${report.turnKey}`
}

/** The `orcaReport` object of an Orca-filed message, or null for any other message. */
export function readOrcaReport(
  message: Pick<MessageRow, 'from_handle' | 'payload'>
): OrcaReportPayload | null {
  if (message.from_handle !== ORCA_REPORT_SENDER || !message.payload) {
    return null
  }
  try {
    const parsed = JSON.parse(message.payload) as { orcaReport?: OrcaReportPayload }
    return parsed.orcaReport && typeof parsed.orcaReport === 'object' ? parsed.orcaReport : null
  } catch {
    return null
  }
}

/** Files worker reports in the coordinator's inbox, each `dispatchId:kind:turn` once. */
export class OrcaReports {
  private readonly filedKeys = new Set<string>()

  constructor(private readonly deps: OrcaReportsDeps) {}

  report(report: WorkerReport): MessageRow | null {
    const store = this.deps.getStore()
    if (!store) {
      return null
    }
    const key = orcaReportKey(report)
    if (this.filedKeys.has(key) || store.hasOrcaReport(key)) {
      return null
    }
    const coordinator = this.findCoordinator(store, report)
    if (!coordinator) {
      this.deps.log?.(
        `[orca-reports] no coordinator for ${report.dispatch.dispatchId}; ${report.kind} not reported`
      )
      return null
    }
    const payload: OrcaReportPayload = {
      key,
      kind: report.kind,
      dispatchId: report.dispatch.dispatchId,
      taskId: report.dispatch.taskId,
      worker: report.dispatch.workerHandle,
      turnKey: report.turnKey,
      ...(report.error ? { error: report.error } : {}),
      ...(report.resetsAt ? { resetsAt: report.resetsAt } : {}),
      ...(report.toolName ? { toolName: report.toolName } : {}),
      ...(report.toolUseId ? { toolUseId: report.toolUseId } : {}),
      ...(report.permissionRequestId ? { permissionRequestId: report.permissionRequestId } : {}),
      ...(report.permissionExpiresAt !== undefined
        ? { permissionExpiresAt: new Date(report.permissionExpiresAt).toISOString() }
        : {}),
      ...(report.exitCode !== undefined ? { exitCode: report.exitCode } : {}),
      ...(report.startupDialog ? { startupDialog: report.startupDialog } : {})
    }
    const message = store.insertMessage({
      from: ORCA_REPORT_SENDER,
      to: coordinator,
      subject: SUBJECTS[report.kind](report),
      body: this.buildBody(store, report, coordinator),
      type: 'escalation',
      priority: PRIORITIES[report.kind],
      payload: JSON.stringify({ orcaReport: payload })
    })
    this.remember(key)
    try {
      this.deps.wake(coordinator)
    } catch (err) {
      this.deps.log?.(`[orca-reports] waking ${coordinator} failed: ${String(err)}`)
    }
    return message
  }

  private findCoordinator(store: OrcaReportStore, report: WorkerReport): string | null {
    return findDispatchCoordinator(
      store,
      report.dispatch.dispatchId,
      report.dispatch.taskId,
      report.dispatch.workerHandle
    )
  }

  private buildBody(store: OrcaReportStore, report: WorkerReport, coordinator: string): string {
    const worker = report.dispatch.workerHandle
    const title = this.deps.describeWorker?.(worker)
    const task = store.getTask(report.dispatch.taskId)
    const taskTitle = task?.task_title ?? task?.display_name
    const cli = this.deps.cliCommand?.(coordinator) ?? 'orca'
    const lines = [
      `작업자: ${worker}${title ? ` (탭 "${title}")` : ''}`,
      `task: ${report.dispatch.taskId}${taskTitle ? ` "${taskTitle}"` : ''} · dispatch ${report.dispatch.dispatchId}`
    ]
    if (report.kind === 'errored') {
      lines.push(`오류: ${report.error ?? 'unknown'}`)
      if (report.resetsAt) {
        lines.push(`사용 한도 재설정: ${report.resetsAt}`)
      }
    }
    if (report.kind === 'waiting-human') {
      lines.push(`기다리는 도구: ${report.toolName ?? '알 수 없음'}`)
      if (report.toolInputPreview) {
        lines.push(
          `입력(앞 ${TOOL_INPUT_MAX_CHARS}자): ${head(report.toolInputPreview, TOOL_INPUT_MAX_CHARS)}`
        )
      }
      if (report.permissionRequestId) {
        const until =
          report.permissionExpiresAt !== undefined
            ? ` (${clockTime(report.permissionExpiresAt)} 까지 답할 수 있다. 그 뒤에는 작업자 화면의 창으로만 답한다)`
            : ''
        lines.push(`붙잡은 권한 요청: ${report.permissionRequestId}${until}`)
      }
    }
    if (report.kind === 'start-blocked' || report.kind === 'never-ready') {
      lines.push(
        `${WORKER_START_TIMEOUT_MS / 1000}초 안에 Claude 가 준비되지 않아 지시를 아직 받지 못했다. 준비되면 Orca 가 지시를 넘긴다.`
      )
    }
    if (report.kind === 'exited' && report.exitCode !== undefined) {
      lines.push(`종료 코드: ${report.exitCode}`)
    }
    if (report.lastAssistantMessage) {
      lines.push(
        `마지막 말(끝 ${LAST_WORDS_MAX_CHARS}자):`,
        tail(report.lastAssistantMessage, LAST_WORDS_MAX_CHARS)
      )
    }
    lines.push('', '할 수 있는 일:', ...this.nextSteps(report, cli))
    lines.push('', 'Orca 가 작업자 상태를 보고한 메시지다. 이 메시지에는 답장하지 않는다.')
    return lines.join('\n')
  }

  private nextSteps(report: WorkerReport, cli: string): string[] {
    const worker = report.dispatch.workerHandle
    const send = `- 이어서 시키기: ${cli} orchestration send --to ${worker} --type status --subject "<지시>" --body "<내용>"`
    const read = `- 작업자 보기: ${cli} orchestration worker-read --task ${report.dispatch.taskId}`
    const tellUser = '- 사용자에게 알린다'
    switch (report.kind) {
      case 'errored':
        return report.resetsAt
          ? [`- 사용 한도다. 재설정 시각(${report.resetsAt})을 사용자에게 알린다`, send, read]
          : [send, read, tellUser]
      case 'finished-silent':
        return [send, read, tellUser]
      case 'waiting-human': {
        const tellUserWaiting = `- 사용자에게 알린다: "작업자 ${worker} 가 ${report.toolName ?? '응답'} 을(를) 묻고 기다린다"`
        if (!report.permissionRequestId) {
          return [tellUserWaiting, read]
        }
        const permission = `${cli} orchestration permission --dispatch ${report.dispatch.dispatchId}`
        return [
          ...(report.permissionAnswerMode === 'deny-only' ? [] : [`- 허용: ${permission} --allow`]),
          `- 거부: ${permission} --deny --reason "<이유>"`,
          `${tellUserWaiting} (판단 기준: CLAUDE.md 의 waiting-human 항목. 되돌리기 어렵거나 워크트리 밖·외부로 나가는 동작이면 답하지 않고 알린다)`,
          read
        ]
      }
      case 'start-blocked':
        return [
          `- 사용자에게 알린다: "작업자 ${worker} 의 화면에서 시작 창에 답해 달라". 대신 답하지 않는다`,
          read
        ]
      case 'never-ready':
        return [
          read,
          `- 화면에 Claude 가 떠 있으면 닫지 않는다. 사용자에게 알린다: "작업자 ${worker} 의 화면에 아무 말이나 한 줄 입력해 달라"(그러면 Orca 가 지시를 넘긴다). 대신 입력하지 않는다`,
          `- Claude 가 뜨지 않았을 때만 다시 시작하기: ${cli} terminal close --terminal ${worker} 뒤 ${cli} orchestration worker-start --task ${report.dispatch.taskId} --worktree <selector>`
        ]
      case 'exited':
      case 'lost':
        return [
          `- dispatch 는 failed 로 닫혔다. task 가 ready 로 돌아왔으면(task-list) 다시 맡긴다: ${cli} orchestration worker-start --task ${report.dispatch.taskId} --worktree <selector>`,
          tellUser
        ]
    }
  }

  private remember(key: string): void {
    this.filedKeys.add(key)
    if (this.filedKeys.size > MAX_REMEMBERED_KEYS) {
      const oldest = this.filedKeys.values().next().value
      if (oldest !== undefined) {
        this.filedKeys.delete(oldest)
      }
    }
  }
}
