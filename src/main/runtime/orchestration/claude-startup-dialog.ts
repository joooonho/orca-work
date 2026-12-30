export type ClaudeStartupDialog = 'trust' | 'startup-menu'

// Why: a live dialog ends on its key footer; the same words quoted in a reply do not.
const DIALOG_FOOTER_RE =
  /^(?:enter to confirm · esc to (?:cancel|exit)|space to select · esc to reject all)$/
const TRUST_CHOICE_RE = /^(?:[❯›]\s*)?(?:\d+\.\s*)?yes, i trust this folder$/
const TRUST_CHOICE_ROWS = 6
const STARTUP_MENU_RE =
  /new mcp servers? found|detected a custom api key|running in bypass permissions mode|allow external claude\.md file imports/

/** The Claude dialog that owns a just-started terminal, or null when the screen shows anything else. */
export function findClaudeStartupDialog(
  screenLines: readonly string[]
): ClaudeStartupDialog | null {
  const lines = screenLines
    .flatMap((line) => line.split('\n'))
    .map((line) => line.trim().toLowerCase())
    .filter(Boolean)
  if (!DIALOG_FOOTER_RE.test(lines.at(-1) ?? '')) {
    return null
  }
  if (lines.slice(-TRUST_CHOICE_ROWS, -1).some((line) => TRUST_CHOICE_RE.test(line))) {
    return 'trust'
  }
  return lines.some((line) => STARTUP_MENU_RE.test(line)) ? 'startup-menu' : null
}
