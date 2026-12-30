import type { CommandSpec } from '../args'
import { GLOBAL_FLAGS } from '../args'

const DESKTOP_ONLY_NOTE =
  'Intake runs only in the desktop app: the connector keeps its credentials in the local keychain, so a remote runtime reports it unavailable.'

export const INTAKE_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['intake', 'status'],
    summary:
      'Show the intake connector, its session, candidate counts, the running round, and the last round',
    usage: 'orca intake status [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: [
      DESKTOP_ONLY_NOTE,
      'Asks the connector for its session state when a path is configured, giving up after 25 s as unknown.',
      'While a round is running the session is not checked, since the connector runs one command at a time.'
    ],
    examples: ['orca intake status', 'orca intake status --json']
  },
  {
    path: ['intake', 'config'],
    summary: 'Show or change the connector path and the document-folder rule for new Works',
    usage:
      'orca intake config [--connector-path <path>] [--base-folder <dir>] [--sub-path-format <fmt>] [--week-start <0-6>] [--undated-item review|exclude] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'connector-path',
      'base-folder',
      'sub-path-format',
      'week-start',
      'undated-item'
    ],
    notes: [
      'Paths must be absolute or start with ~. Neither has a default.',
      'The sub-path format is split on / and must contain {title}; tokens: {yyyy} {yy} {M} {MM} {week} {title}.',
      '--week-start is 0 (Sunday) to 6 (Saturday); the default 4 starts weeks on Thursday.',
      'With no flags, prints the current settings.'
    ],
    examples: [
      'orca intake config --connector-path ~/bin/portal-connector',
      'orca intake config --base-folder "~/vault/Acme 3.0 이슈" --json'
    ]
  },
  {
    path: ['intake', 'rounds'],
    summary: 'List recent intake rounds, newest first, with the running round on top',
    usage: 'orca intake rounds [--limit <n>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'limit'],
    examples: ['orca intake rounds --limit 5']
  },
  {
    path: ['intake', 'list'],
    summary: 'List intake candidates (pending by default)',
    usage:
      'orca intake list [--state pending|registered|attached|dismissed|reverted|excluded|all] [--round <roundId>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'state', 'round'],
    notes: [
      'Each row shows why it needs review: duplicate, group-room, mailbox, ungrounded-date, low-confidence.'
    ],
    examples: ['orca intake list', 'orca intake list --state all --json']
  },
  {
    path: ['intake', 'run-now'],
    summary: 'Start a round now: pull from the connector and store every candidate for review',
    usage: 'orca intake run-now [--source messenger|mail] [--wait [--timeout-ms <ms>]] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'source', 'wait', 'timeout-ms'],
    notes: [
      DESKTOP_ONLY_NOTE,
      'Returns the round id as soon as the round starts; the round keeps running in the app. A pull can take a few minutes.',
      '--source messenger reads only messenger rooms, --source mail only the mailbox; without it the round reads both. The other source keeps its place for a later round.',
      'When a round is already running, whatever its source, no new round starts; the running round id is returned instead.',
      '--wait polls until the round finishes and prints its result. If --timeout-ms (default 660000) runs out first, it prints the still-running round id and exits 1.',
      'Every candidate waits for `orca intake accept`; nothing is registered automatically yet.',
      'The connector is acked only after the candidates are saved.'
    ],
    examples: [
      'orca intake run-now',
      'orca intake run-now --source mail',
      'orca intake run-now --wait --timeout-ms 300000'
    ]
  },
  {
    path: ['intake', 'accept'],
    summary:
      'Register a candidate as a new Work, a schedule item, or an original on an existing Work',
    usage:
      'orca intake accept --id <candidateId> [--as work|item|attach] [--work <groupId>] [--title <text>] [--date YYYY-MM-DD] [--time HH:mm] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id', 'as', 'work', 'title', 'date', 'time'],
    notes: [
      'A new Work starts pending, with a document folder made by the folder rule that holds 원문.md and the PM guide CLAUDE.md.',
      '--as attach adds the original to --work (default: the Work the candidate duplicates).',
      'An item from the same batch as a registered Work is filed under that Work unless --work says otherwise.'
    ],
    examples: [
      'orca intake accept --id "messenger:direct-2291:88213-88215"',
      'orca intake accept --id "mail:mailbox-Inbox:31894#item0" --date 2026-10-05'
    ]
  },
  {
    path: ['intake', 'dismiss'],
    summary: 'Dismiss a candidate; its evidence is not judged again',
    usage: 'orca intake dismiss --id <candidateId> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id'],
    examples: ['orca intake dismiss --id "messenger:group-12:90001"']
  },
  {
    path: ['intake', 'sources'],
    summary: 'List the connector rooms and mailbox, each with its newest intake judgement',
    usage: 'orca intake sources [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: [
      DESKTOP_ONLY_NOTE,
      'Never advances the watermark. Answers busy at once while a round or another connector command runs.'
    ],
    examples: ['orca intake sources', 'orca intake sources --json']
  },
  {
    path: ['intake', 'read'],
    summary: 'Show the messages or mails after the watermark in one room, without advancing it',
    usage: 'orca intake read --room <ref> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'room'],
    notes: [
      DESKTOP_ONLY_NOTE,
      'The room ref comes from `orca intake sources` (direct-2291, group-12, mailbox-Inbox).',
      'Answers busy at once while a round or another connector command runs.'
    ],
    examples: ['orca intake read --room direct-2291']
  },
  {
    path: ['intake', 'revert'],
    summary: 'Undo a registration or detach an attached original',
    usage: 'orca intake revert (--id <candidateId> | --round <roundId>) [--force] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id', 'round', 'force'],
    destructive: true,
    notes: [
      'Deletes only files intake wrote; a folder with anything else in it is kept.',
      'A CLAUDE.md someone changed after the accept is kept and listed.',
      'A Work whose status changed, that has projects, or whose document folder has open terminals needs --force.',
      'A detached original goes back to pending; a reverted registration can be accepted again.'
    ],
    examples: ['orca intake revert --id "messenger:direct-2291:88213-88215"']
  }
]
