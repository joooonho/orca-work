import { decompressFromBase64 } from 'lz-string'
import { dirname, getRelativePathInsideRoot, joinPath } from '@/lib/path'
import { readExcalidrawSceneSource } from './excalidraw-scene'

// Why: kept free of @excalidraw/excalidraw runtime imports, like excalidraw-scene.ts, so it stays unit-testable.

export type ExcalidrawMarkdownEmbed = {
  fileId: string
  link: string
}

export type ExcalidrawMarkdownDrawing = {
  sceneJson: string
  embeds: ExcalidrawMarkdownEmbed[]
}

const DRAWING_HEADING = /^#{1,6}[ \t]+Drawing[ \t]*$/m
const DRAWING_FENCE = /^```(compressed-json|json)[ \t]*\n([\s\S]*?)\n```[ \t]*$/m
const EMBEDDED_FILES_HEADING = /^#{1,6}[ \t]+Embedded Files[ \t]*$/m
const SECTION_END = /^(#|%%)/
const EMBED_LINE = /^([A-Za-z0-9_-]+):[ \t]*!?\[\[([^\]\n]+)\]\][ \t]*$/

/** Pulls the scene JSON and embedded-file links out of an Obsidian Excalidraw plugin `.excalidraw.md` file. */
export function readExcalidrawMarkdownDrawing(content: string): ExcalidrawMarkdownDrawing {
  const text = content.replace(/\r\n?/g, '\n')
  const heading = DRAWING_HEADING.exec(text)
  const fence = DRAWING_FENCE.exec(heading ? text.slice(heading.index) : text)
  if (!fence) {
    throw new Error('No Excalidraw drawing block found')
  }
  const [, language, body] = fence
  let sceneJson = body
  if (language === 'compressed-json') {
    // Why: the plugin hard-wraps the base64 payload; LZString needs it as one unbroken string.
    const decompressed = decompressFromBase64(body.replace(/\s+/g, ''))
    if (!decompressed) {
      throw new Error('Could not decompress the drawing')
    }
    sceneJson = decompressed
  }
  readExcalidrawSceneSource(sceneJson)
  return { sceneJson, embeds: readEmbeds(text) }
}

function readEmbeds(text: string): ExcalidrawMarkdownEmbed[] {
  const heading = EMBEDDED_FILES_HEADING.exec(text)
  if (!heading) {
    return []
  }
  const embeds: ExcalidrawMarkdownEmbed[] = []
  for (const line of text.slice(heading.index + heading[0].length).split('\n')) {
    if (SECTION_END.test(line)) {
      break
    }
    const match = EMBED_LINE.exec(line)
    if (match) {
      embeds.push({ fileId: match[1], link: match[2] })
    }
  }
  return embeds
}

const EMBED_IMAGE_MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml'
}

/** Strips a wikilink's `|alias` and `#heading` parts, leaving the linked path. */
export function getObsidianLinkPath(link: string): string {
  return link.split('|')[0].split('#')[0].trim()
}

/** Mime type for an embed this viewer can draw, or null for other embeds (drawings, notes, PDFs). */
export function getEmbedImageMimeType(linkPath: string): string | null {
  const extension = /\.([A-Za-z0-9]+)$/.exec(linkPath)?.[1].toLowerCase()
  return extension ? (EMBED_IMAGE_MIME_TYPES[extension] ?? null) : null
}

function joinResolvingDots(basePath: string, relativePath: string): string {
  let base = basePath
  const rest: string[] = []
  for (const segment of relativePath.split(/[\\/]+/)) {
    if (segment === '' || segment === '.') {
      continue
    }
    if (segment === '..' && rest.length === 0) {
      base = dirname(base)
    } else if (segment === '..') {
      rest.pop()
    } else {
      rest.push(segment)
    }
  }
  return joinPath(base, rest.join('/'))
}

/**
 * Absolute paths to try, in order, before searching the vault by name: a link with a folder is
 * vault-root relative (or file relative with `./`/`../`); a bare name is looked up next to the drawing.
 */
export function getObsidianLinkCandidatePaths(
  linkPath: string,
  drawingPath: string,
  vaultRoot: string | null
): string[] {
  const drawingDir = dirname(drawingPath)
  if (/^\.\.?[\\/]/.test(linkPath)) {
    return [joinResolvingDots(drawingDir, linkPath)]
  }
  if (!/[\\/]/.test(linkPath)) {
    return [joinPath(drawingDir, linkPath)]
  }
  const fromVault = vaultRoot ? joinResolvingDots(vaultRoot, linkPath) : null
  const fromDrawing = joinResolvingDots(drawingDir, linkPath)
  return fromVault && fromVault !== fromDrawing ? [fromVault, fromDrawing] : [fromDrawing]
}

/**
 * Picks the vault file a link names, matching Obsidian's case-insensitive path-suffix lookup.
 * Ties go to the shallowest path so the choice is stable.
 */
export function findVaultFileForLink(
  linkPath: string,
  vaultFiles: readonly string[],
  vaultRoot: string
): string | null {
  const wanted = linkPath
    .replace(/^[\\/]+/, '')
    .replace(/[\\/]+/g, '/')
    .toLowerCase()
  let best: { path: string; relative: string } | null = null
  for (const filePath of vaultFiles) {
    const relative = getRelativePathInsideRoot(filePath, vaultRoot)
    if (relative === null) {
      continue
    }
    const comparable = relative.toLowerCase()
    if (comparable !== wanted && !comparable.endsWith(`/${wanted}`)) {
      continue
    }
    if (
      !best ||
      relative.split('/').length < best.relative.split('/').length ||
      (relative.split('/').length === best.relative.split('/').length && relative < best.relative)
    ) {
      best = { path: filePath, relative }
    }
  }
  return best?.path ?? null
}
