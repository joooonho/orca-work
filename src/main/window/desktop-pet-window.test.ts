import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { on: vi.fn(), removeListener: vi.fn() },
  BrowserWindow: vi.fn(),
  Menu: { buildFromTemplate: vi.fn() },
  screen: {}
}))
vi.mock('@electron-toolkit/utils', () => ({ is: { dev: false } }))
vi.mock('./privileged-window-navigation', () => ({
  installPrivilegedWindowNavigationPolicy: vi.fn()
}))

import {
  PET_COMPACT_SIZE,
  PET_PANEL_SIZE,
  clampToArea,
  cursorOverSprite,
  needsCursorHitTestFallback,
  desktopPetWindowOptions,
  homePosition,
  panelLayout
} from './desktop-pet-window'

const area = { x: 0, y: 25, width: 1440, height: 875 }

describe('desktop pet window', () => {
  it('uses a non-activating panel on macOS so it joins every Space', () => {
    const mac = desktopPetWindowOptions({ x: 0, y: 0 }, 'darwin')
    expect(mac.type).toBe('panel')
    expect(mac.skipTaskbar).toBe(true)
    for (const platform of ['win32', 'linux'] as const) {
      expect(desktopPetWindowOptions({ x: 0, y: 0 }, platform).type).toBeUndefined()
    }
  })

  it('is a small transparent frameless always-on-top window hidden from the taskbar', () => {
    const options = desktopPetWindowOptions({ x: 10.4, y: 20.6 })
    expect(options).toMatchObject({
      x: 10,
      y: 21,
      width: PET_COMPACT_SIZE.width,
      height: PET_COMPACT_SIZE.height,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      show: false,
      hasShadow: false
    })
    expect(options.webPreferences).toMatchObject({
      sandbox: true,
      webviewTag: false
    })
    expect(PET_COMPACT_SIZE.width * PET_COMPACT_SIZE.height).toBeLessThan(200 * 200)
  })

  it('homes to the bottom-right of the work area', () => {
    const home = homePosition(area)
    expect(home.y + PET_COMPACT_SIZE.height).toBe(area.y + area.height)
    expect(home.x + PET_COMPACT_SIZE.width).toBeLessThanOrEqual(area.width)
  })

  it('clamps into a display', () => {
    expect(clampToArea({ x: -50, y: 5000 }, PET_COMPACT_SIZE, area)).toEqual({
      x: 0,
      y: area.y + area.height - PET_COMPACT_SIZE.height
    })
    // A second display to the right keeps its own origin.
    const right = { x: 1440, y: 0, width: 1920, height: 1080 }
    expect(clampToArea({ x: 2000, y: 300 }, PET_COMPACT_SIZE, right)).toEqual({
      x: 2000,
      y: 300
    })
  })

  it('opens the panel above a pet at the bottom and keeps the pet in place', () => {
    const compact = homePosition(area)
    const layout = panelLayout(compact, area)
    expect(layout.bounds.width).toBe(PET_PANEL_SIZE.width)
    expect(layout.panelAbove).toBe(true)
    expect(layout.bounds.x + layout.petOffset.x).toBe(compact.x)
    expect(layout.bounds.y + layout.petOffset.y).toBe(compact.y)
    expect(layout.bounds.x + layout.bounds.width).toBeLessThanOrEqual(area.x + area.width)
  })

  it('opens the panel below a pet near the top', () => {
    const layout = panelLayout({ x: 300, y: area.y }, area)
    expect(layout.panelAbove).toBe(false)
    expect(layout.bounds.y).toBe(area.y)
  })

  it('hit-tests the cursor against the sprite rect (Linux fallback)', () => {
    const bounds = { x: 100, y: 200, width: 140, height: 120 }
    const sprite = { x: 40, y: 60, width: 60, height: 60 }
    expect(cursorOverSprite({ x: 150, y: 270 }, bounds, sprite)).toBe(true)
    expect(cursorOverSprite({ x: 105, y: 205 }, bounds, sprite)).toBe(false)
    expect(cursorOverSprite({ x: 150, y: 270 }, bounds, null)).toBe(false)
    expect(needsCursorHitTestFallback('linux')).toBe(true)
    expect(needsCursorHitTestFallback('darwin')).toBe(false)
    expect(needsCursorHitTestFallback('win32')).toBe(false)
  })
})
