# Orca Work

A work-centric multi-agent orchestration app built on [stablyai/orca](https://github.com/stablyai/orca). It groups the repositories, documents and schedule of one piece of work into a single unit called a **Work**, and gives that Work a PM agent that delegates to sub-agents and collects their reports.

> **한국어 요약** — 여러 AI 코딩 에이전트를 병렬로 실행하는 오픈소스 [Orca](https://github.com/stablyai/orca)를 기반으로, 여러 저장소·문서·일정을 하나의 "업무(Work)"로 묶고 PM 에이전트가 하위 에이전트에게 작업을 나눠 맡기고 보고받도록 확장한 프로젝트입니다. 에이전트 간 메시지의 전달 확인과 제한적 재전달, 메일·메신저 요청 수집(샘플 커넥터 포함), 에이전트를 유지한 채 앱 재시작, 실패 시 롤백되는 빌드 교체 등을 추가했습니다. 2026년 8월부터 작성자가 실제 업무에 매일 사용하며 개선해 온 비공개 포크를, 회사·고객 정보를 제거하고 새 이력으로 공개한 버전입니다.

## Built on

[Orca](https://github.com/stablyai/orca) is a desktop app that runs several AI coding agents in parallel, each in its own git worktree. This repository is a fork of it. The terminals, worktrees, editor, source control and base agent messaging come from upstream; this fork adds a Work layer on top. See [NOTICE](NOTICE) for the exact base commit.

## Why

Running many agents at once is easy to start and hard to coordinate. A real task often spans several repositories, a folder of notes, a deadline, and a request that arrived by mail or chat. When each agent only sees its own worktree, a person ends up carrying context between them.

This fork makes the piece of work the main unit. One agent holds the overall picture, the others work in their own worktrees, and messages between them are tracked until they arrive.

## What was added

- **Work unit.** A Work bundles member worktrees from one or more repositories, document folders, a start and due date, and dated schedule items. It appears in the sidebar, on a status board and on a calendar, and is available from the CLI (`orca work`, `orca schedule`).
- **PM agent.** Creating a Work can write a PM guide into its document folder, so an agent session started there acts as the PM. The PM hands tasks to sub-agents with `orca orchestration worker-start` and receives their reports as messages. Orca also reports to the PM when a dispatched worker stops on an error, exits, or finishes without reporting.
- **Message delivery through Claude hooks.** A busy Claude agent receives messages between tool calls, an idle one is woken, and a hibernated one is resumed with them. Orca confirms delivery and redelivers a limited number of times. Where the hooks are not available, such as SSH, WSL and Windows hosts, Orca may type messages into the terminal once the agent is idle.
- **Mail and messenger intake.** An external connector program supplies messages as JSON. Orca lists the candidates for review, and you accept each one as a new Work, a schedule item, or an attachment to an existing Work. A sample connector with fictional data is included.
- **Restart without stopping agents.** With `pnpm work:start`, stopping the app leaves the terminal daemon and its agents running, and the next start reattaches to them.
- **Build swap with rollback.** `pnpm work:prebuild` builds the next version while the app is running. The next start swaps it in, and puts the previous build back if the swap fails.
- **Agent World.** An experimental 3D office view that shows Works as floors and agents as workers, with their live status and messages.

## Design notes

**Between agents: confirm, then redeliver a limited number of times.** A hook reply can be lost, so handing a message over does not count as delivery. Orca looks for the message ID in the receiving session's transcript or submitted prompt, or for the agent having read the message itself. Without that evidence the message returns to the queue. After four attempts Orca stops, keeps the message, and shows that it is being held. A redelivered message is marked as possibly already seen, so the agent does not act on it twice. If no transcript can be read, a hook-delivered message is marked delivered, because resending it forever would cost more than a rare loss.

**To people: never retry automatically.** Messages sent to a messenger room get one real send attempt. If the result is unknown, Orca records it as unknown and leaves the check to you, because a duplicate message to a person is worse than a visible failure. Unless direct sending is allowed for a room, a message waits as a draft for your review.

**Performance and memory.** Some of the fixes made along the way:

- React development builds record a performance entry for every render and never clear them. The app now trims that buffer periodically; it had reached 1.8 million entries in a 2.6 GB renderer.
- Recently hidden terminals keep their WebGL contexts for fast switching, up to a cap of six, with the least recently hidden released first.
- Saved terminal scrollback is read asynchronously before a terminal mounts, instead of blocking the renderer.
- Local worktree scans run in a limited number of slots, and scans that someone is waiting for go first.

## Install and run

You need Node.js 24 and pnpm 10.

```bash
pnpm install
pnpm run build:cli   # builds the CLI used in the steps below
pnpm dev             # starts the development app
```

`build:cli` also tries to link `orca-dev` into `/usr/local/bin` on macOS and Linux. If it cannot, it prints the command to run yourself.

For daily use, run the production bundle instead. It uses the same profile as `pnpm dev`, so run only one of them at a time.

```bash
pnpm work:start      # build if needed, then start
pnpm work:prebuild   # build the next version while the app is running
pnpm work:stop       # end the agents left running after the app has stopped
```

Agent World is off by default. Turn on Agent Dashboard in the experimental settings, then open **Agent World** from the sidebar.

### Try the intake with sample data

[`tools/sample-portal-connector.mjs`](tools/sample-portal-connector.mjs) is a standalone connector with fictional data. It uses no network and saves no state. These steps are for macOS and Linux.

Orca runs sends through a file named `portal-connector-send` next to the connector, so link the sample under both names. From the repository root:

```bash
node tools/sample-portal-connector.mjs --help

mkdir -p ~/orca-sample/works
ln -s "$PWD/tools/sample-portal-connector.mjs" ~/orca-sample/portal-connector
ln -s "$PWD/tools/sample-portal-connector.mjs" ~/orca-sample/portal-connector-send
```

With the app running, open a terminal inside it and run the following. In a terminal outside the app, use `orca-dev` instead of `orca`.

```bash
orca intake config --connector-path ~/orca-sample/portal-connector --base-folder ~/orca-sample/works
orca intake run-now --wait
orca intake list
orca intake accept --id "<candidateId>"
```

The base folder is where accepted Works get their document folders. Sends through the sample connector are simulated and reach nobody.

## Project history

This repository is a cleaned snapshot of a private fork that the author has used for daily work since August 2026. Between August and December 2026 the fork grew by about 340 commits (excluding merges) across about 90 merged pull requests, with a large share of the added code in tests. Company-specific connectors, names and data were replaced with fictional samples before publishing, so the history here starts fresh.

## How AI coding tools were used

The author set the direction, split the work into pull-request-sized tasks, and made the design decisions, such as how message delivery is confirmed and when not to retry. AI coding agents such as Claude Code wrote and tested much of the implementation, often running in parallel inside this app itself, and every change was reviewed and merged by the author.

## License

MIT. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
