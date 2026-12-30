import type { CommandSpec } from '../args'
import { GLOBAL_FLAGS } from '../args'

export const WORK_LIST_COMMAND_SPEC: CommandSpec = {
  path: ['work', 'list'],
  summary:
    'List Works, newest first: status, schedule, document folder, and member worktree count — check here before `work create`',
  usage: 'orca work list [--name <text>] [--status <status>[,<status>...]] [--json]',
  allowedFlags: [...GLOBAL_FLAGS, 'name', 'status'],
  notes: [
    'Before `orca work create`, run `orca work list --name <name>`. A Work with that name already exists when a row shows it; tell the user instead of creating another one, since the folder rule only renames the folder (" (2)") and the Work name repeats.',
    '--name keeps Works whose name contains the text (case-insensitive). --status keeps the given statuses: pending, in-progress, on-hold, completed (comma-separated for several).',
    'Every status is listed by default, completed Works included, like the Work list screen; the sidebar shows only in-progress ones.',
    'Text rows: [status] name, start → due, member worktree count, document folder, id. The document folder is the earliest one still in use; "[archived]" marks a Work whose folders are all archived. --json also returns every document folder with isArchived.'
  ],
  examples: [
    'orca work list --name "에이크미 개선"',
    'orca work list --status pending,in-progress --json'
  ]
}
