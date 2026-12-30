# Agent World

A stylized 3D company office where every Orca agent is a worker. It runs in the
dashboard popout (`popout.html?view=world`) and is built with three.js through
`@react-three/fiber` and `@react-three/drei`. All geometry and textures are
procedural (canvas textures, primitive meshes), so nothing is downloaded at
runtime.

## Opening it

- Enable the experimental agent dashboard popout in Settings (the same flag the
  kanban dashboard uses).
- Click **Agent World** in the left sidebar, under **Agent Dashboard**. The popout is a
  singleton; switching between kanban and world reloads it in place.
- With no live agents, the world fills itself with a simulated office (demo
  mode): two Works, each with a PM, extra 문서함 sessions, 2–3 projects and a few
  sub-agents, plus one agent outside any Work. The **Demo** toggle in the top
  right forces demo mode on or off.

## Mapping

The office is organised around **Work** (`ProjectGroup` where `isWorkGroup`).

| Orca                                                                                             | Office                                                                                                            |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Work                                                                                             | One floor (department). Overflow spills to "Work (2)" without a PM office; max 6 floors                           |
| PM (earliest-started agent in the Work's primary 문서함)                                         | Sits in the glass PM office (meeting room A on Work floors), gold ring + `PM` chip                                |
| Other 문서함 sessions (later sessions, other document folders)                                   | PM staff pod right across the corridor from the PM office                                                         |
| Member worktree (`Worktree.projectGroupId`)                                                      | Desk pod labelled `repo · worktree`; shown even with no agents                                                    |
| Sub-agent (`parentPaneKey`: orchestration child or Task subagent)                                | Smaller junior at a high table around its parent's pod (PM's children: PM staff pod); dashed link on hover/select |
| Agents in no Work                                                                                | Common floor, one pod per worktree                                                                                |
| `working`                                                                                        | Sits at the desk typing (juniors type standing); monitor shows code (terminal for `Bash`)                         |
| `blocked`                                                                                        | Stands behind the chair, arms crossed, red marker                                                                 |
| `waiting`                                                                                        | Stands behind the chair, hand up, `?` badge                                                                       |
| `done`                                                                                           | Stays at its desk for a grace period (see below), then relaxes on a lounge sofa / pantry table                    |
| `idle`                                                                                           | Same grace period (screensaver, no ✅), then wanders: coffee machine, windows                                     |
| `lastAgentMessage` change                                                                        | Speech bubble for 9 s                                                                                             |
| Orchestration message A → B                                                                      | A walks to B's desk (PM office included; elevator across floors), both show bubbles                               |
| …sender busy, or a reply (B → A within 3 min, `worker_done`/`merge_ready`/`escalation`/`status`) | Phone call: sender stays put with a 📞 bubble, callee's desk phone rings, callee picks up and shows the reply     |
| PM messaging ≥2 of its agents in one poll                                                        | PM-led meeting in meeting room B                                                                                  |
| Anyone messaging ≥2 distinct PMs in one poll                                                     | Executive meeting in the top-floor boardroom: the sender chairs, the PMs ride the elevator up                     |
| Work-room send (messenger)                                                                       | PM walks to the messenger board by the elevators and posts (`📨`, `📝` for a draft)                               |
| Room watcher notice (`room:<ref>` → PM)                                                          | PM walks to the messenger board with a `📩` bubble (see `docs/work-room-watcher.md`)                              |

Selecting a PM lists its Work, projects (with their agents) and 문서함 sessions;
selecting anyone shows its parent and sub-agents. Entries are clickable.

### How the real data is found

- **Work and projects**: `projectGroups` filtered by `isWorkGroup`; members are
  worktrees whose `projectGroupId` is the Work (the same rule the Work list uses).
- **문서함**: `folderWorkspaces` with that `projectGroupId`, oldest first. The
  oldest is the primary folder (the one Work creation attached and wrote the PM
  guide into), matching `selectWorkListEntries`.
- **PM sessions**: agent rows of `tabsByWorktree['folder:<id>']`, built with the
  same row machinery as worktrees. Orca has no explicit "this pane is the PM"
  flag, so the earliest-started session in the primary folder is drawn as the
  PM and every other session as PM staff.
