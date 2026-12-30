/**
 * Desktop pet skin manifest (skin.json). A skin maps each pet state to an image
 * (static, animated GIF/APNG/WebP, or a horizontal sprite sheet) plus how the
 * pet moves in that state. The built-in blocky character is a skin with no
 * images; the pet renderer draws it on a 2D canvas.
 */

export const DESKTOP_PET_STATES = [
  'idle',
  'walking',
  'working',
  'attention',
  'celebrate',
  'sleeping'
] as const
export type DesktopPetState = (typeof DESKTOP_PET_STATES)[number]

/** walk/drive = along the screen bottom; roam = anywhere; stay = stationary. */
export const DESKTOP_PET_MOVEMENTS = ['walk', 'roam', 'stay'] as const
export type DesktopPetMovement = (typeof DESKTOP_PET_MOVEMENTS)[number]

export const DESKTOP_PET_EFFECTS = ['none', 'bob', 'bounce', 'shake', 'flash'] as const
export type DesktopPetEffect = (typeof DESKTOP_PET_EFFECTS)[number]

export const DESKTOP_PET_IMAGE_EXTENSIONS = ['png', 'gif', 'webp', 'apng', 'svg'] as const
export const DESKTOP_PET_SOUND_EXTENSIONS = ['mp3', 'wav', 'ogg', 'm4a'] as const
export const DESKTOP_PET_MAX_FILE_BYTES = 5 * 1024 * 1024
export const DESKTOP_PET_BUILTIN_SKIN_ID = 'builtin'

export type DesktopPetStateConfig = {
  /** File name inside the skin folder; null = fall back to `default` image / built-in drawing. */
  image: string | null
  /** >1 = horizontal sprite sheet with this many equal frames. */
  frames: number
  fps: number
  movement: DesktopPetMovement
  effect: DesktopPetEffect
  /** Optional sound file played once on entering the state. Off by default. */
  sound: string | null
}

export type DesktopPetSkinManifest = {
  version: 1
  id: string
  name: string
  /** One image used for every state that sets none. */
  defaultImage: string | null
  /** Display scale of the source image (1 = 64px box). */
  scale: number
  /** Mirror the image to face the travel direction (cars!). */
  flipOnDirection: boolean
  /** Pixels per second for walk/roam. */
  speed: number
  states: Record<DesktopPetState, DesktopPetStateConfig>
}

function stateDefaults(state: DesktopPetState): DesktopPetStateConfig {
  const base = { image: null, frames: 1, fps: 8, sound: null }
  switch (state) {
    case 'walking':
      return { ...base, movement: 'walk', effect: 'none' }
    case 'working':
      return { ...base, movement: 'stay', effect: 'bob' }
    case 'attention':
      return { ...base, movement: 'stay', effect: 'bounce' }
    case 'celebrate':
      return { ...base, movement: 'stay', effect: 'bounce' }
    case 'sleeping':
      return { ...base, fps: 2, movement: 'stay', effect: 'none' }
    case 'idle':
      return { ...base, fps: 4, movement: 'stay', effect: 'none' }
  }
}

export function createDefaultSkinManifest(
  id: string = DESKTOP_PET_BUILTIN_SKIN_ID,
  name = 'Orca Block'
): DesktopPetSkinManifest {
  const states = {} as Record<DesktopPetState, DesktopPetStateConfig>
  for (const state of DESKTOP_PET_STATES) {
    states[state] = stateDefaults(state)
  }
  return {
    version: 1,
    id,
    name,
    defaultImage: null,
    scale: 1,
    flipOnDirection: true,
    speed: 40,
    states
  }
}

const SAFE_FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/
const SKIN_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

export function isSafeSkinId(value: unknown): value is string {
  return typeof value === 'string' && SKIN_ID_RE.test(value)
}

function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

export function isAllowedImageFile(name: string): boolean {
  return (DESKTOP_PET_IMAGE_EXTENSIONS as readonly string[]).includes(fileExtension(name))
}

export function isAllowedSoundFile(name: string): boolean {
  return (DESKTOP_PET_SOUND_EXTENSIONS as readonly string[]).includes(fileExtension(name))
}

/** A plain file name inside the skin folder: no paths, no traversal. */
export function isSafeSkinFileName(value: unknown): value is string {
  return typeof value === 'string' && SAFE_FILE_RE.test(value) && !value.includes('..')
}

