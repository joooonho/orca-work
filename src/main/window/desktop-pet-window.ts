import { BrowserWindow, Menu, screen, type BrowserWindowConstructorOptions } from 'electron'
import { join } from 'node:path'
import { is } from '@electron-toolkit/utils'
import type { Store } from '../persistence'
import { installPrivilegedWindowNavigationPolicy } from './privileged-window-navigation'
import { installMacSpacesKeepAlive, pinAcrossSpaces } from './desktop-pet-spaces'
import {
  PET_COMPACT_SIZE,
  clampToArea,
  cursorOverSprite,
  homePosition,
  needsCursorHitTestFallback,
  panelLayout,
  type PetPoint,
  type Rect
} from './desktop-pet-geometry'

export {
  PET_COMPACT_SIZE,
  PET_PANEL_SIZE,
  clampToArea,
  cursorOverSprite,
  homePosition,
  needsCursorHitTestFallback,
  panelLayout,
  type PetPoint,
  type Rect
} from './desktop-pet-geometry'

const PET_PARTITION = 'orca-desktop-pet'

/**
 * BrowserWindow options for the desktop pet: transparent, frameless, on top of
 * every app, hidden from dock / task switcher / taskbar, never focus-stealing.
 */
export function desktopPetWindowOptions(
  position: PetPoint,
  platform: NodeJS.Platform = process.platform
): BrowserWindowConstructorOptions {
  return {
    // Why: on macOS a regular NSWindow belongs to one Space and drops behind
    // full-screen apps when the user switches desktops. An NSPanel
    // (non-activating) joins every Space incl. full-screen ones and never
    // activates the app, so the pet stays visible and doesn't steal focus.
    ...(platform === 'darwin' ? { type: 'panel' as const, hiddenInMissionControl: true } : {}),
    x: Math.round(position.x),
    y: Math.round(position.y),
    width: PET_COMPACT_SIZE.width,
    height: PET_COMPACT_SIZE.height,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: true,
    alwaysOnTop: true,
    title: 'Orca Pet',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      partition: PET_PARTITION,
      webviewTag: false,
      backgroundThrottling: false
    }
  }
}

let petWindow: BrowserWindow | null = null
let spriteRect: Rect | null = null
let hitTestTimer: ReturnType<typeof setInterval> | null = null
let ignoringMouse = true
let compactPos: PetPoint | null = null
let panelOpen = false
let hiddenUntilAttention = false

export function getDesktopPetWindow(): BrowserWindow | null {
  return petWindow && !petWindow.isDestroyed() && !petWindow.webContents.isDestroyed()
    ? petWindow
    : null
}

export function isDesktopPetRenderer(sender: Electron.WebContents): boolean {
  return getDesktopPetWindow()?.webContents === sender
}

function primaryWorkArea(): Rect {
  return screen.getPrimaryDisplay().workArea
}

function workAreaFor(point: PetPoint): Rect {
  return screen.getDisplayNearestPoint({
    x: Math.round(point.x + PET_COMPACT_SIZE.width / 2),
    y: Math.round(point.y + PET_COMPACT_SIZE.height / 2)
  }).workArea
}

function restoredPosition(store: Store): PetPoint {
  const saved = store.getUI().desktopPetPosition
  if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') {
    return clampToArea(saved, PET_COMPACT_SIZE, workAreaFor(saved))
  }
  return homePosition(primaryWorkArea())
}

export function openDesktopPet(store: Store): BrowserWindow {
  const existing = getDesktopPetWindow()
  if (existing) {
    return existing
  }
  compactPos = restoredPosition(store)
  panelOpen = false
  hiddenUntilAttention = false
  const window = new BrowserWindow(desktopPetWindowOptions(compactPos))
  installPrivilegedWindowNavigationPolicy(window.webContents)
  window.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) =>
    callback(false)
  )
  window.webContents.session.setPermissionCheckHandler(() => false)
  // Above full-screen apps and on every Space.
  pinAcrossSpaces(window)
  installMacSpacesKeepAlive(window, () => hiddenUntilAttention)
  // Click-through until the pointer is over the sprite (renderer toggles).
  window.setIgnoreMouseEvents(true, { forward: true })
  window.once('ready-to-show', () => {
    if (!window.isDestroyed()) {
      window.showInactive()
      // Why: macOS can reset the collection behavior on first order-in.
      pinAcrossSpaces(window)
    }
  })
  window.on('closed', () => {
    if (petWindow === window) {
      petWindow = null
      stopCursorHitTest()
    }
  })
  petWindow = window
  ignoringMouse = true
  if (needsCursorHitTestFallback()) {
    startCursorHitTest()
  }
  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(`${process.env.ELECTRON_RENDERER_URL}/pet.html`)
  } else {
    void window.loadFile(join(__dirname, '../renderer/pet.html'))
  }
  return window
}

