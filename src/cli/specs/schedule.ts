import type { CommandSpec } from '../args'
import { GLOBAL_FLAGS } from '../args'

const WORK_DEFAULT_NOTE =
  'Without --work, reads ORCA_PROJECT_GROUP_ID (set on Work document-folder terminals), so a PM files items under its own Work by default.'

export const SCHEDULE_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['schedule', 'list'],
    summary:
      'List schedule items — dated to-dos (meetings, reply-by deadlines) that need no worktree',
    usage:
      'orca schedule list [--work <groupId>] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--open] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'work', 'from', 'to', 'open'],
    notes: [
      WORK_DEFAULT_NOTE,
      'Each item carries state: done | overdue | today | upcoming. --open hides done items.',
      'Text rows: `[ ]` open, `[!]` overdue, `[x]` done, then date, optional HH:mm, title, Work name, id.'
    ],
    examples: [
      'orca schedule list --open',
      'orca schedule list --from 2026-09-01 --to 2026-09-30 --json'
    ]
  },
  {
    path: ['schedule', 'add'],
    summary: 'File a schedule item on a date, optionally at a time and under a Work',
    usage:
      'orca schedule add --title <text> --date YYYY-MM-DD [--time HH:mm] [--work <groupId>] [--note <text>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'title', 'date', 'time', 'work', 'note'],
    notes: [
      WORK_DEFAULT_NOTE,
      'Dates are calendar dates, times are the local wall clock; neither carries a timezone.',
      'Items filed under a Work appear in `orca work show` under Items so the PM plans around them.'
    ],
    examples: [
      'orca schedule add --title "Reply to vendor" --date 2026-09-05 --time 14:00',
      'orca schedule add --title "Release freeze" --date 2026-09-12 --work <groupId> --json'
    ]
  },
  {
    path: ['schedule', 'done'],
    summary: 'Mark a schedule item done',
    usage: 'orca schedule done --id <scheduleItemId> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id'],
    examples: ['orca schedule done --id <scheduleItemId>']
  },
  {
    path: ['schedule', 'reopen'],
    summary: 'Reopen a schedule item that was marked done',
    usage: 'orca schedule reopen --id <scheduleItemId> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id'],
    examples: ['orca schedule reopen --id <scheduleItemId>']
  },
  {
    path: ['schedule', 'rm'],
    summary: 'Delete a schedule item',
    usage: 'orca schedule rm --id <scheduleItemId> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id'],
    examples: ['orca schedule rm --id <scheduleItemId>']
  }
]
