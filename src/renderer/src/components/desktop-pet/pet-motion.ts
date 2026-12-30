import type { DesktopPetState, DesktopPetSkinManifest } from '../../../../shared/desktop-pet-skin'
import { stepWalk } from './pet-behavior'

type Rect = { x: number; y: number; width: number; height: number }
type IdlePhase = { kind: 'rest' | 'walk' | 'sit'; until: number; targetX: number; targetY: number }

/**
 * Where the pet is and how it wanders. Idle time alternates rest / stroll /
 * sit; other states follow the skin's per-state movement (walk, roam, stay).
 * A pet dropped away from the bottom edge is "anchored" and stays put.
 */
export class PetMotion {
  pos = { x: 0, y: 0 }
  workArea: Rect = { x: 0, y: 0, width: 1440, height: 900 }
  anchored = false
  direction: 1 | -1 = -1
  private idle: IdlePhase = { kind: 'rest', until: Date.now() + 3000, targetX: 0, targetY: 0 }

  constructor(private readonly size: { width: number; height: number }) {}

  bottomY(): number {
    return this.workArea.y + this.workArea.height - this.size.height
  }

  /** Adopt the real window position (boot, drop, return home). */
  place(bounds: { x: number; y: number }, workArea: Rect): void {
    this.pos = { x: bounds.x, y: bounds.y }
    this.workArea = workArea
    this.anchored = Math.abs(this.pos.y - this.bottomY()) > 8
  }

  private randomPoint(): { x: number; y: number } {
    return {
      x: this.workArea.x + Math.random() * (this.workArea.width - this.size.width),
      y: this.workArea.y + Math.random() * (this.workArea.height - this.size.height)
    }
  }

  /** Layer idle wandering over the mood state. */
  idleState(now: number): { state: DesktopPetState; sitting: boolean } {
    if (now > this.idle.until) {
      const roll = Math.random()
      const kind: IdlePhase['kind'] = this.anchored
        ? 'rest'
        : roll < 0.45
          ? 'walk'
          : roll < 0.7
            ? 'sit'
            : 'rest'
      const target = this.randomPoint()
      this.idle = {
        kind,
        until: now + (kind === 'walk' ? 8000 : 4000 + Math.random() * 6000),
        targetX: target.x,
        targetY: target.y
      }
    }
    if (this.idle.kind === 'walk') {
      return { state: 'walking', sitting: false }
    }
    return { state: 'idle', sitting: this.idle.kind === 'sit' }
  }

  /** Advance one step. Returns true when the window moved. */
  step(state: DesktopPetState, manifest: DesktopPetSkinManifest, dtMs: number): boolean {
    if (this.anchored) {
      return false
    }
    const movement = manifest.states[state].movement
    const speed = manifest.speed
    if (movement === 'stay') {
      return false
    }
    if (movement === 'walk') {
      const target = state === 'walking' ? this.idle.targetX : null
      if (target !== null && Math.abs(target - this.pos.x) < 4) {
        this.idle.until = 0
        return false
      }
      if (target !== null) {
        this.direction = target > this.pos.x ? 1 : -1
      }
      const minX = this.workArea.x
      const maxX = this.workArea.x + this.workArea.width - this.size.width
      const next = stepWalk(this.pos.x, this.direction, speed, dtMs, minX, maxX)
      this.direction = next.direction
      this.pos = { x: next.x, y: this.bottomY() }
      return true
    }
    const dx = this.idle.targetX - this.pos.x
    const dy = this.idle.targetY - this.pos.y
    const dist = Math.hypot(dx, dy)
    if (dist < 4) {
      const target = this.randomPoint()
      this.idle.targetX = target.x
      this.idle.targetY = target.y
      return false
    }
    const travel = Math.min(dist, speed * (dtMs / 1000))
    this.direction = dx >= 0 ? 1 : -1
    this.pos = { x: this.pos.x + (dx / dist) * travel, y: this.pos.y + (dy / dist) * travel }
    return true
  }
}
