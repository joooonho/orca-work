// Desktop pet window: a tiny transparent, always-on-top character that wanders
// the desktop and summarizes agent state. Plain DOM + 2D canvas on purpose —
// no React tree, no three.js — so this renderer stays small.
import { setRendererUiLanguage, translate } from './i18n/i18n'
import { PetSprite, petEffectStyle } from './components/desktop-pet/pet-sprite'
import { PetMotion } from './components/desktop-pet/pet-motion'
import {
  CELEBRATE_MS,
  petBadgeCounts,
  selectPetMoodState,
  shouldCelebrate
} from './components/desktop-pet/pet-behavior'
import { renderPetPanel } from './components/desktop-pet/pet-panel'
import {
  createDefaultSkinManifest,
  type DesktopPetState,
  type ResolvedDesktopPetSkin
} from '../../shared/desktop-pet-skin'
import type { DesktopPetSnapshot } from '../../shared/desktop-pet-snapshot'
import type { UiLanguage } from '../../shared/ui-language'

const COMPACT = { width: 140, height: 120 }
const PANEL_HEIGHT = 452
const api = window.api.desktopPet

function div(css: string): HTMLDivElement {
  const node = document.createElement('div')
  node.style.cssText = css
  return node
}

const root = document.getElementById('root') as HTMLDivElement
root.style.cssText = 'position:fixed;inset:0;'
// Compact box: badge + bubble on top, sprite anchored to the bottom.
const box = div(
  `position:absolute;left:0;top:0;width:${COMPACT.width}px;height:${COMPACT.height}px;`
)
const mover = div('position:absolute;bottom:0;left:50%;cursor:grab;')
const badge = div(
  'position:absolute;top:2px;right:6px;display:flex;gap:3px;font:600 10px/1 system-ui;pointer-events:none;'
)
const bubble = div(
  'position:absolute;top:2px;left:4px;max-width:96px;padding:3px 6px;border-radius:6px;background:#111827e6;color:#fff;font-size:10px;display:none;pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;'
)
box.append(bubble, badge, mover)
const panelHost = div('position:absolute;left:0;width:340px;display:none;')
root.append(box, panelHost)

let skin: ResolvedDesktopPetSkin = { manifest: createDefaultSkinManifest(), assets: {} }
const sprite = new PetSprite(skin)
mover.appendChild(sprite.element)
const motion = new PetMotion(COMPACT)

let snapshot: DesktopPetSnapshot | null = null
let celebrateUntil = 0
let lastActiveAt = Date.now()
let panelOpen = false
let pointerOver = false
let dragging: { sx: number; sy: number; px: number; py: number; moved: boolean } | null = null
let lastShownState: DesktopPetState | null = null
let lastFrameAt = 0
let lastStepAt = performance.now()
let lastSpriteRectKey = ''

// Main hit-tests the cursor against this on Linux (no forwarded mouse moves).
function reportSpriteRect(): void {
  const r = sprite.element.getBoundingClientRect()
  const rect = {
    x: Math.round(r.x),
    y: Math.round(r.y),
    width: Math.round(r.width),
    height: Math.round(r.height)
  }
  const key = `${rect.x},${rect.y},${rect.width},${rect.height}`
  if (key !== lastSpriteRectKey) {
    lastSpriteRectKey = key
    api.setSpriteRect?.(rect)
  }
}

function pill(text: string, color: string): HTMLSpanElement {
  const el = document.createElement('span')
  el.textContent = text
  el.style.cssText = `background:${color};color:#fff;border-radius:8px;padding:2px 5px;box-shadow:0 1px 2px #0006;`
  return el
}

function renderBadge(): void {
  const counts = petBadgeCounts(snapshot)
  badge.replaceChildren(
    ...(counts.attention ? [pill(counts.attention, '#ef4444')] : []),
    ...(counts.done ? [pill(counts.done, '#16a34a')] : [])
  )
  const attention = snapshot?.counts.attention ?? 0
  bubble.style.display = attention > 0 ? 'block' : 'none'
  if (attention > 0) {
    bubble.textContent = translate('desktopPet.bubble.needsYou', '{{count}} need you', {
      count: attention
    })
  }
}

function playSound(state: DesktopPetState): void {
  const file = skin.manifest.states[state].sound
  const url = file ? skin.assets[file] : undefined
  if (url) {
    const audio = new Audio(url)
    audio.volume = 0.6
    void audio.play().catch(() => {})
  }
}

function loop(): void {
  const now = Date.now()
  const perfNow = performance.now()
  const dt = Math.min(200, perfNow - lastStepAt)
  lastStepAt = perfNow
  const mood = selectPetMoodState({ snapshot, now, celebrateUntil, lastActiveAt })
  const { state, sitting } =
    mood === 'idle' ? motion.idleState(now) : { state: mood, sitting: false }
  if (state !== lastShownState) {
    playSound(state)
    lastShownState = state
  }
  sprite.setState(state, { sitting })
  const moving = !panelOpen && !dragging && motion.step(state, skin.manifest, dt)
  if (moving) {
    sprite.setFlip(motion.direction < 0)
    api.moveTo(Math.round(motion.pos.x), Math.round(motion.pos.y))
  }
  const fps = sprite.fps()
  if (now - lastFrameAt >= 1000 / fps) {
    lastFrameAt = now
    sprite.tick()
  }
  const effect = skin.manifest.states[state].effect
  const fx = petEffectStyle(effect, now)
  mover.style.transform = `translate(calc(-50% + ${fx.dx}px), ${fx.dy}px)`
  mover.style.filter = fx.brightness === 1 ? '' : `brightness(${fx.brightness})`
  reportSpriteRect()
  // Frame budget: smooth only while moving or running an effect; near-idle otherwise.
  const delay =
    moving || effect !== 'none' ? 50 : state === 'sleeping' ? 1000 : Math.max(100, 1000 / fps)
  setTimeout(loop, delay)
}

