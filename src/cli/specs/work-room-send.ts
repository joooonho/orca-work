import type { CommandSpec } from '../args'
import { GLOBAL_FLAGS } from '../args'

const SEND_RESOLUTION_NOTE =
  'Resolves the Work exactly like `work show` (flag, env, worktree membership, cwd). Only the desktop app sends; a remote runtime answers not-available.'

export const WORK_ROOM_SEND_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['work', 'room-send'],
    summary:
      "Send a message to one of the Work's linked messenger rooms, or queue it for the user's review",
    usage:
      'orca work room-send --room <ref> (--text <message> | --text-file <path>) [--review] [--group <groupId>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group', 'room', 'text', 'text-file', 'review'],
    notes: [
      'Use only when the user told you to send, or within the purpose of a send grant the user had you take (`room-grant --level send`). Asked to write or draft a reply, write it, show it to the user, and stop there.',
      'Do not write the `[AI 작성]` line yourself: it is added under every message automatically, drafts included.',
      'Never send again after a failure or an unknown outcome; tell the user. Unknown means the message may have gone out: ask the user to check the messenger.',
      "With --review the message becomes a draft that goes out only when the user sends it from the Orca screen, edited or not. Use it when the user wants to see the message first or did not say how to send it. Without --review the message goes out at once, unless direct sending is off for the room (the default): then it becomes a draft too and the command says so; tell the user it waits for review. If the user wants the room's messages to go out directly, turn direct sending on with `orca work room-config --room <ref> --direct-send on` when told to.",
      'For a message of more than one line, prefer --text-file <path>: shell quoting of a multi-line --text is easy to get wrong. A --text value that starts with -- needs the form --text=<value>.',
      "Only rooms linked to this Work can be sent to (room-not-linked otherwise), group rooms included. A message over the messenger's limit is refused before anything is sent or queued (too-long); it is never split. Every send and draft is recorded: see `orca work room-sends`.",
      'Waits up to about 45 s for the send. Exit codes: 0 sent, or queued for review as --review asked; 1 not sent (refused or failed, nothing went out); 3 queued for review because direct sending is off for the room; 4 unknown, it may have gone out; 5 still sending when the wait ended.',
      SEND_RESOLUTION_NOTE
    ],
    examples: [
      'orca work room-send --room direct-2291 --text-file reply.md --review',
      'orca work room-send --room group-88123 --text "배포는 오늘 18시에 진행합니다." --json'
    ]
  },
  {
    path: ['work', 'room-sends'],
    summary: "List the Work's drafts waiting for review and its recent messenger sends",
    usage: 'orca work room-sends [--room <ref>] [--limit <n>] [--group <groupId>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group', 'room', 'limit'],
    notes: [
      "Drafts waiting for the user's review come first, oldest first; then the other sends and drafts (sending, sent, failed, unknown, discarded), newest first, up to --limit (default 20, max 200).",
      'Read-only: only the user sends or discards a draft, from the Orca screen.',
      SEND_RESOLUTION_NOTE
    ],
    examples: ['orca work room-sends', 'orca work room-sends --room group-88123 --limit 50 --json']
  }
]
