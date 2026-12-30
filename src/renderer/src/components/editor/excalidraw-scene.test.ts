import { describe, expect, it } from 'vitest'
import {
  getExcalidrawSceneChangeKey,
  mergeExcalidrawSceneWithOriginal,
  readExcalidrawSceneOriginal,
  readExcalidrawSceneSource,
  resolveExcalidrawLangCode,
  withExcalidrawSceneSource
} from './excalidraw-scene'

describe('readExcalidrawSceneSource', () => {
  it('treats an empty file as a blank scene', () => {
    expect(readExcalidrawSceneSource('  \n')).toBeUndefined()
  })

  it('returns the source of a valid scene', () => {
    expect(
      readExcalidrawSceneSource('{"type":"excalidraw","source":"https://excalidraw.com"}')
    ).toBe('https://excalidraw.com')
  })

  it('rejects JSON that is not an Excalidraw scene', () => {
    expect(() => readExcalidrawSceneSource('{"type":"tldraw"}')).toThrow()
    expect(() => readExcalidrawSceneSource('{not json')).toThrow()
  })
})

describe('withExcalidrawSceneSource', () => {
  it('restores the original source and keeps the rest of the scene', () => {
    const exported = JSON.stringify({
      type: 'excalidraw',
      version: 2,
      source: 'app://orca',
      elements: [{ id: 'a' }]
    })
    expect(JSON.parse(withExcalidrawSceneSource(exported, 'https://excalidraw.com'))).toEqual({
      type: 'excalidraw',
      version: 2,
      source: 'https://excalidraw.com',
      elements: [{ id: 'a' }]
    })
  })

  it('leaves the export untouched when the file had no source', () => {
    const exported = '{"type":"excalidraw","source":"app://orca"}'
    expect(withExcalidrawSceneSource(exported, undefined)).toBe(exported)
  })
})

describe('resolveExcalidrawLangCode', () => {
  const supported = ['en', 'ja-JP', 'zh-CN', 'zh-TW', 'pt-PT', 'pt-BR']

  it.each([
    ['ja', 'ja-JP'],
    ['zh', 'zh-CN'],
    ['pt-BR', 'pt-BR'],
    ['zh-Hant', 'zh-TW'],
    ['zh-HK', 'zh-TW'],
    ['zh-Hant-HK', 'zh-TW'],
    ['zh-Hans', 'zh-CN'],
    ['xx', 'en'],
    [undefined, 'en']
  ])('maps %s to %s', (language, expected) => {
    expect(resolveExcalidrawLangCode(language, supported)).toBe(expected)
  })
})

describe('getExcalidrawSceneChangeKey', () => {
  const appState = {
    viewBackgroundColor: '#ffffff',
    gridModeEnabled: false,
    gridSize: 20,
    gridStep: 5
  }

  it('changes when only exported grid settings change', () => {
    const base = getExcalidrawSceneChangeKey(7, appState, 0)
    expect(getExcalidrawSceneChangeKey(7, { ...appState, gridModeEnabled: true }, 0)).not.toBe(base)
    expect(getExcalidrawSceneChangeKey(7, { ...appState, gridSize: 40 }, 0)).not.toBe(base)
    expect(getExcalidrawSceneChangeKey(7, { ...appState, gridStep: 2 }, 0)).not.toBe(base)
  })

  it('is stable when nothing exported changed', () => {
    expect(getExcalidrawSceneChangeKey(7, { ...appState }, 1)).toBe(
      getExcalidrawSceneChangeKey(7, appState, 1)
    )
  })
})

