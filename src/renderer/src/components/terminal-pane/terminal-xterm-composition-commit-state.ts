import type { Terminal } from '@xterm/xterm'

type XtermCompositionHelperInternals = {
  _isSendingComposition?: unknown
}

type XtermCoreInternals = {
  _core?: { _compositionHelper?: XtermCompositionHelperInternals }
}

/**
 * True between xterm's compositionend and the deferred finalizer that reads the
 * committed text back out of the helper textarea.
 */
export function isXtermCompositionCommitPending(terminal: Terminal): boolean {
  // Why: xterm exposes no public commit-pending signal; the field name is pinned by
  // terminal-xterm-composition-commit-state.test.ts against the pinned xterm build.
  const helper = (terminal as unknown as XtermCoreInternals)._core?._compositionHelper
  return helper?._isSendingComposition === true
}
