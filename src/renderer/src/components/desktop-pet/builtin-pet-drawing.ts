import type { DesktopPetState } from '../../../../shared/desktop-pet-skin'

/**
 * The default blocky Agent-World-style character, drawn on a 2D canvas from
 * rects (16x16 logical pixels at 4px). No three.js, no images.
 */
export const BUILTIN_PET_SIZE = 64
const U = 4

const COLORS = {
  hair: '#3b2a1e',
  skin: '#f2c9a0',
  eye: '#1b1b1b',
  shirt: '#3b82f6',
  shirtDark: '#2563eb',
  pants: '#1f2937',
  shoe: '#0f172a',
  laptop: '#9ca3af',
  screen: '#22d3ee',
  alert: '#f59e0b',
  zz: '#9fb4ff',
  confetti: ['#ef4444', '#facc15', '#22c55e', '#a855f7']
}

export const BUILTIN_FRAME_COUNTS: Record<DesktopPetState, number> = {
  idle: 4,
  walking: 4,
  working: 2,
  attention: 2,
  celebrate: 3,
  sleeping: 2
}

export const BUILTIN_FPS: Record<DesktopPetState, number> = {
  idle: 2,
  walking: 8,
  working: 6,
  attention: 4,
  celebrate: 6,
  sleeping: 1
}

function px(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string) {
  ctx.fillStyle = c
  ctx.fillRect(x * U, y * U, w * U, h * U)
}

/** Draw one frame. `sitting` is the occasional idle pose. */
export function drawBuiltinPet(
  ctx: CanvasRenderingContext2D,
  state: DesktopPetState,
  frame: number,
  options: { sitting?: boolean } = {}
): void {
  ctx.clearRect(0, 0, BUILTIN_PET_SIZE, BUILTIN_PET_SIZE)
  const sitting = state === 'sleeping' || (state === 'idle' && options.sitting === true)
  const hop = state === 'celebrate' ? [0, 2, 1][frame % 3] : state === 'attention' ? frame % 2 : 0
  const oy = (sitting ? 2 : 0) - hop

  // Head (blocky cube) + hair
  px(ctx, 4, 1 + oy, 8, 6, COLORS.skin)
  px(ctx, 4, 1 + oy, 8, 2, COLORS.hair)
  px(ctx, 4, 3 + oy, 1, 1, COLORS.hair)
  // Eyes
  const blink = state === 'idle' && frame === 3
  if (state === 'sleeping' || blink) {
    px(ctx, 6, 5 + oy, 1, 0.5, COLORS.eye)
    px(ctx, 9, 5 + oy, 1, 0.5, COLORS.eye)
  } else {
    px(ctx, 6, 4 + oy, 1, 1, COLORS.eye)
    px(ctx, 9, 4 + oy, 1, 1, COLORS.eye)
  }
  // Body
  px(ctx, 5, 7 + oy, 6, 5, COLORS.shirt)
  px(ctx, 5, 11 + oy, 6, 1, COLORS.shirtDark)
  // Arms
  if (state === 'attention' || state === 'celebrate') {
    const up = state === 'celebrate' || frame % 2 === 0
    px(ctx, 3, (up ? 4 : 6) + oy, 2, 3, COLORS.shirt)
    px(ctx, 11, (state === 'celebrate' || !up ? 4 : 6) + oy, 2, 3, COLORS.shirt)
    px(ctx, 3, (up ? 3 : 5) + oy, 2, 1, COLORS.skin)
    px(ctx, 11, (state === 'celebrate' || !up ? 3 : 5) + oy, 2, 1, COLORS.skin)
  } else if (state === 'working') {
    // Typing on a little laptop
    px(ctx, 3, 9 + oy + (frame % 2), 2, 2, COLORS.skin)
    px(ctx, 11, 9 + oy + ((frame + 1) % 2), 2, 2, COLORS.skin)
    px(ctx, 2, 11 + oy, 12, 1, COLORS.laptop)
    px(ctx, 10, 8 + oy, 4, 3, COLORS.laptop)
    px(ctx, 11, 9 + oy, 2, 1, COLORS.screen)
  } else {
    px(ctx, 4, 7 + oy, 1, 4, COLORS.shirt)
    px(ctx, 11, 7 + oy, 1, 4, COLORS.shirt)
  }
  // Legs
  if (sitting) {
    px(ctx, 5, 12 + oy, 6, 1, COLORS.pants)
    px(ctx, 4, 13 + oy, 3, 1, COLORS.shoe)
    px(ctx, 9, 13 + oy, 3, 1, COLORS.shoe)
  } else if (state === 'walking') {
    const stride = frame % 4
    const left = stride === 1 ? -1 : stride === 3 ? 1 : 0
    px(ctx, 5 + left, 12 + oy, 2, 3, COLORS.pants)
    px(ctx, 9 - left, 12 + oy, 2, 3, COLORS.pants)
    px(ctx, 5 + left, 15 + oy, 2, 1, COLORS.shoe)
    px(ctx, 9 - left, 15 + oy, 2, 1, COLORS.shoe)
  } else {
    px(ctx, 5, 12 + oy, 2, 3, COLORS.pants)
    px(ctx, 9, 12 + oy, 2, 3, COLORS.pants)
    px(ctx, 5, 15 + oy, 2, 1, COLORS.shoe)
    px(ctx, 9, 15 + oy, 2, 1, COLORS.shoe)
  }
  // Extras
  if (state === 'attention') {
    px(ctx, 13, 0, 1, 3, COLORS.alert)
    px(ctx, 13, 4, 1, 1, COLORS.alert)
  }
  if (state === 'sleeping') {
    const z = frame % 2
    px(ctx, 12, 1 - z, 3, 0.5, COLORS.zz)
    px(ctx, 13, 1.5 - z, 1, 0.5, COLORS.zz)
    px(ctx, 12, 2 - z, 3, 0.5, COLORS.zz)
  }
  if (state === 'celebrate') {
    COLORS.confetti.forEach((color, i) => {
      px(ctx, 1 + i * 4 + (frame % 2), (frame + i) % 3, 1, 1, color)
    })
  }
}
