// @vitest-environment happy-dom
//
// Drives the real ExcalidrawMarkdownViewer against a stand-in Excalidraw canvas (the package needs
// a real 2D canvas) and stand-in file routes, so parsing, image lookup, and remounts run as in the app.

import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type * as ReactI18next from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type FakeScene = {
  elements: { id: string; type: string; fileId?: string }[]
  appState: Record<string, unknown>
  files: Record<string, unknown>
  scrollToContent?: boolean
}
type FakeMount = {
  props: {
    viewModeEnabled?: boolean
    UIOptions?: { canvasActions?: Record<string, boolean> }
    onChange?: (elements: unknown[]) => void
  }
  initialData: Promise<FakeScene>
  api: {
    getAppState: () => { scrollX: number; scrollY: number; zoom: { value: number } }
    scrollToContent: ReturnType<typeof vi.fn>
    addFiles: ReturnType<typeof vi.fn>
  }
}

const mounts = vi.hoisted(() => [] as FakeMount[])
const files = vi.hoisted(() => ({}) as Record<string, string>)
const runtime = vi.hoisted(() => ({
  listRuntimeFiles: vi.fn(),
  readRuntimeFilePreview: vi.fn(),
  runtimePathExists: vi.fn()
}))

vi.mock('@excalidraw/excalidraw', async () => {
  const React = await import('react')
  function Excalidraw(
    props: FakeMount['props'] & {
      initialData: Promise<FakeScene>
      excalidrawAPI: (api: FakeMount['api']) => void
    }
  ): null {
    const mountRef = React.useRef<FakeMount | null>(null)
    if (mountRef.current === null) {
      const mount: FakeMount = {
        props,
        initialData: props.initialData,
        api: {
          getAppState: () => ({ scrollX: 40, scrollY: -12, zoom: { value: 2.5 } }),
          scrollToContent: vi.fn(),
          addFiles: vi.fn()
        }
      }
      mountRef.current = mount
      mounts.push(mount)
      // Like Excalidraw, hand out the API while constructing, before effects run.
      props.excalidrawAPI(mount.api)
    }
    mountRef.current.props = props
    return null
  }
  return {
    Excalidraw,
    languages: [{ code: 'en' }],
    loadFromBlob: async (blob: Blob) => {
      const data = JSON.parse(await blob.text()) as Partial<FakeScene>
      return {
        elements: data.elements ?? [],
        appState: data.appState ?? {},
        files: data.files ?? {}
      }
    }
  }
})
vi.mock('@excalidraw/excalidraw/index.css', () => ({}))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof ReactI18next>()),
  useTranslation: () => ({ i18n: { language: 'en' } })
}))
vi.mock('@/hooks/use-document-dark-theme', () => ({ useDocumentDarkTheme: () => false }))
vi.mock('@/store', () => ({
  useAppStore: (selector: (state: { settings: null }) => unknown) => selector({ settings: null })
}))
vi.mock('./useRichMarkdownSuperscriptLinkSetup', () => ({
  resolveRichMarkdownWorktreeRoot: () => '/vault'
}))
vi.mock('./rich-markdown-image-context', () => ({
  createRichMarkdownImageResolverContext: () => ({
    filePath: '',
    runtimeContext: {
      settings: null,
      worktreeId: 'wt-1',
      worktreePath: '/vault',
      connectionId: null
    }
  })
}))
vi.mock('@/runtime/runtime-file-client', () => runtime)

const { default: ExcalidrawMarkdownViewer } = await import('./ExcalidrawMarkdownViewer')

const DRAWING_PATH = '/vault/Excalidraw/Drawing.excalidraw.md'

function drawingMarkdown(scene: Partial<FakeScene>, embeds: string[] = []): string {
  return [
    '---',
    'excalidraw-plugin: parsed',
    '---',
    '# Excalidraw Data',
    '## Embedded Files',
    ...embeds,
    '%%',
    '## Drawing',
    '```json',
    JSON.stringify({ type: 'excalidraw', version: 2, elements: [], appState: {}, ...scene }),
    '```',
    '%%'
  ].join('\n')
}

let root: Root | null = null
let container: HTMLDivElement | null = null
let setContent: (content: string) => void = () => {}

