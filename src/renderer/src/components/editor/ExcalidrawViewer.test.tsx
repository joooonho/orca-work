// @vitest-environment happy-dom
//
// Drives the real ExcalidrawViewer against a stand-in Excalidraw canvas (the
// package needs a real 2D canvas), so the debounce, dirty-hint, and external
// replacement logic run as in the app while the test controls onChange.

import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type * as ReactI18next from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPendingEditorChange } from './editor-pending-flush'

type FakeElement = {
  id: string
  type: string
  version: number
  isDeleted?: boolean
  text?: string
  originalText?: string
  rawText?: string
}
type FakeFile = { id: string; mimeType: string; dataURL: string }
type FakeAppState = {
  viewBackgroundColor: string
  gridModeEnabled: boolean
  gridSize: number
  gridStep: number
  scrollX: number
  scrollY: number
  zoom: { value: number }
}
type FakeScene = {
  elements: FakeElement[]
  appState: Partial<FakeAppState>
  files: Record<string, FakeFile>
}
type FakeMount = {
  initialData: Promise<FakeScene>
  scene: FakeScene | null
  appState: FakeAppState
  unmounted: boolean
  onChange: (
    elements: FakeElement[],
    appState: FakeAppState,
    files: Record<string, FakeFile>
  ) => void
  api: {
    getAppState: () => FakeAppState
    scrollToContent: ReturnType<typeof vi.fn>
    addFiles: ReturnType<typeof vi.fn>
    updateScene: ReturnType<typeof vi.fn>
  }
}

const mounts = vi.hoisted(() => [] as FakeMount[])
const storeState = vi.hoisted(() => ({
  openFiles: [{ id: 'file-1' }] as { id: string }[],
  keybindings: {}
}))

vi.mock('@excalidraw/excalidraw', async () => {
  const React = await import('react')
  const defaultAppState: FakeAppState = {
    viewBackgroundColor: '#ffffff',
    gridModeEnabled: false,
    gridSize: 20,
    gridStep: 5,
    scrollX: 0,
    scrollY: 0,
    zoom: { value: 1 }
  }
  function Excalidraw(props: {
    initialData: Promise<FakeScene>
    onChange: FakeMount['onChange']
    excalidrawAPI: (api: FakeMount['api']) => void
  }): null {
    const mountRef = React.useRef<FakeMount | null>(null)
    if (mountRef.current === null) {
      const mount: FakeMount = {
        initialData: props.initialData,
        scene: null,
        appState: { ...defaultAppState },
        unmounted: false,
        onChange: props.onChange,
        api: {
          getAppState: () => mount.appState,
          scrollToContent: vi.fn(),
          addFiles: vi.fn(),
          updateScene: vi.fn()
        }
      }
      mountRef.current = mount
      mounts.push(mount)
    }
    mountRef.current.onChange = props.onChange
    React.useEffect(() => {
      const mount = mountRef.current!
      props.excalidrawAPI(mount.api)
      void mount.initialData.then((scene) => {
        if (mount.unmounted) {
          return
        }
        mount.scene = scene
        mount.appState = { ...mount.appState, ...scene.appState }
        mount.onChange(scene.elements, mount.appState, scene.files)
      })
      return () => {
        mount.unmounted = true
      }
      // oxlint-disable-next-line react-hooks/exhaustive-deps -- mirrors Excalidraw reading initialData once per mount
    }, [])
    return null
  }
  return {
    Excalidraw,
    getNonDeletedElements: (elements: FakeElement[]) => elements.filter((e) => !e.isDeleted),
    hashElementsVersion: (elements: FakeElement[]) =>
      elements.reduce((sum, element) => sum + element.version, 0),
    languages: [{ code: 'en' }],
    loadFromBlob: async (blob: Blob) => {
      const data = JSON.parse(await blob.text()) as Partial<FakeScene>
      return {
        // Like Excalidraw's restore, drop the Obsidian plugin's rawText.
        elements: (data.elements ?? []).map(({ rawText: _rawText, ...element }) => element),
        appState: { ...defaultAppState, ...data.appState },
        files: data.files ?? {}
      }
    },
    serializeAsJSON: (
      elements: FakeElement[],
      appState: FakeAppState,
      files: Record<string, FakeFile>
    ) =>
      JSON.stringify(
        {
          type: 'excalidraw',
          version: 2,
          source: 'app://orca',
          elements,
          appState: { viewBackgroundColor: appState.viewBackgroundColor },
          files
        },
        null,
        2
      )
  }
})
vi.mock('@excalidraw/excalidraw/index.css', () => ({}))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof ReactI18next>()),
  useTranslation: () => ({ i18n: { language: 'en' } })
}))
vi.mock('@/hooks/use-document-dark-theme', () => ({ useDocumentDarkTheme: () => false }))
vi.mock('@/store', () => ({ useAppStore: { getState: () => storeState } }))

