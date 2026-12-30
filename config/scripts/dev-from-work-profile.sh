#!/usr/bin/env bash
# Launch `pnpm dev` against a copy of a work profile's data, so the dev build
# opens the same projects, works and worktrees you use day to day.
#
# Both profiles must be named; there are no defaults, because which profile is
# "work" changes over time and a wrong guess overwrites the data you work in.
# The source is only ever read. The copy is replaced on every launch, after the
# previous copy is moved aside to <copy>.bak-<timestamp> without its caches.
# Only the newest backup is kept, plus any that holds data newer than the source.
#
# Usage:
#   ./config/scripts/dev-from-work-profile.sh --from <work profile> --to <copy>
#   ./config/scripts/dev-from-work-profile.sh --from <work profile> --to <copy> --no-copy
#   pnpm dev:from-work --from <work profile> --to <copy>
set -euo pipefail

# Written into every copy this script makes; a folder without it is never overwritten.
MARKER=.orca-dev-copy

usage() {
  echo "Usage: $0 --from <work profile dir> --to <copy dir> [--no-copy]" >&2
}

WORK_PROFILE=""
DEV_PROFILE=""
COPY=1
while [[ $# -gt 0 ]]; do
  case "$1" in
    --from) WORK_PROFILE="${2:-}"; shift 2 || { usage; exit 2; } ;;
    --to) DEV_PROFILE="${2:-}"; shift 2 || { usage; exit 2; } ;;
    --no-copy) COPY=0; shift ;;
    -h|--help)
      sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'
      exit 0 ;;
    *)
      echo "Unknown argument: $1" >&2
      usage
      exit 2 ;;
  esac
done

if [[ -z "$WORK_PROFILE" || -z "$DEV_PROFILE" ]]; then
  echo "[dev-from-work] both --from and --to are required; there are no default profiles" >&2
  usage
  exit 2
fi

if [[ ! -d "$WORK_PROFILE" ]]; then
  echo "[dev-from-work] work profile not found: $WORK_PROFILE" >&2
  exit 1
fi
WORK_PROFILE="$(cd "$WORK_PROFILE" && pwd -P)"
if [[ -d "$DEV_PROFILE" ]]; then
  DEV_PROFILE="$(cd "$DEV_PROFILE" && pwd -P)"
else
  DEV_PROFILE="$(cd "$(dirname "$DEV_PROFILE")" && pwd -P)/$(basename "$DEV_PROFILE")"
fi
case "$DEV_PROFILE/" in
  "$WORK_PROFILE/"*)
    echo "[dev-from-work] the copy must not be the work profile or inside it" >&2
    exit 1 ;;
esac
case "$WORK_PROFILE/" in
  "$DEV_PROFILE/"*)
    echo "[dev-from-work] the work profile must not be inside the copy" >&2
    exit 1 ;;
esac

# A running app holds these files open and rewrites them at quit, so copying
# from or into a live profile yields a torn snapshot. The profile path is set
# in-process by app.setPath and never appears on argv, and macOS Electron does
# not leave a SingletonLock, so the runtime pointer's pid is the signal — tested
# for liveness, because a crashed app leaves the file behind.
assert_not_running() {
  local profile="$1" label="$2" pointer="$1/orca-runtime.json" pid
  [[ -f "$pointer" ]] || return 0
  pid=$(sed -n 's/.*"pid"[[:space:]]*:[[:space:]]*\([0-9]\{1,\}\).*/\1/p' "$pointer" | head -1)
  [[ -n "$pid" ]] || return 0
  if kill -0 "$pid" 2>/dev/null; then
    echo "[dev-from-work] the $label app is running (pid $pid) — quit it first" >&2
    echo "[dev-from-work] profile: $profile" >&2
    exit 1
  fi
}

# Chromium rebuilds these on launch, and they dwarf the real data (1.2GB of Cache against 3MB).
CACHES=(Cache 'Code Cache' GPUCache DawnGraphiteCache DawnWebGPUCache 'Shared Dictionary')

# True when the folder has an orca-data.json newer than the source's, or one the source lacks.
holds_newer_data() {
  local dir="$1" file source
  while IFS= read -r file; do
    source="$WORK_PROFILE/${file#"$dir"/}"
    if [[ ! -f "$source" || "$file" -nt "$source" ]]; then
      return 0
    fi
  done < <(find "$dir" -maxdepth 3 -name orca-data.json -type f)
  return 1
}

