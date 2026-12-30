import { dialog, ipcMain } from 'electron'
import type { Store } from '../persistence'
import { getTrustedUIRendererWindow, isTrustedUIRenderer } from './ui'
import {
  DESKTOP_PET_BUILTIN_SKIN_ID,
  DESKTOP_PET_IMAGE_EXTENSIONS,
  DESKTOP_PET_SOUND_EXTENSIONS,
  DESKTOP_PET_STATES,
  isSafeSkinId,
  type DesktopPetState
} from '../../shared/desktop-pet-skin'
import {
  createSkin,
  deleteSkin,
  exportSkin,
  importSkin,
  listSkins,
  loadResolvedSkin,
  saveSkinManifest,
  setSkinAsset
} from '../desktop-pet/skin-store'

function isPetTarget(value: unknown): value is DesktopPetState | 'default' {
  return value === 'default' || (DESKTOP_PET_STATES as readonly unknown[]).includes(value)
}

const CHANNELS = [
  'desktopPet:listSkins',
  'desktopPet:getSkin',
  'desktopPet:createSkin',
  'desktopPet:saveSkinManifest',
  'desktopPet:pickSkinAsset',
  'desktopPet:deleteSkin',
  'desktopPet:exportSkin',
  'desktopPet:importSkin'
]

/** Skin management for the settings UI. File dialogs run here so the renderer never passes paths. */
export function registerDesktopPetSkinHandlers(
  store: Store,
  deps: { activeSkinId: () => string; pushSkinToPet: () => Promise<void> }
): void {
  for (const channel of CHANNELS) {
    ipcMain.removeHandler(channel)
  }
  // ── Skins (settings UI in the main renderer) ──────────────────────────
  const trusted = (event: Electron.IpcMainInvokeEvent): boolean => isTrustedUIRenderer(event.sender)

  ipcMain.handle('desktopPet:listSkins', (event) => (trusted(event) ? listSkins() : []))

  ipcMain.handle('desktopPet:getSkin', (event, id: unknown) =>
    trusted(event) && typeof id === 'string' ? loadResolvedSkin(id) : null
  )

  ipcMain.handle('desktopPet:createSkin', (event, args: unknown) => {
    const a = args as { name?: unknown; baseId?: unknown } | null
    if (!trusted(event) || !a || typeof a.name !== 'string' || !a.name.trim()) {
      return null
    }
    return createSkin(a.name.trim().slice(0, 60), typeof a.baseId === 'string' ? a.baseId : '')
  })

  ipcMain.handle('desktopPet:saveSkinManifest', async (event, args: unknown) => {
    const a = args as { id?: unknown; manifest?: unknown } | null
    if (!trusted(event) || !a || !isSafeSkinId(a.id)) {
      return
    }
    await saveSkinManifest(a.id, a.manifest)
    if (a.id === deps.activeSkinId()) {
      await deps.pushSkinToPet()
    }
  })

  // The dialog runs here so the renderer never hands us an arbitrary path.
  ipcMain.handle('desktopPet:pickSkinAsset', async (event, args: unknown) => {
    const a = args as { id?: unknown; target?: unknown; kind?: unknown } | null
    if (!trusted(event) || !a || !isSafeSkinId(a.id) || !isPetTarget(a.target)) {
      return { ok: false, error: 'invalid request' }
    }
    const kind = a.kind === 'sound' ? 'sound' : 'image'
    const parent = getTrustedUIRendererWindow()
    const options: Electron.OpenDialogOptions = {
      properties: ['openFile'],
      filters: [
        {
          name: kind === 'image' ? 'Images' : 'Sounds',
          extensions: [
            ...(kind === 'image' ? DESKTOP_PET_IMAGE_EXTENSIONS : DESKTOP_PET_SOUND_EXTENSIONS)
          ]
        }
      ]
    }
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || !result.filePaths[0]) {
      return { ok: false, error: null }
    }
    try {
      await setSkinAsset(a.id, a.target, kind, result.filePaths[0])
      if (a.id === deps.activeSkinId()) {
        await deps.pushSkinToPet()
      }
      return { ok: true, error: null }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      }
    }
  })

  ipcMain.handle('desktopPet:deleteSkin', async (event, id: unknown) => {
    if (!trusted(event) || !isSafeSkinId(id)) {
      return
    }
    await deleteSkin(id)
    if (id === deps.activeSkinId()) {
      store.updateSettings({ desktopPetSkinId: DESKTOP_PET_BUILTIN_SKIN_ID })
    }
  })

  ipcMain.handle('desktopPet:exportSkin', async (event, args: unknown) => {
    const a = args as { id?: unknown; asZip?: unknown } | null
    if (!trusted(event) || !a || !isSafeSkinId(a.id) || a.id === DESKTOP_PET_BUILTIN_SKIN_ID) {
      return { ok: false, error: null }
    }
    const parent = getTrustedUIRendererWindow()
    try {
      if (a.asZip !== false) {
        const options: Electron.SaveDialogOptions = {
          defaultPath: `${a.id}.zip`,
          filters: [{ name: 'Zip', extensions: ['zip'] }]
        }
        const result = parent
          ? await dialog.showSaveDialog(parent, options)
          : await dialog.showSaveDialog(options)
        if (result.canceled || !result.filePath) {
          return { ok: false, error: null }
        }
        await exportSkin(a.id, result.filePath)
      } else {
        const options: Electron.OpenDialogOptions = {
          properties: ['openDirectory', 'createDirectory']
        }
        const result = parent
          ? await dialog.showOpenDialog(parent, options)
          : await dialog.showOpenDialog(options)
        if (result.canceled || !result.filePaths[0]) {
          return { ok: false, error: null }
        }
        await exportSkin(a.id, `${result.filePaths[0]}/${a.id}`)
      }
      return { ok: true, error: null }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      }
    }
  })

  ipcMain.handle('desktopPet:importSkin', async (event) => {
    if (!trusted(event)) {
      return { ok: false, error: null, id: null }
    }
    const parent = getTrustedUIRendererWindow()
    const options: Electron.OpenDialogOptions = {
      properties: ['openFile', 'openDirectory'],
      filters: [{ name: 'Pet skin (.zip or folder)', extensions: ['zip'] }]
    }
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || !result.filePaths[0]) {
      return { ok: false, error: null, id: null }
    }
    try {
      const id = await importSkin(result.filePaths[0])
      return { ok: true, error: null, id }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        id: null
      }
    }
  })
}