const { default: ExcalidrawViewer } = await import('./ExcalidrawViewer')

const SOURCE = 'https://github.com/zsviczian/obsidian-excalidraw-plugin'

function sceneJson(scene: { elements: FakeElement[]; files?: Record<string, FakeFile> }): string {
  return JSON.stringify(
    {
      type: 'excalidraw',
      version: 2,
      source: SOURCE,
      elements: scene.elements,
      appState: { viewBackgroundColor: '#ffffff' },
      files: scene.files ?? {}
    },
    null,
    2
  )
}

const box: FakeElement = { id: 'box', type: 'rectangle', version: 3 }
const image: FakeElement = { id: 'pic', type: 'image', version: 1 }
const imageFile = (dataURL: string): FakeFile => ({ id: 'img-1', mimeType: 'image/png', dataURL })

let root: Root | null = null
let container: HTMLDivElement | null = null
let setBuffer: (content: string) => void = () => {}
const onContentChange = vi.fn()
const onDirtyStateHint = vi.fn()

function Harness({ initial }: { initial: string }): React.JSX.Element {
  // Why: mirrors the editor panel — a published draft comes straight back as the content prop.
  const [content, setContent] = useState(initial)
  setBuffer = setContent
  return (
    <ExcalidrawViewer
      content={content}
      fileId="file-1"
      readOnly={false}
      onContentChange={(next) => {
        onContentChange(next)
        setContent(next)
      }}
      onDirtyStateHint={onDirtyStateHint}
      onSave={async () => true}
    />
  )
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 5; i++) {
      await Promise.resolve()
    }
  })
}

async function mountViewer(initial: string): Promise<FakeMount> {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(<Harness initial={initial} />)
  })
  await settle()
  return mounts.at(-1)!
}

function editOn(mount: FakeMount, elements: FakeElement[]): void {
  act(() => {
    mount.onChange(elements, mount.appState, mount.scene?.files ?? {})
  })
}

function publishedScene(callIndex = -1): FakeScene & { source: string } {
  return JSON.parse(onContentChange.mock.calls.at(callIndex)![0] as string)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  mounts.length = 0
  storeState.openFiles = [{ id: 'file-1' }]
  onContentChange.mockReset()
  onDirtyStateHint.mockReset()
})

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
  vi.useRealTimers()
})

