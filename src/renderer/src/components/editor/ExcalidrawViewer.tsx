import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Excalidraw,
  getNonDeletedElements,
  hashElementsVersion,
  languages,
  loadFromBlob,
  serializeAsJSON
} from '@excalidraw/excalidraw'
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState
} from '@excalidraw/excalidraw/types'
import type {
  ExcalidrawElement,
  OrderedExcalidrawElement
} from '@excalidraw/excalidraw/element/types'
import '@excalidraw/excalidraw/index.css'
import { useDocumentDarkTheme } from '@/hooks/use-document-dark-theme'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { installEditorSaveShortcut } from './editor-shortcuts'
import { registerPendingEditorFlush } from './editor-pending-flush'
import {
  EMPTY_EXCALIDRAW_SCENE,
  getExcalidrawSceneChangeKey,
  mergeExcalidrawSceneWithOriginal,
  readExcalidrawSceneOriginal,
  readExcalidrawSceneSource,
  resolveExcalidrawLangCode
} from './excalidraw-scene'

type ExcalidrawViewerProps = {
  content: string
  fileId: string
  readOnly: boolean
  onContentChange: (content: string) => void
  onDirtyStateHint: (dirty: boolean) => void
  onSave: (content: string) => Promise<boolean>
}

type CanvasViewport = Pick<AppState, 'scrollX' | 'scrollY' | 'zoom'>

type CanvasMount = {
  key: number
  initialData: Promise<ExcalidrawInitialDataState>
}

const FLUSH_DELAY_MS = 300
const EXCALIDRAW_LANG_CODES = languages.map((language) => language.code)

function loadScene(content: string) {
  const json = content.trim() === '' ? EMPTY_EXCALIDRAW_SCENE : content
  return loadFromBlob(new Blob([json], { type: 'application/json' }), null, null)
}

