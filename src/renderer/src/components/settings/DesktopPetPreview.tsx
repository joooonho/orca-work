import { useEffect, useRef } from 'react'
import type { DesktopPetState, ResolvedDesktopPetSkin } from '../../../../shared/desktop-pet-skin'
import { PetSprite, petEffectStyle } from '../desktop-pet/pet-sprite'
import { stepWalk } from '../desktop-pet/pet-behavior'

/** Live preview: the real pet sprite + effect + movement, inside a small stage. */
export function DesktopPetPreview({
  skin,
  state
}: {
  skin: ResolvedDesktopPetSkin
  state: DesktopPetState
}): React.JSX.Element {
  const stageRef = useRef<HTMLDivElement>(null)
  const spriteRef = useRef<PetSprite | null>(null)

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) {
      return
    }
    const sprite = new PetSprite(skin)
    spriteRef.current = sprite
    const mover = document.createElement('div')
    mover.style.cssText = 'position:absolute;bottom:4px;left:0;'
    mover.appendChild(sprite.element)
    stage.replaceChildren(mover)
    sprite.setState(state)
    let x = 20
    let y = 0
    let dir: 1 | -1 = 1
    let target = { x: 60, y: 20 }
    let last = performance.now()
    let lastFrame = 0
    let raf = 0
    const tick = (now: number): void => {
      const dt = Math.min(100, now - last)
      last = now
      const width = stage.clientWidth - sprite.getSize().width
      const height = stage.clientHeight - sprite.getSize().height - 8
      const config = skin.manifest.states[state]
      if (config.movement === 'walk') {
        const step = stepWalk(x, dir, skin.manifest.speed, dt, 0, Math.max(0, width))
        x = step.x
        dir = step.direction
        y = 0
      } else if (config.movement === 'roam') {
        const dx = target.x - x
        const dy = target.y - y
        const dist = Math.hypot(dx, dy)
        if (dist < 3) {
          target = {
            x: Math.random() * Math.max(0, width),
            y: Math.random() * Math.max(0, height)
          }
        } else {
          const s = Math.min(dist, skin.manifest.speed * (dt / 1000))
          x += (dx / dist) * s
          y += (dy / dist) * s
          dir = dx >= 0 ? 1 : -1
        }
      }
      sprite.setFlip(dir < 0)
      if (now - lastFrame > 1000 / sprite.fps()) {
        lastFrame = now
        sprite.tick()
      }
      const fx = petEffectStyle(config.effect, Date.now())
      mover.style.transform = `translate(${Math.round(x + fx.dx)}px, ${Math.round(-y + fx.dy)}px)`
      mover.style.filter = fx.brightness !== 1 ? `brightness(${fx.brightness})` : ''
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      stage.replaceChildren()
      spriteRef.current = null
    }
  }, [skin, state])

  return (
    <div
      ref={stageRef}
      className="relative h-36 w-full overflow-hidden rounded-md border border-border bg-[linear-gradient(180deg,#1e293b_0%,#334155_80%,#475569_80%)]"
    />
  )
}