describe('ExcalidrawViewer', () => {
  it('opens without publishing or marking the tab dirty', async () => {
    await mountViewer(sceneJson({ elements: [box] }))
    act(() => vi.advanceTimersByTime(1000))
    expect(onContentChange).not.toHaveBeenCalled()
    expect(onDirtyStateHint).not.toHaveBeenCalled()
  })

  it('marks the tab dirty at the first edit and publishes after the debounce, keeping source', async () => {
    const mount = await mountViewer(sceneJson({ elements: [box] }))
    editOn(mount, [box, { id: 'drawn', type: 'ellipse', version: 1 }])
    expect(onDirtyStateHint).toHaveBeenCalledWith(true)
    expect(onContentChange).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(300))
    expect(publishedScene().elements.map((element) => element.id)).toEqual(['box', 'drawn'])
    expect(publishedScene().source).toBe(SOURCE)
  })

  it('keeps an edit still in the debounce window when replacement content arrives', async () => {
    const mount = await mountViewer(sceneJson({ elements: [box] }))
    editOn(mount, [box, { id: 'drawn', type: 'ellipse', version: 1 }])

    // A clean-tab disk reload that was already in flight lands before the debounce fires.
    await act(async () => {
      setBuffer(sceneJson({ elements: [{ ...box, version: 9 }] }))
    })
    await settle()

    expect(onContentChange).toHaveBeenCalledTimes(1)
    expect(publishedScene().elements.map((element) => element.id)).toEqual(['box', 'drawn'])
    expect(mounts).toHaveLength(1)

    act(() => vi.advanceTimersByTime(1000))
    expect(onContentChange).toHaveBeenCalledTimes(1)
  })

  it('remounts with the new image when a file id keeps its id but changes data on disk', async () => {
    const first = await mountViewer(
      sceneJson({ elements: [box, image], files: { 'img-1': imageFile('data:old') } })
    )
    first.appState = { ...first.appState, scrollX: 120, scrollY: -40, zoom: { value: 2 } }

    await act(async () => {
      setBuffer(sceneJson({ elements: [box, image], files: { 'img-1': imageFile('data:new') } }))
    })
    await settle()

    expect(first.unmounted).toBe(true)
    expect(first.api.addFiles).not.toHaveBeenCalled()
    const second = mounts.at(-1)!
    expect(second).not.toBe(first)
    expect(second.scene?.files['img-1'].dataURL).toBe('data:new')
    expect(second.scene?.appState).toMatchObject({ scrollX: 120, scrollY: -40, zoom: { value: 2 } })
    // Reloading is not an edit.
    expect(onContentChange).not.toHaveBeenCalled()

    editOn(second, [{ ...box, version: 4 }, image])
    act(() => vi.advanceTimersByTime(300))
    expect(publishedScene().files['img-1'].dataURL).toBe('data:new')
  })

  it('republishes the buffer when an edit nets out so the dirty hint is recomputed', async () => {
    const initial = sceneJson({ elements: [box] })
    const mount = await mountViewer(initial)
    editOn(mount, [{ ...box, version: 4 }])
    editOn(mount, [box])
    act(() => vi.advanceTimersByTime(300))
    expect(onContentChange).toHaveBeenCalledTimes(1)
    expect(onContentChange).toHaveBeenCalledWith(initial)
  })

  it('hands a pending edit to the editor flush registry', async () => {
    const mount = await mountViewer(sceneJson({ elements: [box] }))
    editOn(mount, [box, { id: 'drawn', type: 'ellipse', version: 1 }])
    act(() => flushPendingEditorChange('file-1'))
    expect(publishedScene().elements.map((element) => element.id)).toEqual(['box', 'drawn'])
  })

  it('publishes a pending edit when the diagram unmounts for the Source view', async () => {
    const mount = await mountViewer(sceneJson({ elements: [box] }))
    editOn(mount, [box, { id: 'drawn', type: 'ellipse', version: 1 }])
    act(() => root?.unmount())
    root = null
    expect(publishedScene().elements.map((element) => element.id)).toEqual(['box', 'drawn'])
  })

  it('carries an Obsidian file rawText and plugin appState into a save, and opening alone writes nothing', async () => {
    const pluginFile = JSON.stringify(
      {
        type: 'excalidraw',
        version: 2,
        source: SOURCE,
        elements: [
          {
            id: 'label',
            type: 'text',
            version: 1,
            text: '문서',
            originalText: '문서',
            rawText: '[[문서]]'
          }
        ],
        appState: { theme: 'light', viewBackgroundColor: '#ffffff', currentItemFontFamily: 1 },
        files: {}
      },
      null,
      '\t'
    )
    const mount = await mountViewer(pluginFile)
    act(() => vi.advanceTimersByTime(1000))
    expect(onContentChange).not.toHaveBeenCalled()
    expect(onDirtyStateHint).not.toHaveBeenCalled()

    editOn(mount, [...mount.scene!.elements, { id: 'drawn', type: 'ellipse', version: 1 }])
    act(() => vi.advanceTimersByTime(300))
    const saved = publishedScene()
    expect(saved.elements.find((element) => element.id === 'label')?.rawText).toBe('[[문서]]')
    expect(saved.appState).toMatchObject({ theme: 'light', currentItemFontFamily: 1 })
    expect(saved.source).toBe(SOURCE)
    expect(onContentChange.mock.calls.at(-1)![0]).toMatch(/^\{\n\t"type"/)
  })

  it('drops a pending edit on unmount once its tab was closed', async () => {
    const mount = await mountViewer(sceneJson({ elements: [box] }))
    editOn(mount, [box, { id: 'drawn', type: 'ellipse', version: 1 }])
    storeState.openFiles = []
    act(() => root?.unmount())
    root = null
    expect(onContentChange).not.toHaveBeenCalled()
  })
})
