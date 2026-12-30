import type { BinaryFileData } from '@excalidraw/excalidraw/types'
import { dirname, joinPath } from '@/lib/path'
import {
  findVaultFileForLink,
  getEmbedImageMimeType,
  getObsidianLinkCandidatePaths,
  getObsidianLinkPath,
  type ExcalidrawMarkdownEmbed
} from './excalidraw-markdown'

export type ExcalidrawMarkdownImageSource = {
  pathExists: (absolutePath: string) => Promise<boolean>
  /** Absolute paths of the files the vault-wide lookup may pick from. */
  listFiles: () => Promise<string[]>
  readImage: (
    absolutePath: string
  ) => Promise<{ content: string; isBinary: boolean; mimeType?: string }>
  /** Where the vault-wide lookup searches when no `.obsidian` folder is reachable (the open project). */
  fallbackSearchRoot: string | null
}

const MAX_VAULT_ROOT_DEPTH = 64

async function pathExistsOrFalse(
  source: ExcalidrawMarkdownImageSource,
  path: string
): Promise<boolean> {
  try {
    return await source.pathExists(path)
  } catch {
    return false
  }
}

/** The nearest folder at or above the drawing that holds `.obsidian`, as Obsidian defines a vault. */
export async function findObsidianVaultRoot(
  drawingPath: string,
  source: Pick<ExcalidrawMarkdownImageSource, 'pathExists'>
): Promise<string | null> {
  let dir = dirname(drawingPath)
  for (let depth = 0; depth < MAX_VAULT_ROOT_DEPTH; depth += 1) {
    try {
      if (await source.pathExists(joinPath(dir, '.obsidian'))) {
        return dir
      }
    } catch {
      // Why: folders above the open project are outside the authorized roots, so the walk ends there.
      return null
    }
    const parent = dirname(dir)
    if (parent === dir || parent === '.') {
      return null
    }
    dir = parent
  }
  return null
}

/**
 * Loads the images an `.excalidraw.md` drawing embeds by wikilink. Links that are not images or
 * cannot be found or read are skipped, so the rest of the drawing still renders.
 */
export async function loadExcalidrawMarkdownImages(
  embeds: readonly ExcalidrawMarkdownEmbed[],
  drawingPath: string,
  source: ExcalidrawMarkdownImageSource
): Promise<BinaryFileData[]> {
  const imageEmbeds = embeds.flatMap((embed) => {
    const linkPath = getObsidianLinkPath(embed.link)
    const mimeType = getEmbedImageMimeType(linkPath)
    return mimeType ? [{ fileId: embed.fileId, linkPath, mimeType }] : []
  })
  if (imageEmbeds.length === 0) {
    return []
  }
  const vaultRoot = await findObsidianVaultRoot(drawingPath, source)
  const searchRoot = vaultRoot ?? source.fallbackSearchRoot
  let vaultFiles: Promise<string[]> | null = null
  const listVaultFiles = (): Promise<string[]> => {
    // Why: one listing serves every embed that missed its direct paths.
    vaultFiles ??= source.listFiles().catch(() => [])
    return vaultFiles
  }

  const resolvePath = async (linkPath: string): Promise<string | null> => {
    for (const candidate of getObsidianLinkCandidatePaths(linkPath, drawingPath, vaultRoot)) {
      if (await pathExistsOrFalse(source, candidate)) {
        return candidate
      }
    }
    return searchRoot ? findVaultFileForLink(linkPath, await listVaultFiles(), searchRoot) : null
  }

  const loaded = await Promise.all(
    imageEmbeds.map(async ({ fileId, linkPath, mimeType }): Promise<BinaryFileData | null> => {
      const path = await resolvePath(linkPath)
      if (!path) {
        return null
      }
      try {
        const result = await source.readImage(path)
        if (!result.isBinary || !result.content) {
          return null
        }
        const fileMimeType = result.mimeType ?? mimeType
        return {
          id: fileId,
          mimeType: fileMimeType,
          dataURL: `data:${fileMimeType};base64,${result.content}`,
          created: Date.now()
        } as BinaryFileData
      } catch {
        return null
      }
    })
  )
  return loaded.filter((file): file is BinaryFileData => file !== null)
}
