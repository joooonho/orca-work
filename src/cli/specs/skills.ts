import type { CommandSpec } from '../args'
import { GLOBAL_FLAGS } from '../args'

// Why: positionals are fixed slots in this parser; one slot per bundled skill lets
// `orca skills install a b c` name any subset without a comma-separated flag.
export const SKILL_INSTALL_NAME_SLOTS = [
  'skill',
  'skill-2',
  'skill-3',
  'skill-4',
  'skill-5',
  'skill-6',
  'skill-7',
  'skill-8'
] as const

export const SKILL_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['skills', 'list'],
    summary: 'List version-matched skill guides bundled with this Orca CLI',
    usage: 'orca skills list [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: [
      'Reads bundled guide metadata locally without contacting the Orca runtime.',
      'With --json, prints a topics array of canonical names and one-line descriptions.'
    ]
  },
  {
    path: ['skills', 'get'],
    aliases: [['skills', 'show']],
    summary: 'Print a version-matched skill guide as Markdown',
    usage: 'orca skills get <topic> [--full] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'topic', 'full'],
    positionalArgs: ['topic'],
    notes: [
      'Reads bundled guide content locally without contacting the Orca runtime.',
      'Use --full to include bundled reference documents when the guide provides them.',
      'Use --json for a deterministic object containing canonical topic metadata and content.'
    ],
    examples: ['orca skills get orca-cli', 'orca skills get orchestration --full']
  },
  {
    path: ['skills', 'install'],
    summary: 'Install the skills bundled with the running Orca app into local agent homes',
    usage: 'orca skills install [<skill>...] [--all] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'all', ...SKILL_INSTALL_NAME_SLOTS],
    positionalArgs: [...SKILL_INSTALL_NAME_SLOTS],
    notes: [
      'Asks the running Orca app to copy its own bundled skill folders; nothing is downloaded.',
      'With no names, installs orca-cli and orchestration (the same pair as Set up CLI). --all installs every bundled skill.',
      'Each skill is copied to ~/.agents/skills/<skill> and linked from the agent homes that exist on this machine.',
      "Replaced folders are moved to the app's user data skill-backups/ folder first, and Orca entries are removed from the skills CLI lock file.",
      'Use --json for the installed paths, backups, and lock-file edits of every skill.'
    ],
    examples: [
      'orca skills install',
      'orca skills install orca-cli orchestration',
      'orca skills install --all --json'
    ]
  }
]