- **Sub-agents**: `orchestration.parentPaneKey`, then `parentTerminalHandle` /
  `coordinatorHandle` resolved across all workspaces (children often run in
  another worktree), plus Task-tool subagent rows (their parent is the pane they
  activate).
- **Work-room sends**: the main window keeps the last 20 `workRoomSends:changed`
  events (that IPC only reaches the main window) and adds them to the snapshot.

Code layout:

- `src/shared/agent-world-office-layout.ts`: floor plan, seats, PM office, junior spots, routes (pure)
- `src/shared/agent-world-model.ts` (+ `-layout-builder`, `-work-floors`): data → floors/pods/residents (pure)
- `src/renderer/src/components/dashboard/build-dashboard-world-extras.ts`: Work extras for the snapshot
- `src/renderer/src/components/agent-world/`: simulation, demo, scene, HUD

## Viewing floors

- The world opens on one floor: the first Work floor with a PM office (else the
  first Work floor, else 1F). That floor is open-topped like a dollhouse.
- Floors below it are drawn as the closed building (glass facade with a neutral
  base band), so their interiors are never visible; floors above it slide up and
  disappear so nothing blocks the view. No fading: switching floors lifts upper
  floors off or drops them back on, and a floor you leave closes its walls up
  from the slab.
- **Building** (tab, or `Home`) shows the whole closed building with a roof.
  Hover a storey to pull it out; click it to enter that floor. Clicking a closed
  floor below the current one also enters it.
- `↑`/`PageUp` and `↓`/`PageDown` move one floor; the elevator panel on the left
  shows the floor number and Work name.
- Only agents currently on the open floor are drawn. Everyone else keeps
  simulating (walks, meetings, elevator trips) and appears when you visit.
  Floor tabs carry a badge with how many agents on that floor are blocked
  (red) or waiting on you (amber).

## Live status, replay and performance

- **Facade status.** A closed floor has one row of tall glass panes per face,
  spaced like the open floor's window wall (`Math.round(length / 2.4)`: 13 on
  the long faces, 8 on the short ones). Each face has a single glass tone,
  between an off-white base band and a thin top band, with a metal pin on
  every second mullion. Working agents light a contiguous, centred block of
  panes, scaled to `FACADE_FULL_AT` (12 agents lights every pane). With no
  working agents the floor is dark. By day lit panes show a ceiling-light
  strip with a faint warm wash under it, a touch lighter than the unlit glass,
  so a working block reads without breaking the single glass tone. At night a lit pane shows an office behind glass: the
  ceiling and light strip brightest, a falloff towards the floor, a dim desk
  and partition band at the bottom, and a faint cool tint with a diagonal
  reflection over the face. Unlit panes at night reflect the sky: a dark navy
  that is slightly lighter at the top, with one diagonal sheen, so a resting
  storey keeps its outline without competing with the lights. Every lit pane uses the same warm white; only its
  level varies a little per pane (`facadePaneLevel`, fixed by pane index so it
  never flickers), and the glow stays below white even when every pane is on.
  At night the bands, pins and corner posts turn dark graphite so the mullions
  between lit panes stay visible (`facade-lighting.ts`, `office-textures.ts`).
  A floor with a blocked agent blinks a small red light on its front-west
  corner; a floor with a waiting agent blinks it amber. The glass is never
  tinted. Work colours do not appear on the building itself.
- **Floor signs.** In the Building view each storey carries a compact tenant
  sign flush on the front face by the east corner (about 5.9 × 1.2, well under
  the 2.8 glass height): a charcoal board with the floor number and Work name in
  white, and the Work colour only as a thin stripe on its left. An idle floor's
  sign is dimmer. Hovering a storey pulls it out and outlines its sign in the
  Work colour; clicking enters the floor. At night only the letters and stripe
  glow (`FloorSignboard.tsx`).
- **Roof and entrance.** The roof has a wooden deck, two planter beds and an
  "ORCA" sign on its front edge; at night the sign glows and a white LED line
  runs along the parapet. The ground floor has a canopy and a pair of framed glass doors
  with pull handles at the centre of the front face; at night a lit lobby shows
  through them in the same warm grade as the lit panes.
