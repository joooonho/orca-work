import type { CommandSpec } from '../args'
import { GLOBAL_FLAGS } from '../args'
import { WORK_CREATE_COMMAND_SPEC } from './work-create'
import { WORK_LIST_COMMAND_SPEC } from './work-list'
import { WORK_ROOM_CONFIG_COMMAND_SPEC } from './work-room-config'
import { WORK_ROOM_GRANT_COMMAND_SPEC } from './work-room-grant'
import { WORK_ROOM_SEND_COMMAND_SPECS } from './work-room-send'

const ROOMS_SCOPE_NOTE =
  'Only the messenger rooms the user linked to this Work are reachable; any other room ref is refused (room-not-linked). Do not read rooms through `orca intake` or the portal-connector binary instead.'
const ROOMS_RESOLUTION_NOTE =
  'Resolves the Work exactly like `work show` (flag, env, worktree membership, cwd). Rooms are read by the desktop app only; a remote runtime answers not-available.'
const ROOMS_LOAD_NOTE =
  'A room cache starts with the last 14 days. When the conversation may be older than the period a room header shows, load more with `orca work room-load --room <ref> --days <n> --wait` (the portal keeps about 6 months), then search again.'

const WORK_ROOM_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['work', 'rooms'],
    summary: 'List the messenger rooms linked to the Work, with the period each room cache covers',
    usage: 'orca work rooms [--group <groupId>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group'],
    notes: [
      ROOMS_SCOPE_NOTE,
      ROOMS_RESOLUTION_NOTE,
      'Never contacts the portal: the coverage is what this app last saw, empty until a search, read, or load touched the room since the app started.',
      'Each room also shows its direct sending and real-time notices (notify mode and keywords); change them with `orca work room-config` only when the user tells you to.',
      'Find a conversation with `orca work room-search --query <words>`, then read around a match with `orca work room-read --room <ref> --around <id>`.'
    ],
    examples: ['orca work rooms', 'orca work rooms --json']
  },
  {
    path: ['work', 'room-search'],
    summary:
      "Search the cached messages of the Work's linked rooms, catching each room up with the portal first",
    usage:
      'orca work room-search --query <words> [--room <ref>] [--since <YYYY-MM-DD>] [--until <YYYY-MM-DD>] [--context <n>] [--limit <n>] [--group <groupId>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group', 'query', 'room', 'since', 'until', 'context', 'limit'],
    notes: [
      ROOMS_SCOPE_NOTE,
      'Matches contain every word of --query (case-insensitive) and come newest first, each with --context messages around it (default 3, max 50); --limit caps the matches (default 20, max 200). --since/--until are calendar days in KST. Without --room, every linked room is searched.',
      'Each room is caught up first, all rooms at once for about 18 s in total. A room that takes longer, or is already syncing, is searched as cached and its line says why.',
      ROOMS_LOAD_NOTE,
      'Text output cuts a message body at 2,000 characters; --json never cuts.',
      ROOMS_RESOLUTION_NOTE
    ],
    examples: [
      'orca work room-search --query "인증서 교체"',
      'orca work room-search --query 배포 --room group-88123 --since 2026-10-01 --json'
    ]
  },
  {
    path: ['work', 'room-read'],
    summary:
      'Read the cached messages of one linked room: around a message, a date range, or the page before an id',
    usage:
      'orca work room-read --room <ref> (--around <id> [--context <n>] | --since <YYYY-MM-DD> [--until <YYYY-MM-DD>] | --before <id>) [--limit <n>] [--group <groupId>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'group',
      'room',
      'around',
      'context',
      'since',
      'until',
      'before',
      'limit'
    ],
    notes: [
      ROOMS_SCOPE_NOTE,
      'Pass exactly one of --around (the message and --context around it, default 10, max 250), --since (the newest --limit messages of the range), or --before (the --limit messages before that id). --limit defaults to 50 (max 500) and does not go with --around.',
      'A message id has up to 19 digits; --json gives ids (`id`, `nextBefore`) as strings. Pass them on as they are, never through a number.',
      'Catches the room up first, like room-search. Messages print oldest first; follow the printed `Older:` command to page back.',
      ROOMS_LOAD_NOTE,
      ROOMS_RESOLUTION_NOTE
    ],
    examples: [
      'orca work room-read --room group-88123 --around 88201',
      'orca work room-read --room direct-2291 --since 2026-10-06',
      'orca work room-read --room group-88123 --before 88201 --limit 100 --json'
    ]
  },
  {
    path: ['work', 'room-attach'],
    summary: 'Save the file or screenshot a message of a linked room carries, and print its path',
    usage: 'orca work room-attach --room <ref> --id <messageId> [--group <groupId>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group', 'room', 'id'],
    notes: [
      ROOMS_SCOPE_NOTE,
      'room-read and room-search print an attachment as `[이미지 13KB] name` or `[파일 1.2MB] name`; pass that message id as --id.',
      "Saves the file under the app's own folder for this Work and prints its absolute path; open that path with Read (an image shows as an image). A file saved before is reused, not downloaded again.",
      'Files over 50 MiB answer too-large. Unlinking the room, completing the Work, or deleting it removes the saved files.',
      ROOMS_RESOLUTION_NOTE
    ],
    examples: [
      'orca work room-attach --room group-88123 --id 100001',
      'orca work room-attach --room direct-2291 --id 51003 --json'
    ]
  },
  {
    path: ['work', 'room-load'],
    summary: "Load older history of one linked room into its cache, in the app's background",
    usage: 'orca work room-load --room <ref> --days <n> [--wait] [--group <groupId>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group', 'room', 'days', 'wait'],
    notes: [
      ROOMS_SCOPE_NOTE,
      'Makes the cache cover the last --days days (1-3650). A large room takes about 7 s a page, so the load runs in the app and the command returns its job id at once.',
      '--wait polls until the load finishes (up to about 10 minutes) and prints the new coverage; it exits 1 if the load failed or is still running. The same command run while that room is loading joins the running load.',
      ROOMS_RESOLUTION_NOTE
    ],
    examples: [
      'orca work room-load --room group-88123 --days 30 --wait',
      'orca work room-load --room direct-2291 --days 180 --json'
    ]
  },
  {
    path: ['work', 'room-link'],
    summary: 'Link a messenger room the user named to the Work, then fetch its recent days',
    usage: 'orca work room-link (--room <ref> | --query <room name>) [--group <groupId>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group', 'room', 'query'],
    notes: [
      'Use only when the user named a room and told you to link it to this Work.',
      'Never link a room on your own judgement, for example because a conversation you looked for was not in a linked room; tell the user which room likely holds it and let the user decide.',
      "A group room answers with a warning (warnings[] in --json): colleagues' messages in it become readable by this Work's agents. Tell the user that warning as is.",
      'Pass exactly one of --room <ref> or --query <room name>. --query compares room names only (an exact name first, else names containing it) with the rooms the connector lists, and reads no messages. One match is linked; several match → nothing is linked, the candidates print with their refs and kinds, and the command exits 1: show them to the user, and link the one the user picks with --room <ref>.',
      "It looks in the connector's recent rooms (about 40) first. Only when no room there matches does it list every room the portal has, once, and pick again from those; a room not found there either answers not-found, and says so when the connector is too old to list every room.",
      'A mailbox is never linked, and a Work links at most 30 rooms (limit-reached). A room already linked answers alreadyLinked and changes nothing.',
      "Listing the rooms asks the portal through the app, behind the intake hub's own connector commands, so the command may wait up to about 5 minutes when it has to list every room; it answers busy while an intake round runs. Once saved, the room's last 14 days load in the app's background; the printed job is a room-load job.",
      ROOMS_RESOLUTION_NOTE
    ],
    examples: [
      'orca work room-link --query "샘플 결제 포털 TF"',
      'orca work room-link --room group-88123 --json'
    ]
  },
  {
    path: ['work', 'room-unlink'],
    summary: 'Unlink a messenger room from the Work and clear its cache',
    usage: 'orca work room-unlink --room <ref> [--group <groupId>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group', 'room'],
    notes: [
      'Use only when the user told you to unlink the room; never unlink one on your own judgement.',
      "Clears the room's cache like unlinking on the Work screen, unless another unfinished Work still links the room. A room the Work does not link answers alreadyUnlinked and changes nothing.",
      ROOMS_RESOLUTION_NOTE
    ],
    examples: [
      'orca work room-unlink --room group-88123',
      'orca work room-unlink --room direct-2291 --json'
    ]
  },
  WORK_ROOM_CONFIG_COMMAND_SPEC,
  WORK_ROOM_GRANT_COMMAND_SPEC
]