export default function ExcalidrawViewer(props: ExcalidrawViewerProps): React.JSX.Element {
  const parseError = useMemo(() => {
    try {
      readExcalidrawSceneSource(props.content)
      return null
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  }, [props.content])

  if (parseError !== null) {
    return (
      <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
        {translate(
          'auto.components.editor.ExcalidrawViewer.4b306c693f',
          'Cannot display this Excalidraw file: {{value0}}',
          { value0: parseError }
        )}
      </div>
    )
  }
  return <ExcalidrawCanvas {...props} />
}

function ExcalidrawCanvas({
  content,
  fileId,
  readOnly,
  onContentChange,
  onDirtyStateHint,
  onSave
}: ExcalidrawViewerProps): React.JSX.Element {
  const isDark = useDocumentDarkTheme()
  const { i18n } = useTranslation()
  const rootRef = useRef<HTMLDivElement>(null)
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null)
  // Why: the canvas owns the scene after mount; this tracks what the editor buffer already holds.
  const canvasContentRef = useRef(content)
  // Why: saves merge into the file this canvas loaded, so plugin-only fields the export drops survive.
  const originalRef = useRef(readExcalidrawSceneOriginal(content))
  // Why: Excalidraw repairs and normalizes scenes as it applies them, so the baseline is the first scene
  // onChange reports after a load, not the raw file — otherwise merely opening a file marks it dirty.
  const baselineRef = useRef<string | null>(null)
  const awaitingBaselineRef = useRef(false)
  const versionRef = useRef<string | null>(null)
  const fittedRef = useRef(false)
  // Why: Excalidraw clears its scene in componentWillUnmount, before our unmount flush runs, so the
  // flush serializes the last scene onChange reported instead of reading the live API.
  const latestSceneRef = useRef<{
    elements: readonly OrderedExcalidrawElement[]
    appState: AppState
    files: BinaryFiles
  } | null>(null)
  const flushTimerRef = useRef<number | undefined>(undefined)
  // Why: the tab must read dirty while an edit waits out the debounce, or a clean-tab disk reload
  // replaces the scene underneath it; dirty tabs get the changed-on-disk banner instead.
  const dirtyHintedRef = useRef(false)
  const onContentChangeRef = useRef(onContentChange)
  onContentChangeRef.current = onContentChange
  const onDirtyStateHintRef = useRef(onDirtyStateHint)
  onDirtyStateHintRef.current = onDirtyStateHint

  const serializeScene = useCallback(
    (elements: readonly ExcalidrawElement[], appState: Partial<AppState>, files: BinaryFiles) =>
      mergeExcalidrawSceneWithOriginal(
        serializeAsJSON(getNonDeletedElements(elements), appState, files, 'local'),
        originalRef.current
      ),
    []
  )

  // Returns the debounced edit, or null when there is none or it netted out to the baseline.
  const takePendingEdit = useCallback((): string | null => {
    window.clearTimeout(flushTimerRef.current)
    flushTimerRef.current = undefined
    const scene = latestSceneRef.current
    if (baselineRef.current === null || !scene) {
      return null
    }
    const next = serializeScene(scene.elements, scene.appState, scene.files)
    return next === baselineRef.current ? null : next
  }, [serializeScene])

  const publish = useCallback((next: string): void => {
    dirtyHintedRef.current = false
    baselineRef.current = next
    canvasContentRef.current = next
    onContentChangeRef.current(next)
  }, [])

  // Why: an edit that netted out still left the dirty hint set; republishing the buffer lets the
  // panel recompute dirty from content.
  const settleDirtyHint = useCallback((bufferContent: string): void => {
    if (!dirtyHintedRef.current) {
      return
    }
    dirtyHintedRef.current = false
    onContentChangeRef.current(bufferContent)
  }, [])

  const flush = useCallback((): string => {
    const next = takePendingEdit()
    if (next !== null) {
      publish(next)
      return next
    }
    settleDirtyHint(canvasContentRef.current)
    return canvasContentRef.current
  }, [publish, settleDirtyHint, takePendingEdit])

  const mountKeyRef = useRef(0)
  const loadInitialData = useCallback(
    (sceneContent: string, viewport: CanvasViewport | null, mountKey: number) =>
      loadScene(sceneContent).then((scene): ExcalidrawInitialDataState => {
        // Why: a load superseded by a newer mount must not arm the baseline for that newer mount.
        if (mountKey === mountKeyRef.current) {
          awaitingBaselineRef.current = true
        }
        if (!viewport) {
          return { ...scene, scrollToContent: true }
        }
        return { ...scene, appState: { ...scene.appState, ...viewport } }
      }),
    []
  )

  const [canvasMount, setCanvasMount] = useState<CanvasMount>(() => ({
    key: 0,
    initialData: loadInitialData(content, null, 0)
  }))

  const handleChange = useCallback(
    (elements: readonly OrderedExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
      latestSceneRef.current = { elements, appState, files }
      const version = getExcalidrawSceneChangeKey(
        hashElementsVersion(elements),
        appState,
        Object.keys(files).length
      )
      if (awaitingBaselineRef.current) {
        awaitingBaselineRef.current = false
        versionRef.current = version
        baselineRef.current = serializeScene(elements, appState, files)
        if (!fittedRef.current) {
          fittedRef.current = true
          apiRef.current?.scrollToContent(undefined, {
            fitToViewport: true,
            viewportZoomFactor: 0.9
          })
        }
        return
      }
      if (version === versionRef.current) {
        return
      }
      versionRef.current = version
      if (readOnly || baselineRef.current === null) {
        return
      }
      if (!dirtyHintedRef.current) {
        dirtyHintedRef.current = true
        onDirtyStateHintRef.current(true)
      }
      window.clearTimeout(flushTimerRef.current)
      flushTimerRef.current = window.setTimeout(flush, FLUSH_DELAY_MS)
    },
    [flush, readOnly, serializeScene]
  )

  // Why: external edits (reload from disk, revert) replace the buffer; mirror them into the live canvas.
  useEffect(() => {
    if (content === canvasContentRef.current) {
      return
    }
    const pendingEdit = flushTimerRef.current === undefined ? null : takePendingEdit()
    if (pendingEdit !== null) {
      // Why: an edit still in the debounce window is newer than a replacement racing it (a clean-tab
      // reload already in flight); keep it in the buffer like typed Monaco text instead of dropping it.
      publish(pendingEdit)
      return
    }
    canvasContentRef.current = content
    settleDirtyHint(content)
    originalRef.current = readExcalidrawSceneOriginal(content)
    baselineRef.current = null
    latestSceneRef.current = null
    const appState = apiRef.current?.getAppState()
    const viewport = appState
      ? { scrollX: appState.scrollX, scrollY: appState.scrollY, zoom: appState.zoom }
      : null
    // Why: addFiles() keeps an existing file id's old data, so an image replaced on disk under the same
    // id would stay stale and be saved back; a fresh mount loads every file from the new content.
    const mountKey = mountKeyRef.current + 1
    mountKeyRef.current = mountKey
    setCanvasMount({ key: mountKey, initialData: loadInitialData(content, viewport, mountKey) })
  }, [content, loadInitialData, publish, settleDirtyHint, takePendingEdit])

  useEffect(() => {
    const root = rootRef.current
    if (!root || readOnly) {
      return
    }
    return installEditorSaveShortcut(root, () => {
      void onSave(flush())
    })
  }, [flush, onSave, readOnly])

  // Why: autosave, save-and-close, and hot exit pull pending edits through this registry before reading drafts.
  useEffect(() => registerPendingEditorFlush(fileId, flush), [fileId, flush])

  // Why: switching to Source must not drop edits still inside the debounce window, but a closed tab's
  // edits were discarded — publishing them would leave a draft that resurfaces when the file reopens.
  useEffect(
    () => () => {
      if (useAppStore.getState().openFiles.some((file) => file.id === fileId)) {
        void flush()
      }
    },
    [fileId, flush]
  )

  return (
    <div ref={rootRef} className="h-full min-h-0">
      <Excalidraw
        key={canvasMount.key}
        initialData={canvasMount.initialData}
        excalidrawAPI={(api) => {
          apiRef.current = api
        }}
        onChange={handleChange}
        theme={isDark ? 'dark' : 'light'}
        langCode={resolveExcalidrawLangCode(i18n.language, EXCALIDRAW_LANG_CODES)}
        viewModeEnabled={readOnly}
        UIOptions={{
          canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false }
        }}
      />
    </div>
  )
}