- **Elevator scene.** A floor change walks the agent to an elevator door. The
  doors close and the rider disappears; on the destination floor the doors open
  and the rider steps out (`world-elevator.ts`).
- **Jump to attention.** Click a floor tab's badge or press `N`. The camera
  flies to the next blocked agent, then the next waiting one. It switches floors
  and selects the agent (`nextAttention` in `world-floor-nav.ts`).
- **Boards.** The PM meeting room shows the latest orchestration meeting. The
  messenger kiosk shows recent work-room posts, and the PM staff pod shows the
  doc box sessions. Clicking a row selects the agent and reveals the terminal
  or doc box in Orca. The demo uses made-up previews.
- **Performance tiers.** Distant agents switch to a one-mesh stand-in (with hysteresis).
  Only the nearest name tags and bubbles render, plus the selected agent and
  anyone who needs attention. DPR, shadows and the tag cap follow drei's
  `PerformanceMonitor` (`world-render-budget.ts`). `?demo=stress` or the HUD
  **Stress ×60** toggle loads 60 demo agents.
- **Day replay.** Status changes, conversations, meetings and room posts are
  kept in memory: at most 24 h or 5,000 events (`world-timeline.ts`). **Replay
  day** opens a scrubber with play/pause and 10×/60×/300× speed. **Live**
  returns to the live view. Replay restores statuses and boards but does not
  rewind positions, and the timeline is lost when the popout reloads.

## Idle grace period

A finished agent does not walk to the lounge the moment it finishes. It stays
at its desk until it has been `done` / `idle` with no new activity for
`IDLE_GRACE_MS` (20 min; `world-idle-grace.ts`). Demo mode compresses this to
`DEMO_IDLE_GRACE_MS` (20 s) so the whole cycle can be watched.

| Share of grace | Desk                         | Character                                                  |
| -------------- | ---------------------------- | ---------------------------------------------------------- |
| 0–25 %         | ✅ done screen (`done` only) | Seated, off-task: leans back, stretches, scrolls its phone |
| 25–50 %        | Screensaver                  | Same rest beats (26 s cycle)                               |
| 50–60 %        | Screensaver                  | One coffee trip, then back to the desk                     |
| 60–100 %       | Screensaver                  | Rest beats                                                 |
| ≥ 100 %        | Monitor off                  | Lounge (`done`) / wandering (`idle`)                       |

- **Timer source:** the snapshot's own status timestamp (`stateChangedAt`,
  falling back to `finishedAt`), not when the popout first saw the agent, so a
  remount or a reopened popout never restarts it. A card without any timestamp
  is treated as already rested.
- **Attention states are excluded:** `waiting` (needs you / review) and
  `blocked` stay at the desk with their existing cues and never move via the
  timer; `working` is always at the desk.
- **Cancellation:** a new prompt or status change resets the timestamp (or makes
  the agent `working`). In-world activity also restarts the grace and sends the
  agent straight back to its desk, even from the lounge: an instruction sent
  from the world, an orchestration/visitor conversation, a phone call, a
  meeting, or a messenger room post. These activity times live in memory only;
  after a remount the timer falls back to the snapshot timestamp (it can only
  get shorter, never restart).
- **Replay** measures from the recorded status start at the playhead, using
  the snapshot's earlier real timestamp when the replayed status is still the
  live one (the timeline only records a status the first time it sees it).
- **Idle decision:** real `idle` is a working/blocked/waiting session that went
  30 min without updates (`AGENT_STATUS_STALE_AFTER_MS`), so it is already past
  the grace when it appears and wanders as before; the same rule still applies
  (screensaver only, no ✅) so a short idle never jumps away instantly.
- **Threshold is a constant**, not a setting: the popout has no settings store
  and this is presentation only. Change `IDLE_GRACE_MS` to tune it.

## Phone calls

A 1:1 message is a desk visit only when the sender is free and it is not a
reply. Otherwise it plays as a phone call (`world-phone-calls.ts`):

- **When.** The sender has an errand (meeting, walk, kiosk post) or is already
  on the phone, or the message answers one the recipient sent within the last 3
  minutes, or the orchestration row is a report-back type (`worker_done`,
  `merge_ready`, `escalation`, `status`, flagged `call` in
  `conversationsFromMessages`). Before this, a busy sender's message was dropped.