export const WORK_COMMAND_SPECS: CommandSpec[] = [
  WORK_CREATE_COMMAND_SPEC,
  WORK_LIST_COMMAND_SPEC,
  {
    path: ['work', 'show'],
    summary:
      'Show the Work (project group) a PM session belongs to: its member worktrees per project and its document folders',
    usage: 'orca work show [--group <groupId>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group'],
    notes: [
      'Without --group, resolves the Work from ORCA_PROJECT_GROUP_ID (document-folder terminals), then from the membership of the worktree the session runs in: ORCA_WORKTREE_ID (worktree terminals), else the Orca-managed worktree enclosing the current directory. Member-worktree sessions therefore need no flags.',
      'A Work owns worktrees, not repos: projects[] lists each repo with its member worktrees[] (worktreeId, branch, path). Exactly one per repo is `default: true` — the most recently active member.',
      'Dispatch with `orca terminal create --worktree id:<worktreeId>`; the PM cwd has no git, so `--worktree active` cannot be used.',
      'warnings[] lists members that could not be resolved; report them and skip those worktrees.',
      'Reference folders are read-only material to consult on demand; write results into the primary document folder.'
    ],
    examples: ['orca work show --json', 'orca work show --group <groupId>']
  },
  {
    path: ['work', 'context'],
    summary:
      'Print the Work this session belongs to (document folders, schedule) — silent no-op when there is none; made to sit on a Claude SessionStart hook',
    usage: 'orca work context [--group <groupId>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group'],
    notes: [
      'Resolves the Work exactly like `work show` (flag, env, worktree membership, cwd).',
      'Never fails: when no Work resolves — plain repo, unrelated directory, or no reachable runtime — it prints nothing and exits 0, so it is safe to run on every Claude session start.',
      'Prints the document folders and schedule only; run `orca work show` for member worktrees and open milestones.'
    ],
    examples: ['orca work context', 'orca work context --json']
  },
  {
    path: ['work', 'status'],
    summary: "Read or set a Work's status (pending, in-progress, on-hold, completed)",
    usage: 'orca work status [--set <status>] [--group <groupId>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group', 'set'],
    notes: [
      "Only change a Work status when the user asked for it. Never decide on your own that a Work is done — the status is the user's own record of where the Work stands.",
      'Without --set, prints the current status. Resolves the Work exactly like `work show` (flag, env, worktree membership, cwd).',
      'Values: pending, in-progress, on-hold, completed. A Work with no stored status reads as in-progress.',
      'The sidebar only lists in-progress Works; the Work list in the body shows every status, so a hidden Work is still reachable there.'
    ],
    examples: [
      'orca work status',
      'orca work status --set on-hold',
      'orca work status --set completed --group <groupId>'
    ]
  },
  {
    path: ['work', 'attach'],
    summary: 'Make a worktree a member of a Work',
    usage: 'orca work attach --worktree <selector> [--group <groupId>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'worktree', 'group'],
    notes: [
      'Without --group, resolves the Work the same way as `work show` (env, then the current worktree membership).',
      'Refuses a worktree that already belongs to another Work; detach it there first or create a new worktree.',
      'Typical use: `orca worktree create --repo <repo> --name <branch>` then attach the new worktree so `work show` lists it.'
    ],
    examples: [
      'orca work attach --worktree id:<repoId>::<path> --json',
      'orca work attach --worktree id:<worktreeId> --group <groupId>'
    ]
  },
  {
    path: ['work', 'detach'],
    summary: 'Remove a worktree from its Work (the worktree itself is kept)',
    usage: 'orca work detach --worktree <selector> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'worktree'],
    examples: ['orca work detach --worktree id:<worktreeId> --json']
  },
  ...WORK_ROOM_COMMAND_SPECS,
  ...WORK_ROOM_SEND_COMMAND_SPECS
]
