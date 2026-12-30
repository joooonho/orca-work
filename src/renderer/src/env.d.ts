/// <reference types="vite/client" />

import type { PaneManager } from '@/lib/pane-manager/pane-manager'
import type { OnboardingFeatureSetupDeps } from '@/components/onboarding/onboarding-feature-setup'
import type { languages } from 'monaco-editor'
import type { MonacoE2EProbe } from './components/editor/monaco-e2e-probe'

declare module 'monaco-editor/esm/vs/basic-languages/python/python.js' {
  export const conf: languages.LanguageConfiguration
  export const language: languages.IMonarchLanguage
}

// Monaco ships these contributions without public type declarations. We only
// touch the paste-override surface, so declare the minimal shape we use.
declare module 'monaco-editor/esm/vs/editor/contrib/clipboard/browser/clipboard.js' {
  type PasteImplementation = () => boolean | Promise<unknown>
  export const PasteAction:
    | {
        addImplementation: (
          priority: number,
          name: string,
          implementation: PasteImplementation
        ) => { dispose: () => void }
      }
    | undefined
}

declare module 'monaco-editor/esm/vs/editor/browser/controller/editContext/clipboardUtils.js' {
  export const InMemoryClipboardMetadataManager: {
    INSTANCE: {
      get: (pastedText: string) => {
        isFromEmptySelection?: boolean
        multicursorText?: string[] | null
        mode?: string | null
      } | null
    }
  }
}

declare module 'monaco-editor/esm/vs/base/common/async.js' {
  export class Delayer<T = unknown> {
    constructor(defaultDelay: number)
    trigger(task: () => T | Promise<T>, delay?: number): Promise<T | undefined>
    cancel(): void
    dispose(): void
  }
}

declare module 'monaco-editor/esm/vs/base/common/lifecycle.js' {
  type Disposable = {
    dispose(): void
  }

  export class DisposableStore {
    add<T extends Disposable>(disposable: T): T
    clear(): void
    dispose(): void
  }
}

// Only the gutter-disposal patch test constructs this directly (config/patches/monaco-editor@0.55.1.patch).
declare module 'monaco-editor/esm/vs/editor/browser/widget/diffEditor/utils/editorGutter.js' {
  type GutterEvent = (listener: () => void) => { dispose(): void }
  type GutterRange = {
    startLineNumber: number
    endLineNumberExclusive: number
    intersect(other: unknown): unknown
  }
  export class EditorGutter {
    constructor(
      editor: {
        onDidScrollChange: GutterEvent
        onDidChangeModel: GutterEvent
        onDidChangeViewZones: GutterEvent
        onDidContentSizeChange: GutterEvent
        getScrollTop(): number
        hasModel(): boolean
        getModel(): { getLineCount(): number }
        getVisibleRanges(): { startLineNumber: number; endLineNumber: number }[]
        getTopForLineNumber(line: number, includeViewZones?: boolean): number
        getBottomForLineNumber(line: number, includeViewZones?: boolean): number
      },
      domNode: HTMLElement,
      itemProvider: {
        getIntersectingGutterItems(
          range: unknown,
          reader: unknown
        ): { id: string; range: GutterRange }[]
        createView(
          item: unknown,
          target: HTMLElement
        ): { layout(...args: unknown[]): void; dispose(): void }
      }
    )
    dispose(): void
  }
}

declare global {
  var MonacoEnvironment:
    | {
        getWorker(workerId: string, label: string): Worker
      }
    | undefined
  // oxlint-disable-next-line typescript-eslint/consistent-type-definitions -- declaration merging requires interface
  interface Window {
    __paneManagers?: Map<string, PaneManager>
    __onboardingFeatureSetupDeps?: OnboardingFeatureSetupDeps
    __terminalParkingDebug?: {
      parkDelayMs: number
      parkedTabIds: () => string[]
    }
    __monacoEditorE2E?: MonacoE2EProbe
    __e2ePtyAppliedSizeReadDelayMs?: number
  }
}

// oxlint-disable-next-line typescript-eslint/consistent-type-definitions -- declaration merging requires interface
interface ImportMetaEnv {
  readonly VITE_EXPOSE_STORE?: boolean
}

export {}