export function imageMimeType(name: string): string {
  switch (fileExtension(name)) {
    case 'png':
    case 'apng':
      return 'image/png'
    case 'gif':
      return 'image/gif'
    case 'webp':
      return 'image/webp'
    case 'svg':
      return 'image/svg+xml'
    case 'mp3':
      return 'audio/mpeg'
    case 'wav':
      return 'audio/wav'
    case 'ogg':
      return 'audio/ogg'
    case 'm4a':
      return 'audio/mp4'
    default:
      return 'application/octet-stream'
  }
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback
}

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback
}

function imageRef(value: unknown, errors: string[], where: string): string | null {
  if (value === null || value === undefined || value === '') {
    return null
  }
  if (!isSafeSkinFileName(value) || !isAllowedImageFile(value)) {
    errors.push(`${where}: invalid image file name`)
    return null
  }
  return value
}

function soundRef(value: unknown, errors: string[], where: string): string | null {
  if (value === null || value === undefined || value === '') {
    return null
  }
  if (!isSafeSkinFileName(value) || !isAllowedSoundFile(value)) {
    errors.push(`${where}: invalid sound file name`)
    return null
  }
  return value
}

export type SkinManifestParseResult =
  | { ok: true; manifest: DesktopPetSkinManifest; warnings: string[] }
  | { ok: false; error: string }

/**
 * Parse an untrusted skin.json. Unknown or out-of-range values fall back to
 * defaults (reported as warnings); only an unusable id or non-object is fatal.
 */
export function parseSkinManifest(raw: unknown): SkinManifestParseResult {
  let input = raw
  if (typeof input === 'string') {
    try {
      input = JSON.parse(input)
    } catch {
      return { ok: false, error: 'skin.json is not valid JSON' }
    }
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'skin.json must be an object' }
  }
  const obj = input as Record<string, unknown>
  if (!isSafeSkinId(obj.id) || obj.id === DESKTOP_PET_BUILTIN_SKIN_ID) {
    return {
      ok: false,
      error: 'skin id must be lowercase letters, digits or dashes'
    }
  }
  const warnings: string[] = []
  const name =
    typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim().slice(0, 60) : obj.id
  const manifest = createDefaultSkinManifest(obj.id, name)
  manifest.defaultImage = imageRef(obj.defaultImage, warnings, 'defaultImage')
  manifest.scale = clampNumber(obj.scale, 0.25, 4, 1)
  manifest.flipOnDirection = obj.flipOnDirection !== false
  manifest.speed = clampNumber(obj.speed, 5, 400, 40)
  const states = (obj.states && typeof obj.states === 'object' ? obj.states : {}) as Record<
    string,
    unknown
  >
  for (const state of DESKTOP_PET_STATES) {
    const rawState = states[state]
    if (!rawState || typeof rawState !== 'object') {
      continue
    }
    const s = rawState as Record<string, unknown>
    const fallback = manifest.states[state]
    manifest.states[state] = {
      image: imageRef(s.image, warnings, `states.${state}.image`),
      frames: Math.round(clampNumber(s.frames, 1, 64, fallback.frames)),
      fps: clampNumber(s.fps, 1, 30, fallback.fps),
      movement: pick(s.movement, DESKTOP_PET_MOVEMENTS, fallback.movement),
      effect: pick(s.effect, DESKTOP_PET_EFFECTS, fallback.effect),
      sound: soundRef(s.sound, warnings, `states.${state}.sound`)
    }
  }
  return { ok: true, manifest, warnings }
}

/** Every file a manifest references (for copying / existence checks). */
export function skinReferencedFiles(manifest: DesktopPetSkinManifest): string[] {
  const files = new Set<string>()
  if (manifest.defaultImage) {
    files.add(manifest.defaultImage)
  }
  for (const state of DESKTOP_PET_STATES) {
    const config = manifest.states[state]
    if (config.image) {
      files.add(config.image)
    }
    if (config.sound) {
      files.add(config.sound)
    }
  }
  return [...files]
}

/** Derive a slug skin id from a display name. */
export function skinIdFromName(name: string, taken: ReadonlySet<string>): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'skin'
  let id = base === DESKTOP_PET_BUILTIN_SKIN_ID ? `${base}-1` : base
  let n = 2
  while (taken.has(id)) {
    id = `${base}-${n++}`
  }
  return id
}

/** Skin as delivered to a renderer: file refs resolved to data URLs. */
export type ResolvedDesktopPetSkin = {
  manifest: DesktopPetSkinManifest
  /** file name -> data URL */
  assets: Record<string, string>
}
