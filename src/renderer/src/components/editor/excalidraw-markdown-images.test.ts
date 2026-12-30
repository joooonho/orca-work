import { describe, expect, it, vi } from 'vitest'
import {
  findObsidianVaultRoot,
  loadExcalidrawMarkdownImages,
  type ExcalidrawMarkdownImageSource
} from './excalidraw-markdown-images'

const DRAWING = '/vault/Excalidraw/Drawing.excalidraw.md'

function createSource(
  files: Record<string, string>,
  options: { deniedAbove?: string; fallbackSearchRoot?: string | null } = {}
): ExcalidrawMarkdownImageSource & {
  listFiles: ReturnType<typeof vi.fn>
  readImage: ReturnType<typeof vi.fn>
} {
  const paths = new Set(Object.keys(files))
  const isDenied = (path: string): boolean =>
    options.deniedAbove !== undefined &&
    !`${path}/`.startsWith(`${options.deniedAbove}/`) &&
    path !== options.deniedAbove
  return {
    pathExists: async (path) => {
      if (isDenied(path)) {
        throw new Error('Access denied: path is outside allowed directories')
      }
      return paths.has(path) || [...paths].some((file) => file.startsWith(`${path}/`))
    },
    listFiles: vi.fn(async () => [...paths].filter((path) => !path.includes('/.obsidian/'))),
    readImage: vi.fn(async (path: string) =>
      files[path] === undefined
        ? Promise.reject(new Error('ENOENT'))
        : { content: files[path], isBinary: true, mimeType: 'image/png' }
    ),
    fallbackSearchRoot: options.fallbackSearchRoot ?? null
  }
}

describe('findObsidianVaultRoot', () => {
  it('walks up to the folder that holds .obsidian', async () => {
    const source = createSource({ '/vault/.obsidian/app.json': '' })
    await expect(findObsidianVaultRoot(DRAWING, source)).resolves.toBe('/vault')
  })

  it('stops at folders outside the authorized roots', async () => {
    const source = createSource(
      { '/vault/.obsidian/app.json': '' },
      { deniedAbove: '/vault/Excalidraw' }
    )
    await expect(findObsidianVaultRoot(DRAWING, source)).resolves.toBeNull()
  })

  it('returns null when no .obsidian folder exists', async () => {
    await expect(findObsidianVaultRoot(DRAWING, createSource({}))).resolves.toBeNull()
  })
})

describe('loadExcalidrawMarkdownImages', () => {
  it('prefers the file next to the drawing, then searches the whole vault by name', async () => {
    const source = createSource({
      '/vault/.obsidian/app.json': '',
      '/vault/Excalidraw/near.png': 'TkVBUg==',
      '/vault/attachments/near.png': 'RkFS',
      '/vault/attachments/far.png': 'RkFSLTI='
    })
    const files = await loadExcalidrawMarkdownImages(
      [
        { fileId: 'a', link: 'near.png' },
        { fileId: 'b', link: 'far.png' }
      ],
      DRAWING,
      source
    )
    expect(files.map(({ id, mimeType, dataURL }) => ({ id, mimeType, dataURL }))).toEqual([
      { id: 'a', mimeType: 'image/png', dataURL: 'data:image/png;base64,TkVBUg==' },
      { id: 'b', mimeType: 'image/png', dataURL: 'data:image/png;base64,RkFSLTI=' }
    ])
    expect(source.listFiles).toHaveBeenCalledTimes(1)
  })

  it('resolves a folder link from the vault root without listing the vault', async () => {
    const source = createSource({
      '/vault/.obsidian/app.json': '',
      '/vault/attachments/a.png': 'QQ=='
    })
    const files = await loadExcalidrawMarkdownImages(
      [{ fileId: 'a', link: 'attachments/a.png|320' }],
      DRAWING,
      source
    )
    expect(files.map((file) => file.id)).toEqual(['a'])
    expect(source.listFiles).not.toHaveBeenCalled()
  })

  it('skips non-image embeds, missing images, and unreadable images', async () => {
    const source = createSource({
      '/vault/.obsidian/app.json': '',
      '/vault/attachments/ok.png': 'T0s=',
      '/vault/attachments/text.png': ''
    })
    source.readImage.mockImplementation(async (path: string) =>
      path.endsWith('ok.png')
        ? { content: 'T0s=', isBinary: true, mimeType: 'image/png' }
        : { content: 'plain', isBinary: false }
    )
    const files = await loadExcalidrawMarkdownImages(
      [
        { fileId: 'drawing', link: 'Other.excalidraw' },
        { fileId: 'missing', link: 'missing.png' },
        { fileId: 'text', link: 'text.png' },
        { fileId: 'ok', link: 'ok.png' }
      ],
      DRAWING,
      source
    )
    expect(files.map((file) => file.id)).toEqual(['ok'])
    expect(source.readImage).not.toHaveBeenCalledWith(expect.stringContaining('Other.excalidraw'))
  })

  it('falls back to the open project when no vault root is reachable', async () => {
    const source = createSource(
      { '/project/assets/a.png': 'QQ==' },
      { fallbackSearchRoot: '/project' }
    )
    const files = await loadExcalidrawMarkdownImages(
      [{ fileId: 'a', link: 'a.png' }],
      '/project/drawings/d.excalidraw.md',
      source
    )
    expect(files.map((file) => file.id)).toEqual(['a'])
  })

  it('does not touch the filesystem when nothing embedded is an image', async () => {
    const source = createSource({})
    const pathExists = vi.spyOn(source, 'pathExists')
    await expect(
      loadExcalidrawMarkdownImages([{ fileId: 'n', link: 'note.md' }], DRAWING, source)
    ).resolves.toEqual([])
    expect(pathExists).not.toHaveBeenCalled()
  })
})
