import type { CommandSpec } from '../args'
import { GLOBAL_FLAGS } from '../args'

export const WORK_CREATE_COMMAND_SPEC: CommandSpec = {
  path: ['work', 'create'],
  summary:
    'Create a Work (project group): its document folder, the PM guide in it, and one member worktree per --project',
  usage:
    'orca work create --name <name> [--folder <dir>] [--reference <dir>]... [--start YYYY-MM-DD] [--due YYYY-MM-DD] [--color <hex>] [--status <status>] [--project <repo>]... [--no-pm-guide] [--json]',
  allowedFlags: [
    ...GLOBAL_FLAGS,
    'name',
    'folder',
    'reference',
    'start',
    'due',
    'color',
    'status',
    'project',
    'no-pm-guide'
  ],
  notes: [
    'Without --folder, the document folder follows the folder rule (`orca intake config`): <base folder>/<sub path> with {title} = --name and the week of --start (else today). A taken name gets " (n)". With no base folder set this fails; pass --folder <dir> or run `orca intake config --base-folder <dir>`.',
    "--folder takes an existing folder as is; a missing one is created only when its parent exists. A folder that is already another Work's document folder is refused.",
    'Writes the PM guide (CLAUDE.md) into the folder unless --no-pm-guide; an existing CLAUDE.md is kept (pmGuide: exists). A failure before the Work is complete removes everything this command made.',
    '--project (repeatable; id:<repoId>, name:<displayName>, or path:<repoPath>) gives each repo one new member worktree named like the Work screen does (<base branch>-<n>, e.g. master-2). Projects are checked before anything is created; a worktree that then fails keeps the Work and is reported in projects[].',
    'More branches of one repo: `orca worktree create --repo <repo> --branch <branch> --base-branch <base>` (the branch is kept as given, e.g. feature/PROJ-123), then `orca work attach --worktree id:<worktreeId> --group <groupId>`.',
    'Stores a status only with --status (pending, in-progress, on-hold, completed). Starts no agent: continue as the PM yourself, or open the document folder in Orca.'
  ],
  examples: [
    'orca work create --name "Payment retry" --json',
    'orca work create --name "Release 3.2" --folder ~/notes/release-3.2 --project name:backend --due 2026-11-30 --json'
  ]
}
