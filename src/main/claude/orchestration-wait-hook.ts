import {
  createManagedCommandMatcher,
  getSharedManagedScriptPath,
  removeManagedCommands,
  writeManagedScript,
  type HookDefinition,
  type HooksConfig
} from '../agent-hooks/installer-utils'
import { buildPosixHookPayloadCapture } from '../agent-hooks/hook-stdin-contract'
import {
  ORCHESTRATION_WAKE_POLL_WINDOW_MS,
  ORCHESTRATION_WAKE_POLL_PATHNAME,
  WAKE_POLL_DELIVER_STATUS,
  WAKE_POLL_RECONNECT_STATUS,
  WAKE_POLL_RELEASE_STATUS,
  WAKE_POLL_REPOLL_STATUS
} from '../agent-hooks/orchestration-wake-poll'
import { POSIX_CLAUDE_CURL_FORM_ARGS } from './hook-orchestration-reply-script'

export const CLAUDE_ORCHESTRATION_WAIT_SCRIPT_FILE_NAME = 'claude-orchestration-wait.sh'

// Why: Stop re-arms after every turn; UserPromptSubmit and SessionStart cover a
// turn interrupted with Esc (no Stop) and a fresh or resumed session. All three
// wake an idle session through asyncRewake (verified on Claude Code 2.1.347).
export const CLAUDE_ORCHESTRATION_WAIT_EVENTS = [
  'Stop',
  'UserPromptSubmit',
  'SessionStart'
] as const

// Why: an expired waiter can't be re-armed until the next turn, so Claude must never time it out on its own; the script polls in a loop instead.
export const CLAUDE_ORCHESTRATION_WAIT_TIMEOUT_SECONDS = 86_400

const POLL_MAX_TIME_SECONDS = Math.ceil(ORCHESTRATION_WAKE_POLL_WINDOW_MS / 1000) + 20
// Why: after Orca says it is shutting down, retry long enough for a restarted Orca to come up (~2 min).
const RECONNECT_PAUSE_SECONDS = 2
const RECONNECT_ATTEMPTS = 60

/**
 * The asyncRewake waiter. Exit 2 with messages on stdout wakes Claude; every
 * other outcome (newer waiter, older Orca without the route, no Orca env,
 * Orca gone, parent claude gone) exits 0 silently so nothing shows on screen.
 */
export function getClaudeOrchestrationWaitScript(): string {
  return [
    '#!/bin/sh',
    ...buildPosixHookPayloadCapture(),
    // Why: Devin imports .claude hooks by default; its sessions are not Orca panes.
    'if [ -n "$DEVIN_PROJECT_DIR" ] || [ -z "$ORCA_PANE_KEY" ]; then',
    '  exit 0',
    'fi',
    // Why: Claude may run the hook through a wrapper shell; a SIGKILLed claude leaves that shell (and us) behind, so watch both levels.
    'orca_parent=$PPID',
    'orca_grandparent=$(ps -o ppid= -p "$orca_parent" 2>/dev/null | tr -d \' \')',
    'orca_alive() {',
    '  kill -0 "$orca_parent" 2>/dev/null || return 1',
    '  case "$orca_grandparent" in',
    '    ""|0|1) return 0 ;;',
    '  esac',
    '  kill -0 "$orca_grandparent" 2>/dev/null',
    '}',
    'orca_body=$(mktemp "${TMPDIR:-/tmp}/orca-wake.XXXXXX" 2>/dev/null) || exit 0',
    'orca_code="$orca_body.code"',
    'orca_curl=',
    'orca_reconnect=0',
    'orca_cleanup() {',
    '  if [ -n "$orca_curl" ]; then kill "$orca_curl" 2>/dev/null; fi',
    '  rm -f "$orca_body" "$orca_code"',
    '}',
    // Why: /exit, Ctrl+C and pane close signal the hook; drop the in-flight poll so no orphan curl lingers.
    "trap 'orca_cleanup; exit 0' TERM HUP INT",
    // Why: pause in the background so a TERM during the pause is handled at once.
    'orca_pause() {',
    '  sleep "$1" &',
    '  orca_curl=$!',
    '  wait "$orca_curl"',
    '  orca_curl=',
    '}',
    'while orca_alive; do',
    // Why: re-read the endpoint each loop so a restarted Orca (new port/token) is picked up.
    '  if [ -n "$ORCA_AGENT_HOOK_ENDPOINT" ] && [ -r "$ORCA_AGENT_HOOK_ENDPOINT" ]; then',
    '    . "$ORCA_AGENT_HOOK_ENDPOINT" 2>/dev/null || :',
    '  fi',
    '  if [ -z "$ORCA_AGENT_HOOK_PORT" ] || [ -z "$ORCA_AGENT_HOOK_TOKEN" ]; then',
    '    break',
    '  fi',
    `  printf '%s' "$payload" | curl -s -o "$orca_body" -w '%{http_code}' -X POST "http://127.0.0.1:\${ORCA_AGENT_HOOK_PORT}${ORCHESTRATION_WAKE_POLL_PATHNAME}" \\`,
    `    --connect-timeout 0.5 --max-time ${POLL_MAX_TIME_SECONDS} \\`,
    ...POSIX_CLAUDE_CURL_FORM_ARGS.slice(1).map((line) => `  ${line}`),
    '    --data-urlencode "payload@-" >"$orca_code" 2>/dev/null &',
    '  orca_curl=$!',
    '  wait "$orca_curl"',
    '  orca_curl=',
    '  orca_status=$(cat "$orca_code" 2>/dev/null)',
    '  case "$orca_status" in',
    // Why: Orca answers 204 only when a ~50s window ends; the pause keeps any early 204 from becoming a busy loop.
    `    ${WAKE_POLL_REPOLL_STATUS})`,
    '      orca_reconnect=0',
    '      orca_pause 1 ;;',
    `    ${WAKE_POLL_DELIVER_STATUS})`,
    // Why: an orphaned waiter must not print; Orca re-queues what no UserPromptSubmit confirms.
    '      if [ -s "$orca_body" ] && orca_alive; then',
    '        cat "$orca_body"',
    '        orca_cleanup',
    '        exit 2',
    '      fi',
    '      break ;;',
    `    ${WAKE_POLL_RELEASE_STATUS}) break ;;`,
    // Why: Orca is restarting; re-read the endpoint file and attach to the new instance.
    `    ${WAKE_POLL_RECONNECT_STATUS})`,
    `      orca_reconnect=${RECONNECT_ATTEMPTS}`,
    `      orca_pause ${RECONNECT_PAUSE_SECONDS} ;;`,
    // Why: 404 (older Orca), 403 (stale token) and connection errors stop quietly, unless Orca announced a restart.
    '    *)',
    '      if [ "$orca_reconnect" -gt 0 ]; then',
    '        orca_reconnect=$((orca_reconnect - 1))',
    `        orca_pause ${RECONNECT_PAUSE_SECONDS}`,
    '      else',
    '        break',
    '      fi ;;',
    '  esac',
    'done',
    'orca_cleanup',
    'exit 0',
    ''
  ].join('\n')
}

