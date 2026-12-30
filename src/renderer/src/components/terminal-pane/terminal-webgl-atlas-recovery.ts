import {
  refreshAllTerminalPanes,
  resetAndRefreshAllTerminalWebglAtlases
} from '@/lib/pane-manager/pane-manager-registry'

const RECOVERY_DELAYS_MS = [120, 500]

function scheduleNextFrame(callback: () => void): void {
  if (typeof globalThis.requestAnimationFrame === 'function') {
    globalThis.requestAnimationFrame(callback)
    return
  }
  globalThis.setTimeout(callback, 0)
}

function resetAtlasesAndRefreshPanes(): void {
  try {
    // Why: the glyph atlas is shared across same-config terminals, so the
    // recovery reset must be followed by repainting each rebuilt render model.
    resetAndRefreshAllTerminalWebglAtlases()
  } catch {
    /* ignore - terminal pane may have unmounted after scheduling recovery */
  }
}

function refreshPanes(): void {
  try {
    refreshAllTerminalPanes()
  } catch {
    /* ignore - terminal pane may have unmounted after scheduling recovery */
  }
}

type RecoveryBurst = {
  run: () => void
  timers: ReturnType<typeof setTimeout>[]
}

// Why: separate bursts so a tab reveal never cancels an image paste's pending atlas rebuilds.
const imagePasteBurst: RecoveryBurst = { run: resetAtlasesAndRefreshPanes, timers: [] }
const tabRevealBurst: RecoveryBurst = { run: refreshPanes, timers: [] }

function scheduleRecoveryBurst(burst: RecoveryBurst): void {
  // Why: every wipe re-rasterizes every visible glyph into fresh atlas pages
  // (2D canvases in the renderer's native heap). Rapid repeats used to stack
  // a full 3-pass burst each; the trailing passes of an earlier burst are
  // redundant once a newer burst of the same kind covers the same paint window.
  for (const timer of burst.timers) {
    globalThis.clearTimeout(timer)
  }
  burst.timers = []
  scheduleNextFrame(() => burst.run())
  for (const delayMs of RECOVERY_DELAYS_MS) {
    const timer = globalThis.setTimeout(() => {
      burst.timers = burst.timers.filter((t) => t !== timer)
      burst.run()
    }, delayMs)
    burst.timers.push(timer)
  }
}

export function scheduleImagePasteWebglAtlasRecovery(): void {
  // Why: image chips can redraw after bracketed paste parsing, so cover the
  // short post-paste paint window with a few cheap atlas rebuilds. Paste is a
  // one-shot event, so recover immediately rather than debouncing.
  scheduleRecoveryBurst(imagePasteBurst)
}

export function scheduleTabRevealPaneRefresh(): void {
  // Why: a tab reveal repaints over its paint window but does not wipe the
  // shared atlas — the wipe blanked every terminal while glyphs re-rasterized
  // (the reveal flicker); the settled reveal repaint still resets once.
  scheduleRecoveryBurst(tabRevealBurst)
}
