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
  ORCHESTRATION_PERMISSION_PATHNAME,
  PERMISSION_HOLD_DECISION_STATUS,
  PERMISSION_HOLD_HOOK_TIMEOUT_SECONDS,
  PERMISSION_HOLD_SCRIPT_MAX_TIME_SECONDS
} from '../agent-hooks/orchestration-permission-hold'
import { POSIX_CLAUDE_CURL_FORM_ARGS } from './hook-orchestration-reply-script'
import {
  installClaudeOrchestrationWaitHooks,
  removeClaudeOrchestrationWaitHooks
} from './orchestration-wait-hook'

export const CLAUDE_PERMISSION_WAIT_SCRIPT_FILE_NAME = 'claude-permission-wait.sh'

/**
 * Lets a dispatched worker's coordinator answer its permission prompt (59 PR-5).
 * Prints a decision only on HTTP 200; an older Orca (404), no Orca, a refused
 * connection, a hold that ends unanswered or a SIGTERM (Esc, No, hook timeout)
 * all exit 0 silently, which leaves Claude's own prompt as it is.
 */
export function getClaudePermissionWaitScript(): string {
  return [
    '#!/bin/sh',
    ...buildPosixHookPayloadCapture(),
    // Why: Devin imports .claude hooks by default; its sessions are not Orca panes.
    'if [ -n "$DEVIN_PROJECT_DIR" ] || [ -z "$ORCA_PANE_KEY" ]; then',
    '  exit 0',
    'fi',
    // Why: question cards are never held; skip the round trip (the server checks again).
    'case "$payload" in',
    `  *'"tool_name":"AskUserQuestion"'*|*'"tool_name": "AskUserQuestion"'*) exit 0 ;;`,
    'esac',
    'if [ -n "$ORCA_AGENT_HOOK_ENDPOINT" ] && [ -r "$ORCA_AGENT_HOOK_ENDPOINT" ]; then',
    '  . "$ORCA_AGENT_HOOK_ENDPOINT" 2>/dev/null || :',
    'fi',
    'if [ -z "$ORCA_AGENT_HOOK_PORT" ] || [ -z "$ORCA_AGENT_HOOK_TOKEN" ]; then',
    '  exit 0',
    'fi',
    'orca_body=$(mktemp "${TMPDIR:-/tmp}/orca-permission.XXXXXX" 2>/dev/null) || exit 0',
    'orca_code="$orca_body.code"',
    'orca_curl=',
    'orca_cleanup() {',
    '  if [ -n "$orca_curl" ]; then kill "$orca_curl" 2>/dev/null; fi',
    '  rm -f "$orca_body" "$orca_code"',
    '}',
    // Why: Esc or No sends SIGTERM (2.1.352); dropping the curl closes the socket, which tells Orca the human answered.
    "trap 'orca_cleanup; exit 0' TERM HUP INT",
    `printf '%s' "$payload" | curl -s -o "$orca_body" -w '%{http_code}' -X POST "http://127.0.0.1:\${ORCA_AGENT_HOOK_PORT}${ORCHESTRATION_PERMISSION_PATHNAME}" \\`,
    `  --connect-timeout 0.5 --max-time ${PERMISSION_HOLD_SCRIPT_MAX_TIME_SECONDS} \\`,
    ...POSIX_CLAUDE_CURL_FORM_ARGS.slice(1),
    '  --data-urlencode "payload@-" >"$orca_code" 2>/dev/null &',
    // Why: wait in the background so the TERM trap runs at once instead of after curl returns.
    'orca_curl=$!',
    'wait "$orca_curl"',
    'orca_curl=',
    `if [ "$(cat "$orca_code" 2>/dev/null)" = "${PERMISSION_HOLD_DECISION_STATUS}" ] && [ -s "$orca_body" ]; then`,
    '  cat "$orca_body"',
    'fi',
    'orca_cleanup',
    'exit 0',
    ''
  ].join('\n')
}

function isPermissionWaitCommand(command: string | undefined): boolean {
  return createManagedCommandMatcher(CLAUDE_PERMISSION_WAIT_SCRIPT_FILE_NAME)(command)
}

export function removeClaudePermissionWaitHooks(config: HooksConfig): {
  config: HooksConfig
  changed: boolean
} {
  const nextHooks = { ...config.hooks }
  let changed = false
  for (const [eventName, definitions] of Object.entries(nextHooks)) {
    if (!Array.isArray(definitions)) {
      continue
    }
    const cleaned = removeManagedCommands(definitions, isPermissionWaitCommand)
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

export function applyClaudePermissionWaitHooks(config: HooksConfig, command: string): HooksConfig {
  const { config: cleanedConfig } = removeClaudePermissionWaitHooks(config)
  const nextHooks = { ...cleanedConfig.hooks }
  const current = Array.isArray(nextHooks.PermissionRequest) ? nextHooks.PermissionRequest : []
  const definition: HookDefinition = {
    matcher: '*',
    hooks: [{ type: 'command', command, timeout: PERMISSION_HOLD_HOOK_TIMEOUT_SECONDS }]
  }
  nextHooks.PermissionRequest = [...current, definition]
  return { ...cleanedConfig, hooks: nextHooks }
}

/** Writes the hold script and registers it; Windows gets none, so its prompts stay human-only. */
export function installClaudePermissionWaitHooks(
  config: HooksConfig,
  toHookCommand: (scriptPath: string) => string
): HooksConfig {
  // Why: POSIX only, like the idle waiter; without the hook nothing is held and the prompt is the human's.
  if (process.platform === 'win32') {
    return removeClaudePermissionWaitHooks(config).config
  }
  const scriptPath = getSharedManagedScriptPath(CLAUDE_PERMISSION_WAIT_SCRIPT_FILE_NAME)
  writeManagedScript(scriptPath, getClaudePermissionWaitScript())
  return applyClaudePermissionWaitHooks(config, toHookCommand(scriptPath))
}

/** Installs both orchestration hooks Claude gets: the idle waiter and the permission hold. */
export function installClaudeOrchestrationHooks(
  config: HooksConfig,
  toHookCommand: (scriptPath: string) => string
): HooksConfig {
  return installClaudePermissionWaitHooks(
    installClaudeOrchestrationWaitHooks(config, toHookCommand),
    toHookCommand
  )
}

export function removeClaudeOrchestrationHooks(config: HooksConfig): {
  config: HooksConfig
  changed: boolean
} {
  const waiter = removeClaudeOrchestrationWaitHooks(config)
  const permission = removeClaudePermissionWaitHooks(waiter.config)
  return { config: permission.config, changed: waiter.changed || permission.changed }
}