- **Scene.** The caller stays where it is (or keeps walking its errand) with a
  handset at its ear and an emerald `📞 text` bubble. The callee's desk phone
  rings: the handset jitters and amber ripples spread (`RingingPhones.tsx`; every
  `DeskStation` now has a desk phone). After about 2.4 s the callee picks up
  (handset to ear), shows the reply bubble for 6 s and hangs up.
- **Busy callee / busy line.** The phone keeps ringing until the callee is free
  (no errand, not walking or riding). After 16 s they answer in place anyway.
  A call to or from someone already on the line waits until that line is free.
  Calls are never dropped. Sub-agents get the ring at their high table.
- **Demo.** About every 30–45 s (first after ~10 s) a project agent phones its
  PM to report back, and PM-order → report pairs in the demo chatter become calls too.

## Executive meetings (boardroom)

The top floor (whatever floor is highest, including the common floor when it is
the only one) has a **boardroom** in the lounge's pantry corner
(`src/shared/agent-world-boardroom.ts`). It uses smoked glass, a walnut
long table, a brass-lit chair at its head, a wall screen and a gold sign, so it reads apart from
the clear-glass meeting rooms. On that floor, idle and done agents skip the
lounge spots the boardroom walls in.

`planWorldEvents` (`orchestration-world-events.ts`) groups one poll's messages
by sender:

1. **≥2 distinct PM recipients** → executive meeting in the boardroom. The
   sender (a PM, a 문서함 session or any other agent) takes the head seat and
   the PMs follow. Anyone on another floor rides the elevator (`planRoute` adds
   the lobby stops).
2. **A PM sending to ≥2 distinct agents that are not PMs** → the existing team briefing in meeting room
   B on that PM's floor.
3. Everything else stays a desk visit (A walks to B).

**Mixed recipients.** When a PM messages other PMs _and_ its own agents in the
same poll, the PM recipients go to the boardroom (rule 1). If ≥2 agents that are not PMs
remain, they still get their room-B briefing (rule 2): the team gathers in room
B, but the PM is already busy chairing upstairs. The boardroom meeting is
dispatched first and a character takes only one errand at a time, so the PM's
head seat in room B stays empty. A single leftover agent becomes a normal desk visit. Why: cross-Work
coordination is the rarer, more important event, and the team still sees its
briefing instead of having it dropped.

The demo exercises this: about once a minute (first after ~25 s) a PM-staff
문서함 session messages both PMs. The demo's messages run through the same
`planWorldEvents`, so the PMs ride up to the boardroom.

## Monitor panel (Terminal / Conversation)

