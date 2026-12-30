import { app, ipcMain } from 'electron'
import type { Store } from '../persistence'
import {
  closeDesktopPet,
  getDesktopPetGeometry,
  getDesktopPetWindow,
  goHomeDesktopPet,
  isDesktopPetRenderer,
  moveDesktopPet,
  noteDesktopPetAttention,
  openDesktopPet,
  persistDesktopPetPosition,
  setDesktopPetIgnoreMouse,
  setDesktopPetPanel,
  setDesktopPetSpriteRect,
  showDesktopPetContextMenu
} from '../window/desktop-pet-window'
import { safelyRevealWindow } from '../window/focus-existing-window'
import { getTrustedUIRendererWindow, isTrustedUIRenderer, sendToTrustedUIRenderer } from './ui'
import { isDesktopPetSnapshot, type DesktopPetSnapshot } from '../../shared/desktop-pet-snapshot'
import { DESKTOP_PET_BUILTIN_SKIN_ID, isSafeSkinId } from '../../shared/desktop-pet-skin'
import { isDashboardRevealAgentArgs } from './dashboard-payload-validation'
import { registerDesktopPetSkinHandlers } from './desktop-pet-skins'
import { loadResolvedSkin } from '../desktop-pet/skin-store'

let lastSnapshot: DesktopPetSnapshot | null = null

function isEnabled(store: Store): boolean {
  return store.getSettings().experimentalDesktopPet === true
}

function activeSkinId(store: Store): string {
  const id = store.getSettings().desktopPetSkinId
  return isSafeSkinId(id) ? id : DESKTOP_PET_BUILTIN_SKIN_ID
}

function isPoint(value: unknown): value is { x: number; y: number } {
  const v = value as { x?: unknown; y?: unknown } | null
  return (
    !!v &&
    typeof v.x === 'number' &&
    typeof v.y === 'number' &&
    Number.isFinite(v.x) &&
    Number.isFinite(v.y)
  )
}

async function pushSkinToPet(store: Store): Promise<void> {
  const window = getDesktopPetWindow()
  if (window) {
    window.webContents.send('desktopPet:skin', await loadResolvedSkin(activeSkinId(store)))
  }
}

const CHANNELS = [
  'desktopPet:ensureOpen',
  'desktopPet:publish',
  'desktopPet:requestState',
  'desktopPet:setPanel',
  'desktopPet:reveal',
  'desktopPet:contextMenu',
  'desktopPet:getGeometry'
]

export function registerDesktopPetHandlers(store: Store): void {
  for (const channel of CHANNELS) {
    ipcMain.removeHandler(channel)
  }
  ipcMain.removeAllListeners('desktopPet:setIgnoreMouse')
  ipcMain.removeAllListeners('desktopPet:moveTo')
  ipcMain.removeAllListeners('desktopPet:dragEnd')
  ipcMain.removeAllListeners('desktopPet:spriteRect')

  store.onSettingsChanged((updates, settings) => {
    if ('experimentalDesktopPet' in updates && settings.experimentalDesktopPet !== true) {
      lastSnapshot = null
      closeDesktopPet()
    }
    if ('desktopPetSkinId' in updates) {
      void pushSkinToPet(store)
    }
  })

  // ── Main renderer (producer) ──────────────────────────────────────────
  ipcMain.handle('desktopPet:ensureOpen', (event): void => {
    if (isTrustedUIRenderer(event.sender) && isEnabled(store)) {
      openDesktopPet(store)
    }
  })

  ipcMain.handle('desktopPet:publish', (event, snapshot: unknown): void => {
    if (
      !isTrustedUIRenderer(event.sender) ||
      !isEnabled(store) ||
      !isDesktopPetSnapshot(snapshot)
    ) {
      return
    }
    lastSnapshot = snapshot
    noteDesktopPetAttention(snapshot.counts.attention)
    getDesktopPetWindow()?.webContents.send('desktopPet:snapshot', snapshot)
  })

  // ── Pet window (consumer) ─────────────────────────────────────────────
  ipcMain.handle('desktopPet:requestState', async (event) => {
    if (!isDesktopPetRenderer(event.sender)) {
      return null
    }
    sendToTrustedUIRenderer('desktopPet:snapshotRequested', null)
    return {
      snapshot: lastSnapshot,
      skin: await loadResolvedSkin(activeSkinId(store)),
      geometry: getDesktopPetGeometry(),
      language: store.getSettings().uiLanguage ?? null
    }
  })

  ipcMain.handle('desktopPet:getGeometry', (event) =>
    isDesktopPetRenderer(event.sender) ? getDesktopPetGeometry() : null
  )

  ipcMain.on('desktopPet:setIgnoreMouse', (event, ignore: unknown) => {
    if (isDesktopPetRenderer(event.sender) && typeof ignore === 'boolean') {
      setDesktopPetIgnoreMouse(ignore)
    }
  })

  ipcMain.on('desktopPet:moveTo', (event, point: unknown) => {
    if (isDesktopPetRenderer(event.sender) && isPoint(point)) {
      moveDesktopPet(point)
    }
  })

  ipcMain.on('desktopPet:spriteRect', (event, rect: unknown) => {
    const r = rect as { width?: unknown; height?: unknown } | null
    if (
      isDesktopPetRenderer(event.sender) &&
      isPoint(rect) &&
      typeof r?.width === 'number' &&
      typeof r.height === 'number'
    ) {
      setDesktopPetSpriteRect(rect as { x: number; y: number; width: number; height: number })
    }
  })

  ipcMain.on('desktopPet:dragEnd', (event) => {
    if (isDesktopPetRenderer(event.sender)) {
      persistDesktopPetPosition(store)
    }
  })

  ipcMain.handle('desktopPet:setPanel', (event, open: unknown) =>
    isDesktopPetRenderer(event.sender) ? setDesktopPetPanel(open === true) : null
  )

  ipcMain.handle('desktopPet:contextMenu', (event, labels: unknown): void => {
    const l = labels as {
      hide?: unknown
      home?: unknown
      quit?: unknown
    } | null
    if (
      !isDesktopPetRenderer(event.sender) ||
      !l ||
      typeof l.hide !== 'string' ||
      typeof l.home !== 'string' ||
      typeof l.quit !== 'string'
    ) {
      return
    }
    showDesktopPetContextMenu(
      { hide: l.hide, home: l.home, quit: l.quit },
      {
        home: () => goHomeDesktopPet(store),
        quit: () => store.updateSettings({ experimentalDesktopPet: false })
      }
    )
  })

  ipcMain.handle('desktopPet:reveal', (event, args: unknown): void => {
    if (!isDesktopPetRenderer(event.sender) || !isDashboardRevealAgentArgs(args)) {
      return
    }
    const mainWindow = getTrustedUIRendererWindow()
    if (!mainWindow) {
      return
    }
    setDesktopPetPanel(false)
    safelyRevealWindow(mainWindow)
    mainWindow.webContents.send('ui:revealDesktopPetAgent', args)
    try {
      app.focus({ steal: true })
    } catch {
      // Best-effort.
    }
  })

  registerDesktopPetSkinHandlers(store, {
    activeSkinId: () => activeSkinId(store),
    pushSkinToPet: () => pushSkinToPet(store)
  })
}
