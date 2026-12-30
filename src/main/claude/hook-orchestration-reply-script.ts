import {
  ORCHESTRATION_HOOK_DELIVERY_EVENTS,
  ORCHESTRATION_HOOK_DELIVERY_FIELD
} from '../agent-hooks/orchestration-hook-response'

// Why: Claude reads a hook's stdout as context or a decision. Only the
// receiver's reply to these events may reach stdout; echoing a reply to
// PreToolUse/PermissionRequest could alter a permission decision.

export const POSIX_CLAUDE_CURL_FORM_ARGS: readonly string[] = [
  '  --connect-timeout 0.5 --max-time 1.5 \\',
  '  -H "Content-Type: application/x-www-form-urlencoded" \\',
  '  -H "X-Orca-Agent-Hook-Token: ${ORCA_AGENT_HOOK_TOKEN}" \\',
  '  --data-urlencode "paneKey=${ORCA_PANE_KEY}" \\',
  '  --data-urlencode "tabId=${ORCA_TAB_ID}" \\',
  '  --data-urlencode "launchToken=${ORCA_AGENT_LAUNCH_TOKEN}" \\',
  '  --data-urlencode "worktreeId=${ORCA_WORKTREE_ID}" \\',
  '  --data-urlencode "env=${ORCA_AGENT_HOOK_ENV}" \\',
  '  --data-urlencode "version=${ORCA_AGENT_HOOK_VERSION}" \\'
]

// Why: Claude posts compact JSON; a nested string can't contain `name":"` unescaped,
// so these globs only match the top-level event name. A miss just skips the opt-in.
function buildPosixDeliveryEventPatterns(): string {
  return ORCHESTRATION_HOOK_DELIVERY_EVENTS.flatMap((event) => [
    `*'"hook_event_name":"${event}"'*`,
    `*'"hook_event_name": "${event}"'*`
  ]).join('|')
}

export function buildPosixClaudeOrchestrationReplyPost(): string[] {
  return [
    'orca_hook_delivery=0',
    'case "$payload" in',
    `  ${buildPosixDeliveryEventPatterns()}) orca_hook_delivery=1 ;;`,
    'esac',
    // Why: paths can hold quotes/newlines, so hand-building JSON in shell is unsafe; post the raw payload + metadata as form fields for the receiver to parse.
    // Why: pipe payload to curl stdin (`payload@-`), not an inline arg, so large tool output stays off the command line (EDR false positives).
    // Why: capture instead of streaming so a timeout's partial body is dropped; -f keeps HTTP error pages off stdout.
    'orca_hook_reply=$(printf \'%s\' "$payload" | curl -sf -X POST "http://127.0.0.1:${ORCA_AGENT_HOOK_PORT}/hook/claude" \\',
    ...POSIX_CLAUDE_CURL_FORM_ARGS,
    `  --data-urlencode "${ORCHESTRATION_HOOK_DELIVERY_FIELD}=\${orca_hook_delivery}" \\`,
    '  --data-urlencode "payload@-" 2>/dev/null) || orca_hook_reply=\'\'',
    'if [ "$orca_hook_delivery" = 1 ] && [ -n "$orca_hook_reply" ]; then',
    '  printf \'%s\\n\' "$orca_hook_reply"',
    'fi'
  ]
}

// Why: batch streams stdin straight to curl and can't inspect the event name,
// so the receiver is the gate there — it only answers the three delivery events.
export function buildWindowsClaudeOrchestrationReplyPostCommand(): string {
  return [
    '"%SystemRoot%\\System32\\curl.exe" -sf -X POST',
    '"http://127.0.0.1:%ORCA_AGENT_HOOK_PORT%/hook/claude"',
    '--connect-timeout 0.5 --max-time 1.5',
    '-H "Content-Type: application/x-www-form-urlencoded"',
    '-H "X-Orca-Agent-Hook-Token: %ORCA_AGENT_HOOK_TOKEN%"',
    '--data-urlencode "paneKey=%ORCA_PANE_KEY%"',
    '--data-urlencode "tabId=%ORCA_TAB_ID%"',
    '--data-urlencode "launchToken=%ORCA_AGENT_LAUNCH_TOKEN%"',
    '--data-urlencode "worktreeId=%ORCA_WORKTREE_ID%"',
    '--data-urlencode "env=%ORCA_AGENT_HOOK_ENV%"',
    '--data-urlencode "version=%ORCA_AGENT_HOOK_VERSION%"',
    `--data-urlencode "${ORCHESTRATION_HOOK_DELIVERY_FIELD}=1"`,
    '--data-urlencode "payload@-"',
    '2>nul'
  ].join(' ')
}
