/** Compact window: sprite + badge + speech bubble. */
export const PET_COMPACT_SIZE = { width: 140, height: 120 } as const
/** Expanded window while the panel is open (panel area + compact box). */
export const PET_PANEL_SIZE = { width: 340, height: 580 } as const
export type Rect = { x: number; y: number; width: number; height: number }
export type PetPoint = { x: number; y: number }

/** Default home: bottom-right of the primary display's work area. */
export function homePosition(workArea: Rect): PetPoint {
  return {
    x: workArea.x + workArea.width - PET_COMPACT_SIZE.width - 24,
    y: workArea.y + workArea.height - PET_COMPACT_SIZE.height
  }
}

export function clampToArea(point: PetPoint, size: { width: number; height: number }, area: Rect) {
  return {
    x: Math.round(Math.min(Math.max(point.x, area.x), area.x + area.width - size.width)),
    y: Math.round(Math.min(Math.max(point.y, area.y), area.y + area.height - size.height))
  }
}

/**
 * Expanded panel bounds keeping the pet box where it is on screen when possible.
 * Returns the window bounds and the compact box offset inside it.
 */
export function panelLayout(
  compact: PetPoint,
  area: Rect
): { bounds: Rect; petOffset: PetPoint; panelAbove: boolean } {
  const desired = {
    x: compact.x - (PET_PANEL_SIZE.width - PET_COMPACT_SIZE.width) / 2,
    y: compact.y - (PET_PANEL_SIZE.height - PET_COMPACT_SIZE.height)
  }
  const pos = clampToArea(desired, PET_PANEL_SIZE, area)
  const petOffset = {
    x: Math.round(
      Math.min(Math.max(compact.x - pos.x, 0), PET_PANEL_SIZE.width - PET_COMPACT_SIZE.width)
    ),
    y: Math.round(
      Math.min(Math.max(compact.y - pos.y, 0), PET_PANEL_SIZE.height - PET_COMPACT_SIZE.height)
    )
  }
  return {
    bounds: { ...pos, ...PET_PANEL_SIZE },
    petOffset,
    panelAbove: petOffset.y >= (PET_PANEL_SIZE.height - PET_COMPACT_SIZE.height) / 2
  }
}

/** Is a screen point over the sprite (rect is window-relative)? */
export function cursorOverSprite(cursor: PetPoint, bounds: Rect, sprite: Rect | null): boolean {
  if (!sprite) {
    return false
  }
  const x = cursor.x - bounds.x
  const y = cursor.y - bounds.y
  return (
    x >= sprite.x && x < sprite.x + sprite.width && y >= sprite.y && y < sprite.y + sprite.height
  )
}

/** Linux has no forwarded mouse-move while ignoring clicks, so poll the cursor instead. */
export function needsCursorHitTestFallback(platform: NodeJS.Platform = process.platform): boolean {
  return platform !== 'darwin' && platform !== 'win32'
}