function Harness({ initial }: { initial: string }): React.JSX.Element {
  const [content, setState] = useState(initial)
  setContent = setState
  return <ExcalidrawMarkdownViewer content={content} filePath={DRAWING_PATH} worktreeId="wt-1" />
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 10; i++) {
      await Promise.resolve()
    }
  })
}

async function mountViewer(initial: string): Promise<void> {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(<Harness initial={initial} />)
  })
  await settle()
}

beforeEach(() => {
  mounts.length = 0
  for (const key of Object.keys(files)) {
    delete files[key]
  }
  runtime.runtimePathExists.mockImplementation(
    async (_context: unknown, path: string) =>
      path in files || Object.keys(files).some((file) => file.startsWith(`${path}/`))
  )
  runtime.listRuntimeFiles.mockImplementation(async () =>
    Object.keys(files).map((path) => path.slice('/vault/'.length))
  )
  runtime.readRuntimeFilePreview.mockImplementation(async (_context: unknown, path: string) => ({
    content: files[path],
    isBinary: true,
    mimeType: 'image/png'
  }))
})

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
  vi.clearAllMocks()
})

describe('ExcalidrawMarkdownViewer', () => {
  it('renders the drawing view-only, without file or theme actions', async () => {
    await mountViewer(drawingMarkdown({ elements: [{ id: 'box', type: 'rectangle' }] }))
    expect(mounts).toHaveLength(1)
    const [mount] = mounts
    expect(mount.props.viewModeEnabled).toBe(true)
    expect(mount.props.UIOptions?.canvasActions).toMatchObject({
      clearCanvas: false,
      export: false,
      loadScene: false,
      saveToActiveFile: false,
      toggleTheme: false
    })
    const scene = await mount.initialData
    expect(scene.elements.map((element) => element.id)).toEqual(['box'])
    expect(scene.scrollToContent).toBe(true)
    act(() => mount.props.onChange?.(scene.elements))
    expect(mount.api.scrollToContent).toHaveBeenCalledWith(undefined, {
      fitToViewport: true,
      viewportZoomFactor: 0.9
    })
  })

  it('does not zoom an empty drawing to fit', async () => {
    await mountViewer(drawingMarkdown({ elements: [] }))
    const [mount] = mounts
    await mount.initialData
    act(() => mount.props.onChange?.([]))
    expect(mount.api.scrollToContent).not.toHaveBeenCalled()
  })

  it('adds embedded images found elsewhere in the vault to the canvas', async () => {
    files['/vault/.obsidian/app.json'] = ''
    files['/vault/attachments/Pasted Image.png'] = 'UE5H'
    await mountViewer(
      drawingMarkdown({ elements: [{ id: 'pic', type: 'image', fileId: 'img-1' }] }, [
        'img-1: [[Pasted Image.png]]',
        'gone: [[Missing.png]]'
      ])
    )
    expect(mounts[0].api.addFiles).toHaveBeenCalledTimes(1)
    expect(mounts[0].api.addFiles.mock.calls[0][0]).toMatchObject([
      { id: 'img-1', mimeType: 'image/png', dataURL: 'data:image/png;base64,UE5H' }
    ])
    expect(runtime.listRuntimeFiles).toHaveBeenCalledWith(expect.anything(), { rootPath: '/vault' })
  })

  it('remounts with the new drawing and keeps the viewport when the file changes on disk', async () => {
    await mountViewer(drawingMarkdown({ elements: [{ id: 'old', type: 'rectangle' }] }))
    act(() => setContent(drawingMarkdown({ elements: [{ id: 'new', type: 'ellipse' }] })))
    await settle()
    expect(mounts).toHaveLength(2)
    const scene = await mounts[1].initialData
    expect(scene.elements.map((element) => element.id)).toEqual(['new'])
    expect(scene.appState).toMatchObject({ scrollX: 40, scrollY: -12, zoom: { value: 2.5 } })
    expect(scene.scrollToContent).toBeUndefined()
  })

  it('shows an error instead of a canvas when the drawing cannot be read', async () => {
    await mountViewer('---\nexcalidraw-plugin: parsed\n---\n# Just notes\n')
    expect(mounts).toHaveLength(0)
    expect(container?.textContent).toContain('No Excalidraw drawing block found')
  })
})
