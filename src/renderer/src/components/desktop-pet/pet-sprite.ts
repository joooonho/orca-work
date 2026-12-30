import {
  DESKTOP_PET_STATES,
  type DesktopPetState,
  type DesktopPetStateConfig,
  type ResolvedDesktopPetSkin
} from '../../../../shared/desktop-pet-skin'
import {
  BUILTIN_FPS,
  BUILTIN_FRAME_COUNTS,
  BUILTIN_PET_SIZE,
  drawBuiltinPet
} from './builtin-pet-drawing'

/** Largest sprite box that still fits the compact pet window. */
export const PET_SPRITE_MAX = { width: 132, height: 96 } as const

export type PetFrameSource =
  | { kind: 'builtin'; frames: number; fps: number }
  | { kind: 'image'; url: string; frames: number; fps: number }

/** Which picture a state uses: its own image, the skin default, or the built-in drawing. */
export function resolvePetFrameSource(
  skin: ResolvedDesktopPetSkin,
  state: DesktopPetState
): PetFrameSource {
  const config: DesktopPetStateConfig = skin.manifest.states[state]
  const ownUrl = config.image ? skin.assets[config.image] : undefined
  if (ownUrl) {
    return {
      kind: 'image',
      url: ownUrl,
      frames: config.frames,
      fps: config.fps
    }
  }
  const defaultUrl = skin.manifest.defaultImage
    ? skin.assets[skin.manifest.defaultImage]
    : undefined
  if (defaultUrl) {
    return { kind: 'image', url: defaultUrl, frames: 1, fps: config.fps }
  }
  return {
    kind: 'builtin',
    frames: BUILTIN_FRAME_COUNTS[state],
    fps: BUILTIN_FPS[state]
  }
}

/** CSS transform/filter for a state effect at time t (ms). */
export function petEffectStyle(
  effect: DesktopPetStateConfig['effect'],
  t: number
): { dx: number; dy: number; brightness: number } {
  switch (effect) {
    case 'bob':
      return { dx: 0, dy: Math.round(Math.sin(t / 250) * 2), brightness: 1 }
    case 'bounce':
      return {
        dx: 0,
        dy: -Math.round(Math.abs(Math.sin(t / 180)) * 8),
        brightness: 1
      }
    case 'shake':
      return { dx: Math.round(Math.sin(t / 30) * 2), dy: 0, brightness: 1 }
    case 'flash':
      return {
        dx: 0,
        dy: 0,
        brightness: Math.floor(t / 250) % 2 === 0 ? 1.6 : 1
      }
    default:
      return { dx: 0, dy: 0, brightness: 1 }
  }
}

/**
 * Renders the pet into a host element: canvas for the built-in character,
 * <img> for single images (GIF/APNG/WebP animate natively), or a CSS sprite
 * sheet stepped by `frame`. Cheap: only touches the DOM when something changes.
 */
export class PetSprite {
  readonly element: HTMLDivElement
  private readonly canvas: HTMLCanvasElement
  private readonly img: HTMLImageElement
  private readonly sheet: HTMLDivElement
  private skin: ResolvedDesktopPetSkin
  private state: DesktopPetState = 'idle'
  private source: PetFrameSource
  private frame = 0
  private sitting = false
  private flip = false
  private size = { width: BUILTIN_PET_SIZE, height: BUILTIN_PET_SIZE }
  private lastKey = ''

  constructor(skin: ResolvedDesktopPetSkin) {
    this.skin = skin
    this.element = document.createElement('div')
    this.element.style.cssText = 'position:relative;image-rendering:pixelated;'
    this.canvas = document.createElement('canvas')
    this.canvas.width = BUILTIN_PET_SIZE
    this.canvas.height = BUILTIN_PET_SIZE
    this.img = document.createElement('img')
    this.img.draggable = false
    this.img.style.cssText = 'display:block;width:100%;height:100%;object-fit:contain;'
    this.sheet = document.createElement('div')
    this.sheet.style.cssText = 'width:100%;height:100%;background-repeat:no-repeat;'
    this.source = resolvePetFrameSource(skin, 'idle')
    this.applySource()
  }

  setSkin(skin: ResolvedDesktopPetSkin): void {
    this.skin = skin
    this.source = resolvePetFrameSource(skin, this.state)
    this.lastKey = ''
    this.applySource()
  }

  getSize(): { width: number; height: number } {
    return this.size
  }

  setState(state: DesktopPetState, options: { sitting?: boolean } = {}): void {
    const sitting = options.sitting === true
    if (state === this.state && sitting === this.sitting) {
      return
    }
    this.state = state
    this.sitting = sitting
    this.frame = 0
    this.source = resolvePetFrameSource(this.skin, state)
    this.applySource()
  }

  setFlip(flip: boolean): void {
    const next = flip && this.skin.manifest.flipOnDirection
    if (next !== this.flip) {
      this.flip = next
      this.render()
    }
  }

  fps(): number {
    return this.source.fps
  }

  /** Advance one animation frame. Returns false if nothing visibly changed. */
  tick(): boolean {
    if (this.source.frames <= 1) {
      return false
    }
    this.frame = (this.frame + 1) % this.source.frames
    this.render()
    return true
  }

  private applySource(): void {
    const scale = this.skin.manifest.scale
    this.element.replaceChildren()
    if (this.source.kind === 'builtin') {
      const side = Math.min(PET_SPRITE_MAX.height, Math.round(BUILTIN_PET_SIZE * scale))
      this.size = { width: side, height: side }
      this.canvas.style.cssText = `width:${side}px;height:${side}px;display:block;`
      this.element.appendChild(this.canvas)
      this.updateBox()
      this.render()
      return
    }
    const { url, frames } = this.source
    const probe = new Image()
    probe.onload = () => {
      const frameWidth = probe.naturalWidth / Math.max(1, frames)
      const baseHeight = 64 * scale
      let width = (frameWidth / probe.naturalHeight) * baseHeight
      let height = baseHeight
      const fit = Math.min(1, PET_SPRITE_MAX.width / width, PET_SPRITE_MAX.height / height)
      width = Math.round(width * fit)
      height = Math.round(height * fit)
      this.size = { width, height }
      this.updateBox()
      this.element.dispatchEvent(new Event('petresize'))
    }
    probe.src = url
    if (frames > 1) {
      this.sheet.style.backgroundImage = `url("${url}")`
      this.sheet.style.backgroundSize = `${frames * 100}% 100%`
      this.element.appendChild(this.sheet)
    } else {
      this.img.src = url
      this.element.appendChild(this.img)
    }
    this.render()
  }

  private updateBox(): void {
    this.element.style.width = `${this.size.width}px`
    this.element.style.height = `${this.size.height}px`
  }

  private render(): void {
    const key = `${this.state}|${this.frame}|${this.flip}|${this.sitting}|${this.source.kind}`
    if (key === this.lastKey) {
      return
    }
    this.lastKey = key
    this.element.style.transform = this.flip ? 'scaleX(-1)' : ''
    if (this.source.kind === 'builtin') {
      const ctx = this.canvas.getContext('2d')
      if (ctx) {
        drawBuiltinPet(ctx, this.state, this.frame, { sitting: this.sitting })
      }
    } else if (this.source.frames > 1) {
      const pct = this.source.frames > 1 ? (this.frame / (this.source.frames - 1)) * 100 : 0
      this.sheet.style.backgroundPosition = `${pct}% 0`
    }
  }
}

export { DESKTOP_PET_STATES }
