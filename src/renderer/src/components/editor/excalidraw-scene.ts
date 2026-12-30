import { z } from 'zod'
import type { AppState } from '@excalidraw/excalidraw/types'

// Why: kept free of @excalidraw/excalidraw runtime imports — that package needs a real canvas at module load.

const ExcalidrawSceneHeaderSchema = z.looseObject({
  type: z.literal('excalidraw'),
  source: z.string().optional()
})

export const EMPTY_EXCALIDRAW_SCENE = '{"type":"excalidraw"}'

/** Validates a `.excalidraw` document and returns its `source`; an empty file is a blank scene. */
export function readExcalidrawSceneSource(content: string): string | undefined {
  const data: unknown = JSON.parse(content.trim() === '' ? EMPTY_EXCALIDRAW_SCENE : content)
  return ExcalidrawSceneHeaderSchema.parse(data).source
}

/** Restores the file's original `source` so saving from Orca does not rewrite it to the app origin. */
export function withExcalidrawSceneSource(json: string, source: string | undefined): string {
  if (source === undefined) {
    return json
  }
  return JSON.stringify({ ...ExcalidrawSceneHeaderSchema.parse(JSON.parse(json)), source }, null, 2)
}

type ExportedAppState = Pick<
  AppState,
  'viewBackgroundColor' | 'gridSize' | 'gridStep' | 'gridModeEnabled'
>

/** Cheap key over everything a scene export writes, so unchanged onChange ticks skip serializing. */
export function getExcalidrawSceneChangeKey(
  elementsVersion: number,
  appState: ExportedAppState,
  fileCount: number
): string {
  // Why: these are the appState fields Excalidraw exports to the file; a grid-only change must still reach the buffer.
  return [
    elementsVersion,
    appState.viewBackgroundColor,
    appState.gridModeEnabled,
    appState.gridSize,
    appState.gridStep,
    fileCount
  ].join(':')
}

type JsonRecord = Record<string, unknown>

export type ExcalidrawSceneOriginal = {
  scene: JsonRecord
  indent: string
  trailingNewline: boolean
}

const EXPORTED_APP_STATE_KEYS = new Set([
  'viewBackgroundColor',
  'gridModeEnabled',
  'gridSize',
  'gridStep'
])

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Parses the file a canvas loaded, keeping what a save must carry over from it. */
export function readExcalidrawSceneOriginal(content: string): ExcalidrawSceneOriginal {
  const scene: unknown = JSON.parse(content.trim() === '' ? EMPTY_EXCALIDRAW_SCENE : content)
  // Why: validate only — the schema's output moves `type`/`source` first, but saves follow the file's key order.
  ExcalidrawSceneHeaderSchema.parse(scene)
  return {
    scene: scene as JsonRecord,
    indent: /^\{\r?\n([ \t]+)"/.exec(content)?.[1] ?? '  ',
    trailingNewline: content.endsWith('\n')
  }
}

// Mirrors Excalidraw's restore, which fills an empty originalText from text.
function getTextBody(element: JsonRecord): string {
  if (typeof element.originalText === 'string' && element.originalText !== '') {
    return element.originalText
  }
  return typeof element.text === 'string' ? element.text : ''
}

function withRawText(element: JsonRecord, original: JsonRecord | undefined): JsonRecord {
  const body = getTextBody(element)
  // Why: rawText is the plugin's markdown source; an untouched text keeps it, but restoring it after an
  // edit would bring the old wording back in Obsidian. The body is unwrapped, as the plugin expects.
  const rawText =
    original && typeof original.rawText === 'string' && getTextBody(original) === body
      ? original.rawText
      : body
  if (!original) {
    return { ...element, rawText }
  }
  // Why: lay keys out in the original's order so rawText returns to its slot and the diff stays small.
  const ordered: JsonRecord = {}
  for (const key of Object.keys(original)) {
    if (key in element || key === 'rawText') {
      ordered[key] = undefined
    }
  }
  return Object.assign(ordered, element, { rawText })
}

/**
 * Carries Obsidian Excalidraw plugin fields that an Excalidraw export drops (text `rawText`, appState
 * beyond the exported grid/background keys, extra top-level keys) back into a save, in the file's layout.
 */
export function mergeExcalidrawSceneWithOriginal(
  serialized: string,
  original: ExcalidrawSceneOriginal
): string {
  const { scene } = original
  const source = typeof scene.source === 'string' ? scene.source : undefined
  const next = JSON.parse(serialized) as JsonRecord
  const originalElements = (Array.isArray(scene.elements) ? scene.elements : []).filter(
    isJsonRecord
  )
  const originalAppState = isJsonRecord(scene.appState) ? scene.appState : null
  const tracksRawText = originalElements.some((element) => typeof element.rawText === 'string')
  const keepsAppState =
    originalAppState !== null &&
    Object.keys(originalAppState).some((key) => !EXPORTED_APP_STATE_KEYS.has(key))
  const keepsTopLevelKeys = Object.keys(scene).some((key) => !(key in next))
  if (!tracksRawText && !keepsAppState && !keepsTopLevelKeys) {
    // Why: a file with nothing plugin-specific saves exactly as a plain Excalidraw export did.
    return withExcalidrawSceneSource(serialized, source)
  }

  const originalsById = new Map(originalElements.map((element) => [element.id, element]))
  const elements = Array.isArray(next.elements)
    ? next.elements.map((element: unknown) =>
        tracksRawText && isJsonRecord(element) && element.type === 'text'
          ? withRawText(element, originalsById.get(element.id))
          : element
      )
    : next.elements
  const exportedAppState = isJsonRecord(next.appState)
    ? Object.fromEntries(
        Object.entries(next.appState).filter(([key]) => EXPORTED_APP_STATE_KEYS.has(key))
      )
    : {}
  const appState = originalAppState ? { ...originalAppState, ...exportedAppState } : next.appState

  // Why: start from the original so its key order and original-only keys survive; exported values overwrite in place.
  const merged: JsonRecord = { ...scene }
  Object.assign(merged, next, { elements, appState })
  if (source !== undefined) {
    merged.source = source
  }
  return `${JSON.stringify(merged, null, original.indent)}${original.trailingNewline ? '\n' : ''}`
}

// Why: Hant/TW/HK/MO tags are Traditional script; a bare `zh` prefix match would pick Simplified zh-CN.
const TRADITIONAL_CHINESE_TAG = /^zh-(hant|tw|hk|mo)(-|$)/

/** Maps an i18next language (`ja`, `pt-BR`) to the closest supported Excalidraw locale code. */
export function resolveExcalidrawLangCode(
  language: string | undefined,
  supportedCodes: readonly string[]
): string {
  const wanted = language?.toLowerCase()
  if (!wanted) {
    return 'en'
  }
  const base = wanted.split('-')[0]
  const findCode = (code: string): string | undefined =>
    supportedCodes.find((supported) => supported.toLowerCase() === code)
  return (
    findCode(wanted) ??
    (TRADITIONAL_CHINESE_TAG.test(wanted) ? findCode('zh-tw') : undefined) ??
    supportedCodes.find((code) => code.toLowerCase().split('-')[0] === base) ??
    'en'
  )
}