describe('mergeExcalidrawSceneWithOriginal', () => {
  const PLUGIN_SOURCE = 'https://github.com/zsviczian/obsidian-excalidraw-plugin/releases/tag2.23.3'

  function text(id: string, body: string, extra: Record<string, unknown> = {}) {
    return { id, type: 'text', x: 0, text: body, originalText: body, ...extra }
  }

  // An Obsidian plugin file: rawText sits before hasTextLink, appState carries plugin defaults.
  const pluginFile = {
    type: 'excalidraw',
    version: 2,
    source: PLUGIN_SOURCE,
    elements: [
      text('kept', '그대로', { rawText: '그대로', hasTextLink: false }),
      text('link', '문서', { rawText: '[[문서]]', hasTextLink: true }),
      text('edited', '고치기 전', { rawText: '고치기 전', hasTextLink: false }),
      text('wrapped', '긴\n문장', {
        originalText: '긴 문장',
        rawText: '긴 문장',
        hasTextLink: false
      }),
      { id: 'box', type: 'rectangle', x: 0 }
    ],
    appState: {
      theme: 'light',
      viewBackgroundColor: '#ffffff',
      currentItemFontFamily: 1,
      gridSize: 20,
      scrollX: 60
    },
    files: {},
    pluginOnly: { kept: true }
  }

  // What Excalidraw exports after loading that file: rawText and plugin appState are gone.
  function exported(elements: unknown[]): string {
    return JSON.stringify(
      {
        type: 'excalidraw',
        version: 2,
        source: 'app://orca',
        elements,
        appState: {
          gridSize: 40,
          gridStep: 5,
          gridModeEnabled: true,
          viewBackgroundColor: '#000000'
        },
        files: {}
      },
      null,
      2
    )
  }

  const untouched = [
    text('kept', '그대로', { hasTextLink: false }),
    text('link', '문서', { hasTextLink: true }),
    text('edited', '고치기 전', { hasTextLink: false }),
    text('wrapped', '긴\n문장', { originalText: '긴 문장', hasTextLink: false }),
    { id: 'box', type: 'rectangle', x: 5 }
  ]

  function merge(elements: unknown[], file: unknown = pluginFile) {
    const original = readExcalidrawSceneOriginal(JSON.stringify(file, null, 2))
    return JSON.parse(mergeExcalidrawSceneWithOriginal(exported(elements), original))
  }

  function rawTexts(scene: { elements: Record<string, unknown>[] }) {
    return Object.fromEntries(scene.elements.map((element) => [element.id, element.rawText]))
  }

  it('restores rawText of texts that were not edited, including link markup, in its original slot', () => {
    const scene = merge(untouched)
    expect(rawTexts(scene)).toMatchObject({ kept: '그대로', link: '[[문서]]', wrapped: '긴 문장' })
    expect(Object.keys(scene.elements[1])).toEqual(Object.keys(pluginFile.elements[1]))
    expect(scene.elements[4]).toEqual({ id: 'box', type: 'rectangle', x: 5 })
  })

  it('keeps rawText when a bound text is only re-wrapped', () => {
    const rewrapped = untouched.map((element) =>
      element.id === 'wrapped' ? { ...element, text: '긴 문\n장' } : element
    )
    expect(rawTexts(merge(rewrapped)).wrapped).toBe('긴 문장')
  })

  it('moves rawText to the new wording when the text was edited, using the unwrapped body', () => {
    const edited = untouched.map((element) =>
      element.id === 'edited'
        ? text('edited', '고친\n뒤', { originalText: '고친 뒤', hasTextLink: false })
        : element
    )
    expect(rawTexts(merge(edited)).edited).toBe('고친 뒤')
  })

  it('gives a new text element rawText equal to its body in a file that tracks rawText', () => {
    const scene = merge([...untouched, text('new', '새 글')])
    expect(rawTexts(scene).new).toBe('새 글')
  })

  it('keeps plugin appState and overrides only the four exported keys', () => {
    expect(merge(untouched).appState).toEqual({
      theme: 'light',
      viewBackgroundColor: '#000000',
      currentItemFontFamily: 1,
      gridSize: 40,
      scrollX: 60,
      gridStep: 5,
      gridModeEnabled: true
    })
  })

  it('keeps top-level keys only the original has, in the original order, with its source', () => {
    const scene = merge(untouched)
    expect(Object.keys(scene)).toEqual(Object.keys(pluginFile))
    expect(scene.pluginOnly).toEqual({ kept: true })
    expect(scene.source).toBe(PLUGIN_SOURCE)
  })

  it('writes the save with the original indentation and trailing newline', () => {
    const original = readExcalidrawSceneOriginal(`${JSON.stringify(pluginFile, null, '\t')}\n`)
    const saved = mergeExcalidrawSceneWithOriginal(exported(untouched), original)
    expect(saved.startsWith('{\n\t"type": "excalidraw",')).toBe(true)
    expect(saved.endsWith('}\n')).toBe(true)
  })

  it('saves a file without plugin fields exactly as the plain export did', () => {
    const plainFile = {
      type: 'excalidraw',
      version: 2,
      source: 'https://excalidraw.com',
      elements: [text('kept', '그대로')],
      appState: { gridSize: 20, viewBackgroundColor: '#ffffff' },
      files: {}
    }
    const original = readExcalidrawSceneOriginal(`${JSON.stringify(plainFile, null, '\t')}\n`)
    const plainExport = exported([text('kept', '그대로'), text('new', '새 글')])
    expect(mergeExcalidrawSceneWithOriginal(plainExport, original)).toBe(
      withExcalidrawSceneSource(plainExport, 'https://excalidraw.com')
    )
  })

  it('treats an empty file as a plain scene', () => {
    const plainExport = exported([text('new', '새 글')])
    expect(mergeExcalidrawSceneWithOriginal(plainExport, readExcalidrawSceneOriginal(''))).toBe(
      plainExport
    )
  })
})
