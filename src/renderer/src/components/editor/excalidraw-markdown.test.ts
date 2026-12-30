import { describe, expect, it } from 'vitest'
import {
  findVaultFileForLink,
  getEmbedImageMimeType,
  getObsidianLinkCandidatePaths,
  getObsidianLinkPath,
  readExcalidrawMarkdownDrawing
} from './excalidraw-markdown'

// Cut from a vault sample: the plugin's minimal file (no Excalidraw Data section, empty scene).
const MINIMAL_PAYLOAD =
  'N4IgLgngDgpiBcIYA8DGBDANgSwCYCd0B3EAGhADcZ8BnbAewDsEAmcm+gV31TkQAswYKDXgB6MQHNsYfpwBGAOlT0AtmIBeNCtlQbs6RmPry6uA4wC0KDDgLFLUTJ2lH8MTDHQ0YNMWHRJMRZFFgAGRTCyJE9VGEYwGgQAbQBdcnQoKABlALA+UEl8PGzsDT5GTkxMch0YIgAhdFQAayKuRlwAYXpMenwEEABiADMx8ZAAX0mgA'
const MINIMAL_SCENE_SOURCE =
  'https://github.com/zsviczian/obsidian-excalidraw-plugin/releases/tag/2.20.0'

const FRONTMATTER = [
  '---',
  '',
  'excalidraw-plugin: parsed',
  'tags: [excalidraw]',
  '',
  '---',
  "==⚠  Switch to EXCALIDRAW VIEW in the MORE OPTIONS menu of this document. ⚠== You can decompress Drawing data with the command palette: 'Decompress current Excalidraw file'.",
  '',
  ''
].join('\n')

function drawingFile(sections: string[], fence: string, body: string): string {
  return [FRONTMATTER, ...sections, '%%', '## Drawing', `\`\`\`${fence}`, body, '```', '%%'].join(
    '\n'
  )
}

const JSON_SCENE = JSON.stringify(
  {
    type: 'excalidraw',
    version: 2,
    source: 'https://github.com/zsviczian/obsidian-excalidraw-plugin',
    elements: [{ id: 'hZoRi0Fz', type: 'text', text: 'accountId 로 연동할 때' }],
    appState: { gridSize: null, viewBackgroundColor: '#ffffff' },
    files: {}
  },
  null,
  '\t'
)

const EMBED_ID_1 = '23cdc8b4f52a917ad70b11a4e663b6e98fd51a50'
const EMBED_ID_2 = '3ed63c4fb1832385765be95955c587135f37082a'
const SECTIONS_WITH_EMBEDS = [
  '# Excalidraw Data',
  '',
  '## Text Elements',
  'accountId 로 연동할 때 ^hZoRi0Fz',
  '',
  '## Embedded Files',
  `${EMBED_ID_1}: [[Pasted Image 20260311140323_575.png]]`,
  '',
  `${EMBED_ID_2}: [[attachments/Pasted Image 20260311140323_595.png|320]]`,
  '',
  'f00d: [[Another drawing.excalidraw]]',
  ''
]

describe('readExcalidrawMarkdownDrawing', () => {
  it('decompresses a compressed-json drawing without an Excalidraw Data section', () => {
    const drawing = readExcalidrawMarkdownDrawing(
      drawingFile([], 'compressed-json', MINIMAL_PAYLOAD)
    )
    expect(JSON.parse(drawing.sceneJson)).toEqual({
      type: 'excalidraw',
      version: 2,
      source: MINIMAL_SCENE_SOURCE,
      elements: [],
      appState: { gridSize: null, viewBackgroundColor: '#ffffff' }
    })
    expect(drawing.embeds).toEqual([])
  })

  it('joins a compressed payload the plugin hard-wrapped across lines', () => {
    const wrapped = MINIMAL_PAYLOAD.match(/.{1,64}/g)!.join('\n\n')
    const drawing = readExcalidrawMarkdownDrawing(drawingFile([], 'compressed-json', wrapped))
    expect(JSON.parse(drawing.sceneJson).source).toBe(MINIMAL_SCENE_SOURCE)
  })

  it('reads a plain json drawing as-is and lists the embedded files', () => {
    const drawing = readExcalidrawMarkdownDrawing(
      drawingFile(SECTIONS_WITH_EMBEDS, 'json', JSON_SCENE)
    )
    expect(drawing.sceneJson).toBe(JSON_SCENE)
    expect(drawing.embeds).toEqual([
      { fileId: EMBED_ID_1, link: 'Pasted Image 20260311140323_575.png' },
      { fileId: EMBED_ID_2, link: 'attachments/Pasted Image 20260311140323_595.png|320' },
      { fileId: 'f00d', link: 'Another drawing.excalidraw' }
    ])
  })

  it('accepts CRLF line endings', () => {
    const content = drawingFile(SECTIONS_WITH_EMBEDS, 'json', JSON_SCENE).replace(/\n/g, '\r\n')
    const drawing = readExcalidrawMarkdownDrawing(content)
    expect(JSON.parse(drawing.sceneJson).elements).toHaveLength(1)
    expect(drawing.embeds).toHaveLength(3)
  })

  it('ignores a json fence that appears before the Drawing heading', () => {
    const notes = ['## Notes', '```json', '{"not":"the drawing"}', '```', '']
    const drawing = readExcalidrawMarkdownDrawing(drawingFile(notes, 'json', JSON_SCENE))
    expect(drawing.sceneJson).toBe(JSON_SCENE)
  })

  it('throws when there is no drawing block', () => {
    expect(() => readExcalidrawMarkdownDrawing(`${FRONTMATTER}# Excalidraw Data\n`)).toThrow(
      'No Excalidraw drawing block found'
    )
  })

  it('throws when the compressed payload cannot be decompressed', () => {
    expect(() =>
      readExcalidrawMarkdownDrawing(drawingFile([], 'compressed-json', '!!!not-base64'))
    ).toThrow('Could not decompress the drawing')
  })

  it('throws when the drawing is not an Excalidraw scene', () => {
    expect(() =>
      readExcalidrawMarkdownDrawing(drawingFile([], 'json', '{"type":"something-else"}'))
    ).toThrow()
    expect(() => readExcalidrawMarkdownDrawing(drawingFile([], 'json', '{"type":'))).toThrow()
  })
})

