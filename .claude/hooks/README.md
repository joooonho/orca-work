# Claude Code hooks (checked in)

Registered by `.claude/settings.json`, which Claude Code loads for anyone who clones
this repo. No per-machine setup is required.

## `orca-work-context.sh` — SessionStart

Injects the orca **Work** a session belongs to into that session's context: the Work's
name, schedule, document folders (where task docs live and results are written back),
and read-only reference folders.

This is what lets a session started in a member worktree see its parent Work's document
folder without being told where it is.

It runs `orca work context`, resolving the CLI in this order:

1. `orca` on `PATH` (packaged install)
2. `orca-dev` on `PATH` (see `config/scripts/install-dev-cli.mjs`)
3. `config/scripts/orca-dev.mjs` in this clone, if `out/cli` is built

Every miss is a silent success — no Work for this cwd, no built CLI, no reachable
runtime — because a SessionStart hook fires in every session and must not disturb
unrelated ones. In particular a freshly cloned, unbuilt repo prints nothing rather
than an error. If you expect a banner and get nothing, check in order:

```sh
orca status                      # runtime reachable?
orca work show                   # does this cwd resolve to a Work?
pnpm run build:cli               # only if falling back to the in-repo dev CLI
```