export function closeDesktopPet(): void {
  const window = getDesktopPetWindow()
  if (window) {
    window.close()
  }
  petWindow = null
}

export function setDesktopPetIgnoreMouse(ignore: boolean): void {
  if (ignore === ignoringMouse && getDesktopPetWindow()) {
    return
  }
  ignoringMouse = ignore
  getDesktopPetWindow()?.setIgnoreMouseEvents(ignore, { forward: true })
}

export function setDesktopPetSpriteRect(rect: Rect): void {
  spriteRect = rect
}

function startCursorHitTest(): void {
  stopCursorHitTest()
  hitTestTimer = setInterval(() => {
    const window = getDesktopPetWindow()
    if (!window || !window.isVisible() || panelOpen) {
      return
    }
    const over = cursorOverSprite(screen.getCursorScreenPoint(), window.getBounds(), spriteRect)
    setDesktopPetIgnoreMouse(!over)
  }, 80)
}

function stopCursorHitTest(): void {
  if (hitTestTimer) {
    clearInterval(hitTestTimer)
    hitTestTimer = null
  }
}

/** Move the compact pet (wander / drag). Ignored while the panel is open. */
export function moveDesktopPet(point: PetPoint): void {
  const window = getDesktopPetWindow()
  if (!window || panelOpen) {
    return
  }
  // Clamp against the display under the target so dragging crosses monitors.
  compactPos = clampToArea(point, PET_COMPACT_SIZE, workAreaFor(point))
  window.setBounds({ ...compactPos, ...PET_COMPACT_SIZE })
}

export function persistDesktopPetPosition(store: Store): void {
  if (compactPos) {
    store.updateUI({ desktopPetPosition: { ...compactPos } })
  }
}

export function goHomeDesktopPet(store: Store): void {
  setDesktopPetPanel(false)
  moveDesktopPet(homePosition(primaryWorkArea()))
  persistDesktopPetPosition(store)
  getDesktopPetWindow()?.webContents.send('desktopPet:geometry', getDesktopPetGeometry())
}

export function getDesktopPetGeometry(): {
  bounds: Rect
  workArea: Rect
} | null {
  const window = getDesktopPetWindow()
  if (!window || !compactPos) {
    return null
  }
  return {
    bounds: { ...compactPos, ...PET_COMPACT_SIZE },
    workArea: workAreaFor(compactPos)
  }
}

export function setDesktopPetPanel(open: boolean): {
  petOffset: PetPoint
  panelAbove: boolean
} {
  const window = getDesktopPetWindow()
  const fallback = { petOffset: { x: 0, y: 0 }, panelAbove: true }
  if (!window || !compactPos) {
    return fallback
  }
  panelOpen = open
  if (!open) {
    window.setBounds({ ...compactPos, ...PET_COMPACT_SIZE })
    setDesktopPetIgnoreMouse(true)
    return fallback
  }
  const layout = panelLayout(compactPos, workAreaFor(compactPos))
  window.setBounds(layout.bounds)
  setDesktopPetIgnoreMouse(false)
  return { petOffset: layout.petOffset, panelAbove: layout.panelAbove }
}

/** Hide until something needs the user (or the next app launch / toggle). */
export function hideDesktopPetUntilAttention(): void {
  setDesktopPetPanel(false)
  hiddenUntilAttention = true
  getDesktopPetWindow()?.hide()
}

export function noteDesktopPetAttention(attention: number): void {
  const window = getDesktopPetWindow()
  if (window && hiddenUntilAttention && attention > 0) {
    hiddenUntilAttention = false
    window.showInactive()
    pinAcrossSpaces(window)
  }
}

export function showDesktopPetContextMenu(
  labels: { hide: string; home: string; quit: string },
  actions: { home: () => void; quit: () => void }
): void {
  const window = getDesktopPetWindow()
  if (!window) {
    return
  }
  Menu.buildFromTemplate([
    { label: labels.hide, click: () => hideDesktopPetUntilAttention() },
    { label: labels.home, click: actions.home },
    { type: 'separator' },
    { label: labels.quit, click: actions.quit }
  ]).popup({ window })
}