// ── Pointer: click-through except on the sprite; drag, click, context menu ──
mover.addEventListener('mouseenter', () => {
  pointerOver = true
  api.setIgnoreMouse(false)
})
mover.addEventListener('mouseleave', () => {
  pointerOver = false
  if (!dragging && !panelOpen) {
    api.setIgnoreMouse(true)
  }
})
mover.addEventListener('mousedown', (event) => {
  if (event.button === 0) {
    dragging = {
      sx: event.screenX,
      sy: event.screenY,
      px: motion.pos.x,
      py: motion.pos.y,
      moved: false
    }
    mover.style.cursor = 'grabbing'
  }
})
window.addEventListener('mousemove', (event) => {
  if (!dragging || panelOpen) {
    return
  }
  const dx = event.screenX - dragging.sx
  const dy = event.screenY - dragging.sy
  if (!dragging.moved && Math.hypot(dx, dy) < 4) {
    return
  }
  dragging.moved = true
  motion.pos = { x: dragging.px + dx, y: dragging.py + dy }
  api.moveTo(Math.round(motion.pos.x), Math.round(motion.pos.y))
})
window.addEventListener('mouseup', () => {
  if (!dragging) {
    return
  }
  const wasDrag = dragging.moved
  dragging = null
  mover.style.cursor = 'grab'
  if (!wasDrag) {
    void togglePanel()
    return
  }
  void api.getGeometry().then((geometry) => {
    if (geometry) {
      motion.place(geometry.bounds, geometry.workArea)
    }
    api.dragEnd()
  })
  if (!pointerOver) {
    api.setIgnoreMouse(true)
  }
})
mover.addEventListener('contextmenu', (event) => {
  event.preventDefault()
  void api.contextMenu({
    hide: translate('desktopPet.menu.hide', 'Hide until something needs me'),
    home: translate('desktopPet.menu.home', 'Return to home position'),
    quit: translate('desktopPet.menu.quit', 'Quit pet')
  })
})
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && panelOpen) {
    void togglePanel()
  }
})

function collapsePanel(): void {
  panelOpen = false
  box.style.left = '0px'
  box.style.top = '0px'
  panelHost.style.display = 'none'
  panelHost.replaceChildren()
}

async function togglePanel(): Promise<void> {
  panelOpen = !panelOpen
  const layout = await api.setPanel(panelOpen)
  if (!panelOpen || !layout) {
    collapsePanel()
    if (!pointerOver) {
      api.setIgnoreMouse(true)
    }
    return
  }
  box.style.left = `${layout.petOffset.x}px`
  box.style.top = `${layout.petOffset.y}px`
  panelHost.style.display = 'block'
  panelHost.style.height = `${PANEL_HEIGHT}px`
  panelHost.style.top = layout.panelAbove
    ? `${Math.max(0, layout.petOffset.y - PANEL_HEIGHT - 4)}px`
    : `${layout.petOffset.y + COMPACT.height + 4}px`
  drawPanel()
}

function drawPanel(): void {
  if (!panelOpen) {
    return
  }
  renderPetPanel(panelHost, snapshot, {
    onReveal: (item) => {
      // Main collapses the window; mirror it here.
      collapsePanel()
      void api.reveal({
        repoId: item.repoId,
        worktreeId: item.worktreeId,
        tabId: item.tabId,
        leafId: item.leafId,
        paneKey: item.paneKey
      })
    },
    onClose: () => void togglePanel()
  })
}

function applySnapshot(next: DesktopPetSnapshot): void {
  if (shouldCelebrate(snapshot, next)) {
    celebrateUntil = Date.now() + CELEBRATE_MS
  }
  if (next.counts.working > 0 || next.counts.attention > 0) {
    lastActiveAt = Date.now()
  }
  snapshot = next
  renderBadge()
  drawPanel()
}

function applySkin(next: ResolvedDesktopPetSkin): void {
  skin = next
  sprite.setSkin(next)
}

async function boot(): Promise<void> {
  api.onSnapshot(applySnapshot)
  api.onSkin(applySkin)
  api.onGeometry((geometry) => motion.place(geometry.bounds, geometry.workArea))
  const initial = await api.requestState()
  if (initial) {
    if (initial.language) {
      await setRendererUiLanguage(initial.language as UiLanguage).catch(() => {})
    }
    applySkin(initial.skin)
    if (initial.geometry) {
      motion.place(initial.geometry.bounds, initial.geometry.workArea)
    }
    if (initial.snapshot) {
      applySnapshot(initial.snapshot)
    }
  }
  renderBadge()
  loop()
}

void boot()
