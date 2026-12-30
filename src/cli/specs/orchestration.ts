import type { CommandSpec } from '../args'
import { GLOBAL_FLAGS } from '../args'

export const ORCHESTRATION_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['orchestration', 'send'],
    summary: 'Send an inter-agent message',
    usage:
      'orca orchestration send --to <handle> --subject <text> [--from <handle>] [--body <text>] [--type <type>] [--priority <level>] [--thread-id <id>] [--payload <json>] [--task-id <id>] [--dispatch-id <id>] [--files-modified <csv>] [--report-path <path>] [--phase <text>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'to',
      'from',
      'subject',
      'body',
      'type',
      'priority',
      'thread-id',
      'payload',
      'task-id',
      'dispatch-id',
      'files-modified',
      'report-path',
      'phase'
    ],
    notes: [
      'On Windows PowerShell, quote group addresses such as --to "@all" or --to "@worktree:<id>".',
      'worker_done and heartbeat must target a concrete coordinator terminal handle; use status for broadcast updates.',
      'A worker_done with the active task/dispatch IDs completes that task only from the dispatched pane. When stable pane identity is unavailable, the sender handle must exactly match the dispatch assignee; injected preambles include the correct --from value.',
      'Prefer --task-id/--dispatch-id/etc. over raw --payload JSON in worker commands; PowerShell strips JSON quotes easily.'
    ]
  },
  {
    path: ['orchestration', 'check'],
    summary: 'Check messages for a terminal',
    usage:
      'orca orchestration check [--terminal <handle>] [--unread | --peek | --all] [--types <type,...>] [--inject] [--wait] [--timeout-ms <n>] [--json]\n' +
      '  --unread (default): return only unread messages and mark them read.\n' +
      '  --peek: return only unread messages without marking them read.\n' +
      '  --all: return every message for the handle; does not mark read.\n' +
      '  --wait: block until a matching message arrives or --timeout-ms expires.\n' +
      '          Emits JSON keepalive lines to stderr every 15s so the caller can\n' +
      '          tell the process is alive. `_keepalive` is unrelated to heartbeat\n' +
      '          messages; `_heartbeat` remains as a deprecated compatibility alias.\n' +
      '          Filter with `jq "select(._keepalive|not)"` when merging streams.',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'terminal',
      'unread',
      'peek',
      'all',
      'types',
      'inject',
      'wait',
      'timeout-ms'
    ],
    notes: [
      'On Windows PowerShell, quote comma-separated type filters, e.g. --types "worker_done,escalation".'
    ]
  },
  {
    path: ['orchestration', 'reply'],
    summary: 'Reply to a message',
    usage: 'orca orchestration reply --id <msg_id> --body <text> [--from <handle>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id', 'body', 'from']
  },
  {
    path: ['orchestration', 'inbox'],
    summary: 'Show messages across (or for) recipients',
    usage: 'orca orchestration inbox [--limit <n>] [--terminal <handle>] [--full] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'limit', 'terminal', 'full']
  },
  {
    path: ['orchestration', 'task-create'],
    summary: 'Create an orchestration task',
    usage:
      'orca orchestration task-create --spec <text> [--task-title <text>] [--display-name <text>] [--deps <json_array>] [--parent <task_id>] [--from <handle>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'spec', 'task-title', 'display-name', 'deps', 'parent', 'from'],
    notes: [
      '--from names the creating (coordinator) terminal when the caller identity cannot be read from the environment.'
    ]
  },
  {
    path: ['orchestration', 'task-list'],
    summary: 'List orchestration tasks',
    usage: 'orca orchestration task-list [--status <status>] [--ready] [--brief] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'status', 'ready', 'brief'],
    notes: ['--brief collapses whitespace and caps each spec at 160 characters.']
  },
  {
    path: ['orchestration', 'task-update'],
    summary: 'Update a task status or note its progress',
    usage:
      'orca orchestration task-update --id <task_id> [--status <status>] [--result <json>] [--note <text>] [--from <handle>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id', 'status', 'result', 'note', 'from'],
    notes: [
      'Valid --status values: pending, ready, dispatched, completed, failed, blocked.',
      '--note (up to 500 characters) records where an open dispatch stands without waking anyone; only its worker or coordinator can write it. task-list and worker-read show it.'
    ]
  },
  {
    path: ['orchestration', 'worker-start'],
    summary: "Hand a task to a worktree's worker, starting one if needed",
    usage:
      'orca orchestration worker-start --worktree <selector> (--task <task_id> | --spec <text> [--task-title <text>]) [--title <terminal title>] [--from <handle>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'worktree', 'task', 'spec', 'task-title', 'title', 'from'],
    notes: [
      'Reuses the connected or sleeping agent of the worktree, or starts Claude there, and returns at once without waiting for it to be ready.',
      'delivery.state "queued" means the task waits for the worker, not that it arrived. via "hook-or-terminal-input" (SSH, WSL and Windows hosts) means Orca may type it once the agent is idle.',
      'worker_busy: the worker still has an open task. Send a follow-up with orchestration send, or close that task with task-update --status completed|failed first.',
      'worker_unidentified: a terminal there may run the worker, but Orca cannot tell (after an app restart, say), so nothing was started. Open the worktree once in the Orca window and try again, or close that terminal.',
      'A worker that is not ready within 180 seconds is reported as an [Orca] escalation (start-blocked or never-ready); only on local macOS and Linux.'
    ]
  },
  {
    path: ['orchestration', 'worker-read'],
    summary: 'Show what a worker has been doing',
    usage:
      'orca orchestration worker-read (--task <task_id> | --dispatch <id> | --terminal <handle>) [--turns <n>] [--max-chars <n>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'task', 'dispatch', 'terminal', 'turns', 'max-chars'],
    notes: [
      'Summarises the last turns of the Claude transcript (default 3 turns, 6000 characters), or the terminal screen when there is none. Never wakes a sleeping worker.'
    ]
  },
  {
    path: ['orchestration', 'dispatch'],
    summary: 'Dispatch a task to a terminal',
    usage:
      'orca orchestration dispatch --task <task_id> --to <handle> [--from <handle>] [--inject] [--dry-run] [--return-preamble] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'task', 'to', 'from', 'inject', 'dry-run', 'return-preamble']
  },
  {
    path: ['orchestration', 'dispatch-show'],
    summary: 'Show dispatch context for a task',
    usage:
      'orca orchestration dispatch-show --task <task_id> [--preamble] [--from <handle>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'task', 'preamble', 'from']
  },
  {
    path: ['orchestration', 'ask'],
    summary: 'Ask the coordinator a question and block until answered',
    usage:
      'orca orchestration ask --to <handle> --question <text> [--options <csv>] [--timeout-ms <n>] [--from <handle>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'to', 'question', 'options', 'timeout-ms', 'from']
  },
  {
    path: ['orchestration', 'permission'],
    summary: "Answer a dispatched worker's held permission prompt",
    usage:
      'orca orchestration permission --dispatch <id> (--allow | --deny --reason <text>) [--request <id>] [--from <handle>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'dispatch', 'allow', 'deny', 'reason', 'request', 'from'],
    notes: [
      "Only the dispatch's coordinator can answer. The prompt also shows on the worker's screen; the first answer wins and covers that one prompt only.",
      'Exits 1 unless the answer was applied: already-resolved (the human answered first), expired (the hold ended) or no-request.'
    ]
  },
  {
    path: ['orchestration', 'run'],
    summary: 'Start the coordinator loop',
    usage:
      'orca orchestration run --spec <text> [--from <handle>] [--poll-interval-ms <n>] [--max-concurrent <n>] [--worktree <selector>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'spec',
      'from',
      'poll-interval-ms',
      'max-concurrent',
      'worktree'
    ]
  },
  {
    path: ['orchestration', 'run-stop'],
    summary: 'Stop the active coordinator run',
    usage: 'orca orchestration run-stop [--json]',
    allowedFlags: [...GLOBAL_FLAGS]
  },
  {
    path: ['orchestration', 'gate-create'],
    summary: 'Create a decision gate blocking a task',
    usage:
      'orca orchestration gate-create --task <task_id> --question <text> [--options <json_array>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'task', 'question', 'options']
  },
  {
    path: ['orchestration', 'gate-resolve'],
    summary: 'Resolve a pending decision gate',
    usage: 'orca orchestration gate-resolve --id <gate_id> --resolution <text> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id', 'resolution']
  },
  {
    path: ['orchestration', 'gate-list'],
    summary: 'List decision gates',
    usage: 'orca orchestration gate-list [--task <task_id>] [--status <status>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'task', 'status']
  },
  {
    path: ['orchestration', 'reset'],
    summary: 'Reset orchestration state (one scope; bare command resets all)',
    usage: 'orca orchestration reset [--all | --tasks | --messages] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'all', 'tasks', 'messages']
  }
]