# Why: a folder this script never made, or one the source has no data for, is not a copy to replace.
assert_safe_to_replace() {
  [[ -d "$DEV_PROFILE" ]] || return 0
  [[ -n "$(ls -A "$DEV_PROFILE")" ]] || return 0
  if [[ ! -f "$DEV_PROFILE/$MARKER" ]]; then
    echo "[dev-from-work] $DEV_PROFILE is not a copy made by this script (no $MARKER) — refusing to overwrite it" >&2
    exit 1
  fi
  local copy
  while IFS= read -r copy; do
    if [[ ! -f "$WORK_PROFILE/${copy#"$DEV_PROFILE"/}" ]]; then
      echo "[dev-from-work] the work profile has no ${copy#"$DEV_PROFILE"/} — refusing to overwrite the copy's" >&2
      exit 1
    fi
  done < <(find "$DEV_PROFILE" -maxdepth 3 -name orca-data.json -type f)
}

remove_caches() {
  local names=(-name "${CACHES[0]}") name
  for name in "${CACHES[@]:1}"; do
    names+=(-o -name "$name")
  done
  find "$1" -maxdepth 3 -type d \( "${names[@]}" \) -prune -exec rm -rf {} +
}

# Why: a used copy is newer than its source, so refreshing moves it aside instead of refusing,
# and a backup is deleted only when the source holds everything it does.
prune_backups() {
  local keep="$1" old
  for old in "$DEV_PROFILE".bak-*; do
    [[ -d "$old" && "$old" != "$keep" && -f "$old/$MARKER" ]] || continue
    if holds_newer_data "$old"; then
      echo "[dev-from-work] keeping $old: it holds data newer than the work profile"
      continue
    fi
    rm -rf -- "$old"
  done
}

assert_not_running "$WORK_PROFILE" "work"
assert_not_running "$DEV_PROFILE" "dev"

if [[ "$COPY" -eq 1 ]]; then
  assert_safe_to_replace
  if [[ -d "$DEV_PROFILE" && -n "$(ls -A "$DEV_PROFILE")" ]]; then
    if holds_newer_data "$DEV_PROFILE"; then
      echo "[dev-from-work] the copy was used since it was made; its data stays in the backup"
    fi
    BACKUP="$DEV_PROFILE.bak-$(date +%Y%m%d-%H%M%S)"
    SUFFIX=1
    while [[ -e "$BACKUP" ]]; do
      BACKUP="$DEV_PROFILE.bak-$(date +%Y%m%d-%H%M%S)-$SUFFIX"
      SUFFIX=$((SUFFIX + 1))
    done
    echo "[dev-from-work] moving the previous copy to $BACKUP"
    mv -- "$DEV_PROFILE" "$BACKUP"
    remove_caches "$BACKUP"
    prune_backups "$BACKUP"
  fi

  # Besides the caches, the runtime pointer is this install's socket — copying
  # it would aim the orca CLI at the work app.
  DISPOSABLE=(
    "${CACHES[@]}"
    blob_storage logs 'Local Storage' 'Session Storage' Partitions
    orca-runtime.json DevToolsActivePort
    SingletonLock SingletonCookie SingletonSocket
  )

  echo "[dev-from-work] copying $WORK_PROFILE -> $DEV_PROFILE"
  mkdir -p "$DEV_PROFILE"
  EXCLUDE=()
  for entry in "${DISPOSABLE[@]}"; do
    EXCLUDE+=(--exclude="$entry")
  done
  rsync -a "${EXCLUDE[@]}" --exclude='orca-data.json.bak*' --exclude="$MARKER" \
    "$WORK_PROFILE"/ "$DEV_PROFILE"/
  printf 'source=%s\ncopiedAt=%s\n' "$WORK_PROFILE" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    > "$DEV_PROFILE/$MARKER"
  echo "[dev-from-work] copied $(du -sh "$DEV_PROFILE" | cut -f1)"
else
  if [[ ! -f "$DEV_PROFILE/$MARKER" ]]; then
    echo "[dev-from-work] $DEV_PROFILE is not a copy made by this script (no $MARKER)" >&2
    exit 1
  fi
  echo "[dev-from-work] reusing existing $DEV_PROFILE"
fi

# Why: without this the dev build falls back to its default profile, not the copy.
export ORCA_DEV_USER_DATA_PATH="$DEV_PROFILE"
exec pnpm dev
