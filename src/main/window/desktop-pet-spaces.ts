import { app, screen, type BrowserWindow } from 'electron'

/** Keep the pet on top of everything and on every Space / full-screen app. */
export function pinAcrossSpaces(window: BrowserWindow): void {
  if (window.isDestroyed()) {
    return
  }
  window.setAlwaysOnTop(true, 'screen-saver')
  window.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true
  })
}

/**
 * Why: on macOS, app activation / main-window focus / display changes can
 * reorder windows or reset the Space collection behavior, so the pet vanished
 * after a desktop switch. Reapply pinning (and re-show if it isn't meant to be
 * hidden) on those events. No-op on other platforms.
 */
export function installMacSpacesKeepAlive(
  window: BrowserWindow,
  isIntentionallyHidden: () => boolean
): void {
  if (process.platform !== 'darwin') {
    return
  }
  const refresh = (): void => {
    if (window.isDestroyed()) {
      return
    }
    pinAcrossSpaces(window)
    if (!isIntentionallyHidden() && !window.isVisible()) {
      window.showInactive()
    }
  }
  const appEvents = [
    'activate',
    'browser-window-focus',
    'did-become-active',
    'did-resign-active'
  ] as const
  for (const event of appEvents) {
    app.on(event as 'activate', refresh)
  }
  const screenEvents = ['display-added', 'display-removed', 'display-metrics-changed'] as const
  for (const event of screenEvents) {
    screen.on(event as 'display-added', refresh)
  }
  window.on('closed', () => {
    for (const event of appEvents) {
      app.removeListener(event as 'activate', refresh)
    }
    for (const event of screenEvents) {
      screen.removeListener(event as 'display-added', refresh)
    }
  })
}