describe('Obsidian embed links', () => {
  it('strips alias and heading parts', () => {
    expect(getObsidianLinkPath('attachments/a.png|320')).toBe('attachments/a.png')
    expect(getObsidianLinkPath(' note.md#Heading ')).toBe('note.md')
  })

  it('only treats image extensions as drawable', () => {
    for (const name of ['a.png', 'a.JPG', 'a.jpeg', 'a.gif', 'a.webp', 'a.svg']) {
      expect(getEmbedImageMimeType(name)).not.toBeNull()
    }
    expect(getEmbedImageMimeType('a.svg')).toBe('image/svg+xml')
    for (const name of ['other.excalidraw', 'note.md', 'doc.pdf', 'no-extension']) {
      expect(getEmbedImageMimeType(name)).toBeNull()
    }
  })

  it('looks a bare name up next to the drawing', () => {
    expect(
      getObsidianLinkCandidatePaths('a.png', '/vault/Excalidraw/d.excalidraw.md', '/vault')
    ).toEqual(['/vault/Excalidraw/a.png'])
  })

  it('resolves a folder link from the vault root first, then from the drawing', () => {
    expect(
      getObsidianLinkCandidatePaths(
        'attachments/a.png',
        '/vault/Excalidraw/d.excalidraw.md',
        '/vault'
      )
    ).toEqual(['/vault/attachments/a.png', '/vault/Excalidraw/attachments/a.png'])
    expect(
      getObsidianLinkCandidatePaths('attachments/a.png', '/vault/Excalidraw/d.excalidraw.md', null)
    ).toEqual(['/vault/Excalidraw/attachments/a.png'])
  })

  it('resolves ./ and ../ links from the drawing folder', () => {
    expect(
      getObsidianLinkCandidatePaths(
        '../attachments/a.png',
        '/vault/Excalidraw/d.excalidraw.md',
        '/vault'
      )
    ).toEqual(['/vault/attachments/a.png'])
    expect(
      getObsidianLinkCandidatePaths('./img/a.png', '/vault/Excalidraw/d.excalidraw.md', '/vault')
    ).toEqual(['/vault/Excalidraw/img/a.png'])
  })

  it('keeps Windows separators', () => {
    expect(
      getObsidianLinkCandidatePaths(
        'attachments/a.png',
        'C:\\vault\\Excalidraw\\d.excalidraw.md',
        'C:\\vault'
      )
    ).toEqual(['C:\\vault\\attachments\\a.png', 'C:\\vault\\Excalidraw\\attachments\\a.png'])
  })

  it('finds a vault file by name or path suffix, case-insensitively, preferring the shallowest', () => {
    const files = [
      '/vault/deep/nested/attachments/A.png',
      '/vault/attachments/a.png',
      '/vault/attachments/b.png',
      '/outside/attachments/a.png'
    ]
    expect(findVaultFileForLink('A.PNG', files, '/vault')).toBe('/vault/attachments/a.png')
    expect(findVaultFileForLink('nested/attachments/a.png', files, '/vault')).toBe(
      '/vault/deep/nested/attachments/A.png'
    )
    expect(findVaultFileForLink('missing.png', files, '/vault')).toBeNull()
    // A name must match a whole path segment, not a suffix of another name.
    expect(findVaultFileForLink('.png', files, '/vault')).toBeNull()
  })
})