function isWaitCommand(command: string | undefined): boolean {
  return createManagedCommandMatcher(CLAUDE_ORCHESTRATION_WAIT_SCRIPT_FILE_NAME)(command)
}

export function removeClaudeOrchestrationWaitHooks(config: HooksConfig): {
  config: HooksConfig
  changed: boolean
} {
  const nextHooks = { ...config.hooks }
  let changed = false
  for (const [eventName, definitions] of Object.entries(nextHooks)) {
    if (!Array.isArray(definitions)) {
      continue
    }
    const cleaned = removeManagedCommands(definitions, isWaitCommand)
    if (JSON.stringify(cleaned) === JSON.stringify(definitions)) {
      continue
    }
    changed = true
    if (cleaned.length === 0) {
      delete nextHooks[eventName]
    } else {
      nextHooks[eventName] = cleaned
    }
  }
  return { config: { ...config, hooks: nextHooks }, changed }
}

export function applyClaudeOrchestrationWaitHooks(
  config: HooksConfig,
  command: string
): HooksConfig {
  const { config: cleanedConfig } = removeClaudeOrchestrationWaitHooks(config)
  const nextHooks = { ...cleanedConfig.hooks }
  for (const eventName of CLAUDE_ORCHESTRATION_WAIT_EVENTS) {
    const current = Array.isArray(nextHooks[eventName]) ? nextHooks[eventName] : []
    const definition: HookDefinition = {
      hooks: [
        {
          type: 'command',
          command,
          asyncRewake: true,
          timeout: CLAUDE_ORCHESTRATION_WAIT_TIMEOUT_SECONDS
        }
      ]
    }
    nextHooks[eventName] = [...current, definition]
  }
  return { ...cleanedConfig, hooks: nextHooks }
}

/**
 * Whether Orca installs the waiter hook where this terminal runs: local macOS and Linux only.
 * SSH remotes get the status hook alone, and WSL terminals belong to a Windows host.
 */
export function hostInstallsClaudeWaiterHook(host: {
  platform: NodeJS.Platform
  connectionId: string | null
}): boolean {
  return host.platform !== 'win32' && !host.connectionId
}

/** Writes the waiter script and registers it; Windows gets none and keeps terminal delivery. */
export function installClaudeOrchestrationWaitHooks(
  config: HooksConfig,
  toHookCommand: (scriptPath: string) => string
): HooksConfig {
  // Why: the waiter is a POSIX long-poll loop; a pane that never polls falls back to terminal delivery, so nothing is lost.
  if (!hostInstallsClaudeWaiterHook({ platform: process.platform, connectionId: null })) {
    return removeClaudeOrchestrationWaitHooks(config).config
  }
  const scriptPath = getSharedManagedScriptPath(CLAUDE_ORCHESTRATION_WAIT_SCRIPT_FILE_NAME)
  writeManagedScript(scriptPath, getClaudeOrchestrationWaitScript())
  return applyClaudeOrchestrationWaitHooks(config, toHookCommand(scriptPath))
}
