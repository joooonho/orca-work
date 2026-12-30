#!/usr/bin/env sh
# SessionStart hook: if this session's cwd is a member worktree (or document-folder
# terminal) of an orca Work, inject that Work's name, schedule and document folders.
#
# `orca work context` is silent-success on every miss — no Work, stale ids, no
# reachable runtime — so this hook stays quiet in unrelated sessions.

set -u

# The hook may run from any cwd; resolve the repo from this script's own location
# so a fresh clone works without editing paths.
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
REPO_ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)

# Only stdout is injected as context, and any non-zero exit is noise in an unrelated
# session, so every branch below swallows stderr and ends at `exit 0`.
emit() {
  "$@" 2>/dev/null
  exit 0
}

# Prefer a real installed CLI; fall back to this clone's dev CLI.
if command -v orca >/dev/null 2>&1; then
  emit orca work context
fi
if command -v orca-dev >/dev/null 2>&1; then
  emit orca-dev work context
fi

ORCA_DEV="$REPO_ROOT/config/scripts/orca-dev.mjs"
# The dev CLI only runs against a build; an unbuilt clone is a miss, not an error.
CLI_ENTRY="${ORCA_DEV_CLI_ENTRY_PATH:-$REPO_ROOT/out/cli/index.js}"
[ -f "$ORCA_DEV" ] && [ -f "$CLI_ENTRY" ] || exit 0

NODE_BIN=$(command -v node 2>/dev/null)
if [ -z "$NODE_BIN" ]; then
  # Hooks run in a non-interactive shell, where a version manager's PATH is absent.
  # Version-sort so v24 wins over v9 (plain glob order is lexicographic).
  NODE_BIN=$(ls -d "$HOME"/.nvm/versions/node/*/bin/node \
    "$HOME"/.local/share/fnm/node-versions/*/installation/bin/node 2>/dev/null |
    sort -V | tail -1)
fi
[ -n "$NODE_BIN" ] && [ -x "$NODE_BIN" ] || exit 0

emit "$NODE_BIN" "$ORCA_DEV" work context
