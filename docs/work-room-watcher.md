# Work room watcher (real-time messenger notices to granted agents)

> Since design 36 (room grants) the watcher no longer guesses a PM. A room's
> notices go to the agents holding a grant on it: the agent that ran
> `orca work room-link` (`read`, origin `link`), and agents given one with
> `orca work room-grant` or on the Work screen (`read`/`send`, origin `grant`).
> Grants live in the Store (`workRoomGrants`, `src/shared/work-room-grants.ts`,
> `src/main/work-rooms/work-room-grant-service.ts`). The steps below note where
> that changed the original flow.

Before this, messenger rooms linked to a Work were pull-only: the PM saw new
messages only when it ran `orca work room-search` / `room-read`, usually because
the user told it to. The watcher pushes a short notice to the Work's PM.

## Flow

1. `WorkRoomWatcher` (`src/main/work-rooms/work-room-watcher.ts`) runs in the
   main process (desktop only, not serve mode). It is created in `src/main/index.ts`
   next to the intake service (`create-work-room-watcher.ts`).
2. Each pass (90 s while an Orca window is focused, 5 min otherwise; 30 s for a
   room with a `send` grant) walks every linked room of the configured connector
   that has at least one grant. A room shared by several Works or receivers is
   read once per pass. Rooms nobody is granted on are not read.
3. `WorkRoomService.recent()` catches the room up through the existing per-room
   queue (`WorkRoomSyncer`, so it never overlaps a CLI sync or a room-load of the
   same room; standard timeouts), then reads the newest 200 messages since the
   cursor's KST day. Passes never overlap; rooms run one after another.
4. New messages are those after the receiver's persisted cursor
   (`<userData>/work-room-watch-cursors.json`, version 2: `rooms` per
   `connectorId:fetchKey` keeps the user's name, `receivers` per
   `connectorId:fetchKey#grantId`). A new receiver hears only what came after its
   grant: history is never reported.
5. Filters: never `mine` messages; never echoes of this Orca's own sends
   (`portal.messageId` and the sent/edited/original text of attempted
   `workRoomSends` records); then the room's mode:
   - `off`: nothing (the room is not polled).
   - `mentions` (default): the user's name (learned from their own `mine`
     messages in that room; the connector exposes no profile) or one of the
     room's keywords; every message in a 1:1 (`direct`) room.
   - `all`: every inbound message.
   These modes apply to `link` receivers; a `grant` receiver hears every message.
6. Batching, per receiver: a `link` batch waits 60 s for more, then goes out as
   **one** orchestration message; at most one per 5 min and 20 per KST day
   (beyond that the batch is dropped, not hoarded). A `grant` receiver uses
   10 s / 30 s / 200. A hibernated receiver's batch waits while Orca asks the
   renderer to wake it.
7. Delivery uses the existing orchestration calls only: `insertMessage`
   (`from: room:<ref>`, `type: status`), `deliverPendingMessagesForHandle`
   (idle PMs get it injected now; busy ones on their next idle transition), and
   `notifyMessageArrived`. The orchestration module was not modified.

The body lists the room, count, up to 8 `sender (HH:MM): snippet` lines, the
exact `orca work room-read --room <ref> --since <day> --group <id>` command, and,
for a `read` receiver, "Read and decide only. Do not post to the room unless the
user asks." A `send` receiver instead gets its `--purpose` and the `room-send`
command to reply with. The PM guide (`work-pm-guide.ts`) explains these notices.

## Errors

`failed`: exponential backoff from 3 min up to 30 min. `auth-required` /
`not-configured`: wait 30 min. `busy` (a load holds the room): just retry next
pass. A receiver whose terminal is not running keeps its batch until it is
reachable again.

## Settings

Per linked room, stored on the Work's `linkedSources` entry (`notify`,
`notifyKeywords`), edited in the Work edit screen's messenger room chips
("Linking agent notices: off / mentions / all" plus a keywords box). The
receivers themselves are listed and changed per chip ("N notified"). Agent writes through the
runtime RPC keep the stored values; only the screen changes them.

## Agent World

Notices arrive in the orchestration inbox the world already polls. A
`room:<ref>` sender maps to no agent, so instead of a conversation the PM walks
to the messenger board with a `📩 Messenger: N new in <room>` bubble.

## Not verified live

There is no portal on the dev box: the watcher is covered by unit tests with a
fake connector (`work-room-watcher.test.ts`, `work-room-watcher-parts.test.ts`).
Real connector output, login expiry, PM injection in a live Claude session, and
the Agent World board event with real data still need a check on a machine with
the connector configured.