Clicking an agent (its name tag or a board row's terminal reveal) flies the
camera onto its monitor in 700 ms (`world-monitor.ts`). That is the desk monitor for project
agents, the PM office or staff desk for PM and 문서함 sessions, and the
high-table laptop for sub-agents. The monitor then grows into a panel that covers about two
thirds of the window (`MonitorPanel.tsx`). The office keeps running in the remaining
strip, dimmed, with its badges. Esc or ✕ shrinks the panel back to the monitor and returns
the camera. Clicking another agent swaps the content without closing. The
phases (`closed → flying → expanding → open → collapsing`) live in the pure
reducer `monitor-panel-state.ts`.

- **Terminal** reuses `AgentTerminalPreview`, a live attach through
  `window.api.terminalPreview`. Output streams and keystrokes go to the PTY.
  A closed pane shows a note instead.
- **Conversation** subscribes to the read-only native-chat transcript IPC
  (`window.api.nativeChat.subscribe`) using the card's `sessionId` /
  `transcriptPath` (carried from the agent status `providerSession`). Main
  resolves and validates the `.jsonl`. Messages render as messenger bubbles
  with markdown, folded tool cards, timestamps, auto-scroll and a **Jump to
  latest** button (`agent-transcript.ts`, `MonitorConversation.tsx`).
- **Gaps.** Sub-agent rows and sessions without a provider session fall back to
  the last prompt/reply. Panes on a remote runtime are not attached (local IPC
  only). The demo streams a fake terminal and a fake transcript.

## In-world commands

The world is also a control surface. Right-click a character or its name tag
for its menu. Click an empty desk in a worktree's pod for the desk menu.

| Command                                        | What it does (real sessions)                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Send instruction**                           | Inline text box (Enter sends, Shift+Enter is a newline). Sent like the notes "send to agent" action (`sendNotesToActiveAgentSession`): waits for the TUI to be idle, then a guarded bracketed paste and Enter via `terminal.send`. PMs get orders the same way, because a user talks to a PM by typing into its session. `orchestration.dispatch` is agent-to-agent (it needs a task) and is not used. |
| **Open in Orca**                               | Same reveal as clicking a board row: focuses the pane (or the PM's 문서함).                                                                                                                                                                                                                                                                                                                            |
| **Open monitor panel**                         | Flies to the agent's monitor (see below).                                                                                                                                                                                                                                                                                                                                                              |
| **Interrupt (Ctrl+C)**                         | Asks for confirmation first, then sends `terminal.send { interrupt: true }`, which is the same as `orca terminal send --interrupt`. Only offered while the agent is running or waiting.                                                                                                                                                                                                                |
| **Start new Claude session here** (empty desk) | `launchAgentInNewTab({ agent: 'claude', worktreeId })`, which is what the tab bar's quick launch calls. The agent's default args and env from Settings → Agents apply, including skip-permissions/yolo defaults. Refused if Claude is disabled or the worktree is gone. The new agent takes the next free seat of that pod.                                                                            |

**Wiring.** The popout has no app store, so it sends a validated
`AgentWorldCommand` (`src/shared/agent-world-commands.ts`) over
`dashboardPopout:worldCommand`. Main checks that the sender is the popout,
the feature flag is on and the payload is valid, then relays it to the main
window (`ui:dashboardWorldCommand`). There
`agent-world-command-runner.ts` runs it with the store actions above. Failures show
as a toast in the main window. This relay is the only new IPC, and it sits next to the existing
reveal/ack relays.

**Feedback.** A small violet camera drone, the "you" marker, floats beside
the target with a `You: …` bubble for 7 s. The target turns to it and nods
(👍).

**Demo mode.** Commands only change the demo office
(`agent-world-demo-commands.ts`): an instructed agent starts working on the
text, an interrupt idles it, and a new session adds a demo agent at that pod.
Nothing is relayed.

**Not done: drag to reassign.** Orca has no way to move a running agent to
another worktree. A terminal's process and cwd belong to its worktree, and
`session.tabs.move` only regroups tabs inside one worktree. So dragging a
character onto another pod is not offered.

## Characters

People are procedural "toy office worker" figures built in code from rounded
boxes; nothing is downloaded. A rigged glTF pack (Kenney Mini Characters) was
tried in #31 and removed again because the figures read too large next to the
furniture, so the body keeps the furniture-matched proportions: a 0.90 m
standing hip, a 0.56 m seated hip on the chair, and about 1.85 m to the top of
the hair.

- **Body.** Neck, a torso that is wider at the shoulders than at the waist, a
  belt line, mitten hands with a thumb, and shoes with a toe cap and sole that
  stand apart from the trousers (`character-parts.ts`, `character-head-parts.ts`).
- **Joints.** Hips → thighs → shins, and torso → upper arms → forearms (elbows)
  and head. `character-poses.ts` turns a pose into joint targets and
  `character-rig.ts` eases the rig toward them. Typing and the high table use a
  two-bone arm reach (`character-arm-reach.ts`) so the hands land on the
  keyboard for every build. The coffee sip and the desk phone use angles solved
  for the cup at the mouth and the handset at the ear. Every figure breathes
  (a few millimetres) and blinks every 2.8–5.2 s on its own beat
  (`character-face.ts`).
- **Face = real status.** Brows and mouth follow `card.dotState`: working looks
  focused (brows down), blocked frowns, waiting raises the brows, done smiles,
  idle is neutral. Faces stay small; the name tag and status marker remain the
  signal.
- **Look.** The shirt colour is the agent family (unchanged). Skin, hair colour
  and trousers come from the paneKey hash as before. A second hash of the
  paneKey picks the build (regular, tall +4%, stocky −3% with wider shoulders),
  one of six hair styles (crop, side part, ponytail, bob, curly, long), glasses
  for about 30%, and shoes, so a session keeps its look while it lives. The PM
  wears an open vest and tie (the shirt stays visible down the middle and on
  the arms); sub-agents wear a lanyard and ID badge and stay at 0.78 scale.
- **Cost.** Each bone's static parts are merged into one vertex-coloured
  geometry (`character-geometry.ts`), cached scene-wide by look, with one shared
  material, so a full figure is 12 draw calls (before: 17) and about 11k
  triangles. Small trims use fewer bevel segments or plain boxes. The far
  stand-in bakes legs, waist, shoulders, neck, head and hair into a single
  unshadowed mesh (before: 6 meshes).

## Data sources

- Agent state comes from the existing `DashboardSnapshot` relay
  (`dashboard:snapshot`). Cards also carry `toolName`, `terminalHandle`,
  `displayName`, `parentPaneKey`, `workId` and `folderWorkspaceId`. The optional
  `snapshot.world` (`works`, `sessionCards`, `subAgentCards`, `roomSends`) is only
  built for the popout bridge; the kanban board ignores it and its `cards` are unchanged.
- Agent-to-agent messages: the world polls `orchestration.inbox` every 2.5 s via
  `window.api.runtime.call`. The method is read-only (it never flips read bits).
  The first poll only records a baseline so old history isn't replayed.
  Handles map to characters through `sender_pane_key` or `card.terminalHandle`.
- Revealing a PM session activates its 문서함 (`setActiveFolderWorkspace`)
  instead of a worktree.

## External engine bridge (design note, not implemented)

The goal is to let Unreal/Unity render a higher-fidelity world from the same
events without touching the Electron renderer.

**Transport.** A local WebSocket server in the main process, bound to
`127.0.0.1` on an ephemeral port. The port plus a random bearer token go into
`<userData>/agent-world-bridge.json` (0600), the same pattern as
`orca-runtime.json`. The bridge is off by default and gated behind a setting.
Engines connect with `Authorization: Bearer <token>`. Over SSH/remote runtimes
the bridge still runs on the desktop host, because the snapshot is already
aggregated there.

**Messages** (JSON, one per frame, `v` = schema version):

```jsonc
// server → engine, on connect and whenever the snapshot changes (throttled ~4 Hz)
{ "v": 1, "type": "world.snapshot", "at": 1730000000000,
  "floors": [{ "index": 0, "repoId": "…", "label": "orca-work",
               "pods": [{ "podIndex": 0, "worktreeId": "…", "label": "main" }] }],
  "residents": [{ "paneKey": "tab:leaf", "floor": 0, "podIndex": 0, "seatIndex": 1,
                  "agentType": "claude", "state": "working", "toolName": "Edit",
                  "displayName": "Mina", "task": "…", "lastAgentMessage": "…" }] }

// server → engine, one per new orchestration message
{ "v": 1, "type": "world.conversation", "at": 1730000000000,
  "from": "tab:leaf", "to": "tab2:leaf", "messageType": "dispatch", "text": "…" }

// engine → server (optional)
{ "v": 1, "type": "world.reveal", "paneKey": "tab:leaf" }   // focus that terminal in Orca
```

`world.snapshot` is exactly `buildWorldLayout(cards)` serialized, so placement
stays identical across renderers. Engines own the motion (pathing, animation).
The shared floor plan constants in `agent-world-office-layout.ts` can be
exported as JSON for engines that want the same building.

**Producer.** The main process already receives every `dashboard:publishSnapshot`
and validates it with `isDashboardSnapshot`. The bridge subscribes at that
point. For messages, add a main-side hook where `orchestration.send/reply`
insert rows (this needs owner sign-off, since `src/main/runtime/orchestration/`
is call-only), or reuse the same inbox polling. `world.reveal` reuses the
`ui:revealDashboardAgent` path that the popout's **Reveal in Orca** button uses.

**Security.** Loopback only, token auth, no command execution. Inbound messages
are limited to `world.reveal`, validated with `isDashboardRevealAgentArgs`-style
guards, and rate-limited.
