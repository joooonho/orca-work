// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'

import { hasNativeFileDragTypes } from '../../../shared/native-file-drop'
import { WORK_STRIP_ITEM } from '../../../shared/task-providers'
import { TooltipProvider } from '@/components/ui/tooltip'
import { TaskSourceStrip } from './TaskSourceStrip'

const STRIP_DRAG_MIME = 'application/x-orca-task-source-strip'

function createDataTransfer(): DataTransfer {
  const store = new Map<string, string>()
  return {
    effectAllowed: '',
    dropEffect: '',
    setData: (format: string, value: string) => {
      store.set(format, value)
    },
    getData: (format: string) => store.get(format) ?? '',
    setDragImage: () => {},
    get types() {
      return [...store.keys()]
    }
  } as unknown as DataTransfer
}

function StripIcon({ className }: { className?: string }): React.JSX.Element {
  return <span className={className} />
}

function renderStrip(onReorder: (next: unknown) => void): void {
  render(
    <TooltipProvider>
      <TaskSourceStrip
        order={['github', 'jira', WORK_STRIP_ITEM, 'gitlab', 'linear']}
        sourceOptions={[
          { id: 'github', label: 'GitHub', Icon: StripIcon },
          { id: 'jira', label: 'Jira', Icon: StripIcon }
        ]}
        availabilityNoticeByProvider={{}}
        activeItem="github"
        onSelect={() => {}}
        onReorder={onReorder}
      />
    </TooltipProvider>
  )
}

function dragItemOnto(from: string, to: string): void {
  const source = document.querySelector(`[data-task-strip-item="${from}"]`)
  const target = document.querySelector(`[data-task-strip-item="${to}"]`)
  if (!source || !target) {
    throw new Error(`missing strip item: ${from} -> ${to}`)
  }
  const dataTransfer = createDataTransfer()
  fireEvent.dragStart(source, { dataTransfer })
  fireEvent.dragOver(target, { dataTransfer })
  fireEvent.drop(target, { dataTransfer })
}

/**
 * Mirrors the capture-phase listeners preload installs on document. The drop one
 * calls stopPropagation, which is what silently killed the strip's React onDrop.
 */
function installPreloadDragListeners(): () => void {
  const onDragOver = (event: DragEvent): void => {
    if (event.dataTransfer && !hasNativeFileDragTypes(event.dataTransfer.types)) {
      return
    }
    event.preventDefault()
  }
  const onDrop = (event: DragEvent): void => {
    if (event.dataTransfer && !hasNativeFileDragTypes(event.dataTransfer.types)) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
  }
  document.addEventListener('dragover', onDragOver as EventListener, true)
  document.addEventListener('drop', onDrop as EventListener, true)
  return () => {
    document.removeEventListener('dragover', onDragOver as EventListener, true)
    document.removeEventListener('drop', onDrop as EventListener, true)
  }
}

describe('TaskSourceStrip drag reorder', () => {
  afterEach(() => {
    cleanup()
  })

  it('moves the dragged item into the target slot', () => {
    const onReorder = vi.fn()
    renderStrip(onReorder)

    dragItemOnto('jira', 'github')

    expect(onReorder).toHaveBeenCalledWith(['jira', 'github', WORK_STRIP_ITEM, 'gitlab', 'linear'])
  })

  it('still reorders under the preload capture listeners', () => {
    const removePreloadListeners = installPreloadDragListeners()
    try {
      const onReorder = vi.fn()
      renderStrip(onReorder)

      dragItemOnto('jira', 'github')

      expect(onReorder).toHaveBeenCalledTimes(1)
    } finally {
      removePreloadListeners()
    }
  })

  it('carries the dragged item in the drag payload', () => {
    const onReorder = vi.fn()
    renderStrip(onReorder)

    const source = document.querySelector('[data-task-strip-item="jira"]')
    if (!source) {
      throw new Error('missing strip item: jira')
    }
    const dataTransfer = createDataTransfer()
    fireEvent.dragStart(source, { dataTransfer })

    expect(dataTransfer.getData(STRIP_DRAG_MIME)).toBe('jira')
    expect(dataTransfer.getData('text/plain')).toBe('jira')
  })

  it('reorders from the payload even when dragstart state was lost', () => {
    const onReorder = vi.fn()
    renderStrip(onReorder)

    const target = document.querySelector('[data-task-strip-item="github"]')
    if (!target) {
      throw new Error('missing strip item: github')
    }
    const dataTransfer = createDataTransfer()
    dataTransfer.setData(STRIP_DRAG_MIME, 'jira')

    fireEvent.dragOver(target, { dataTransfer })
    fireEvent.drop(target, { dataTransfer })

    expect(onReorder).toHaveBeenCalledWith(['jira', 'github', WORK_STRIP_ITEM, 'gitlab', 'linear'])
  })
})
