import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Excalidraw, languages, loadFromBlob } from '@excalidraw/excalidraw'
import type {
  AppState,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState
} from '@excalidraw/excalidraw/types'
import '@excalidraw/excalidraw/index.css'
import { useDocumentDarkTheme } from '@/hooks/use-document-dark-theme'
import { translate } from '@/i18n/i18n'
import { joinPath } from '@/lib/path'
import { useAppStore } from '@/store'
import {
  listRuntimeFiles,
  readRuntimeFilePreview,
  runtimePathExists,
  type RuntimeFileOperationArgs
} from '@/runtime/runtime-file-client'
import { createRichMarkdownImageResolverContext } from './rich-markdown-image-context'
import { resolveRichMarkdownWorktreeRoot } from './useRichMarkdownSuperscriptLinkSetup'
import {
  readExcalidrawMarkdownDrawing,
  type ExcalidrawMarkdownDrawing
} from './excalidraw-markdown'
import {
  loadExcalidrawMarkdownImages,
  type ExcalidrawMarkdownImageSource
} from './excalidraw-markdown-images'
import { resolveExcalidrawLangCode } from './excalidraw-scene'

// Why: the user chose view-only support for Obsidian's `.excalidraw.md` format, so this viewer takes no
// buffer or save callbacks at all; rewriting the plugin's markdown wrapper could damage vault files.

type ExcalidrawMarkdownViewerProps = {
  content: string
  filePath: string
  worktreeId: string
  runtimeEnvironmentId?: string | null
}

type CanvasViewport = Pick<AppState, 'scrollX' | 'scrollY' | 'zoom'>

type CanvasMount = {
  key: number
  drawing: ExcalidrawMarkdownDrawing
  initialData: Promise<ExcalidrawInitialDataState>
}

const EXCALIDRAW_LANG_CODES = languages.map((language) => language.code)
const VIEW_ONLY_CANVAS_ACTIONS = {
  changeViewBackgroundColor: false,
  clearCanvas: false,
  export: false,
  loadScene: false,
  saveToActiveFile: false,
  toggleTheme: false
} as const

export default function ExcalidrawMarkdownViewer({
  content,
  ...props
}: ExcalidrawMarkdownViewerProps): React.JSX.Element {
  const parsed = useMemo(() => {
    try {
      return { drawing: readExcalidrawMarkdownDrawing(content), error: null }
    } catch (error) {
      return { drawing: null, error: error instanceof Error ? error.message : String(error) }
    }
  }, [content])

  if (parsed.drawing === null) {
    return (
      <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
        {translate(
          'auto.components.editor.ExcalidrawMarkdownViewer.dd523d4bdc',
          'Cannot display this Excalidraw drawing: {{value0}}',
          { value0: parsed.error }
        )}
      </div>
    )
  }
  return <ExcalidrawMarkdownCanvas drawing={parsed.drawing} {...props} />
}

function useImageSource(
  filePath: string,
  worktreeId: string,
  runtimeEnvironmentId: string | null | undefined
): ExcalidrawMarkdownImageSource {
  const settings = useAppStore((state) => state.settings)
  const worktreeRoot = useAppStore((state) => resolveRichMarkdownWorktreeRoot(state, worktreeId))
  return useMemo(() => {
    const resolved = createRichMarkdownImageResolverContext({
      filePath,
      runtimeEnvironmentId,
      settings,
      worktreeId,
      worktreeRoot
    }).runtimeContext
    // Why: same routing as markdown images, so SSH and runtime-environment files read from their owning host.
    const context: RuntimeFileOperationArgs | null = resolved
      ? { ...resolved, connectionId: resolved.connectionId ?? undefined }
      : null
    return {
      pathExists: (path) =>
        context ? runtimePathExists(context, path) : window.api.fs.pathExists({ filePath: path }),
      listFiles: async () => {
        if (!context || !worktreeRoot) {
          return []
        }
        const files = await listRuntimeFiles(context, { rootPath: worktreeRoot })
        return files.map((relativePath) => joinPath(worktreeRoot, relativePath))
      },
      readImage: (path) =>
        context
          ? readRuntimeFilePreview(context, path)
          : window.api.fs.readFile({ filePath: path }),
      fallbackSearchRoot: worktreeRoot
    }
  }, [filePath, runtimeEnvironmentId, settings, worktreeId, worktreeRoot])
}

function loadScene(sceneJson: string, viewport: CanvasViewport | null) {
  return loadFromBlob(new Blob([sceneJson], { type: 'application/json' }), null, null).then(
    (scene): ExcalidrawInitialDataState =>
      viewport
        ? { ...scene, appState: { ...scene.appState, ...viewport } }
        : { ...scene, scrollToContent: true }
  )
}

function ExcalidrawMarkdownCanvas({
  drawing,
  filePath,
  worktreeId,
  runtimeEnvironmentId
}: Omit<ExcalidrawMarkdownViewerProps, 'content'> & {
  drawing: ExcalidrawMarkdownDrawing
}): React.JSX.Element {
  const isDark = useDocumentDarkTheme()
  const { i18n } = useTranslation()
  const imageSource = useImageSource(filePath, worktreeId, runtimeEnvironmentId)
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null)
  const awaitingFitRef = useRef(false)
  const [canvasMount, setCanvasMount] = useState<CanvasMount>(() => ({
    key: 0,
    drawing,
    initialData: loadScene(drawing.sceneJson, null).then((scene) => {
      awaitingFitRef.current = true
      return scene
    })
  }))

  // Why: a disk reload (e.g. an edit made in Obsidian) replaces the drawing; remount so every element
  // and image comes from the new file, keeping the current scroll and zoom.
  useEffect(() => {
    if (drawing === canvasMount.drawing) {
      return
    }
    const appState = apiRef.current?.getAppState()
    const viewport = appState
      ? { scrollX: appState.scrollX, scrollY: appState.scrollY, zoom: appState.zoom }
      : null
    setCanvasMount({
      key: canvasMount.key + 1,
      drawing,
      initialData: loadScene(drawing.sceneJson, viewport)
    })
  }, [canvasMount, drawing])

  useEffect(() => {
    let cancelled = false
    void loadExcalidrawMarkdownImages(canvasMount.drawing.embeds, filePath, imageSource).then(
      (files) => {
        if (!cancelled && files.length > 0) {
          apiRef.current?.addFiles(files)
        }
      }
    )
    return () => {
      cancelled = true
    }
  }, [canvasMount, filePath, imageSource])

  const handleChange = useCallback((elements: readonly unknown[]) => {
    if (!awaitingFitRef.current) {
      return
    }
    awaitingFitRef.current = false
    // Why: fitting an empty drawing jumps to Excalidraw's maximum zoom.
    if (elements.length > 0) {
      apiRef.current?.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.9 })
    }
  }, [])

  return (
    <div className="h-full min-h-0">
      <Excalidraw
        key={canvasMount.key}
        initialData={canvasMount.initialData}
        excalidrawAPI={(api) => {
          apiRef.current = api
        }}
        onChange={handleChange}
        theme={isDark ? 'dark' : 'light'}
        langCode={resolveExcalidrawLangCode(i18n.language, EXCALIDRAW_LANG_CODES)}
        viewModeEnabled
        UIOptions={{ canvasActions: VIEW_ONLY_CANVAS_ACTIONS }}
      />
    </div>
  )
}
