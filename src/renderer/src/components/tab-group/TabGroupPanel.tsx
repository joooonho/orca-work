import { Suspense, useCallback, useMemo, useRef } from 'react'
import { lazyWithRetry as lazy } from '@/lib/lazy-with-retry'
import { useDroppable } from '@dnd-kit/core'
import { Ellipsis, X } from 'lucide-react'
import { useAppStore } from '../../store'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import TabBar from '../tab-bar/TabBar'

import { TabBarQuickCommandsButton } from '../tab-bar/TabBarQuickCommandsButton'
import { useTabGroupWorkspaceModel } from './useTabGroupWorkspaceModel'
import { closeTerminalTab } from '../terminal/terminal-tab-actions'
import { resolveGroupTabFromVisibleId } from './tab-group-visible-id'
import { getTabPaneBodyDroppableId, type HoveredTabInsertion } from './useTabDragSplit'
import { tabGroupBodyAnchorName } from './tab-group-body-anchor'
import { translate } from '@/i18n/i18n'

const EditorPanel = lazy(() => import('../editor/EditorPanel'))

export default function TabGroupPanel({
  groupId,
  worktreeId,
  isFocused,
  hasSplitGroups,
  touchesRightEdge,
  touchesLeftEdge,
  touchesBottomEdge = false,
  suppressLeftBorder = false,
  suppressRightBorder = false,
  suppressBottomBorder = false,
  reserveClosedExplorerToggleSpace,
  reserveCollapsedSidebarHeaderSpace,
  isTabDragActive = false,
  hoveredTabInsertion = null
}: {
  groupId: string
  worktreeId: string
  isFocused: boolean
  hasSplitGroups: boolean
  touchesRightEdge: boolean
  touchesLeftEdge: boolean
  touchesBottomEdge?: boolean
  suppressLeftBorder?: boolean
  suppressRightBorder?: boolean
  suppressBottomBorder?: boolean
  reserveClosedExplorerToggleSpace: boolean
  reserveCollapsedSidebarHeaderSpace: boolean
  isTabDragActive?: boolean
  hoveredTabInsertion?: HoveredTabInsertion | null
}): React.JSX.Element {
  const rightSidebarOpen = useAppStore((state) => state.rightSidebarOpen)
  const sidebarOpen = useAppStore((state) => state.sidebarOpen)

  const model = useTabGroupWorkspaceModel({ groupId, worktreeId })
  const { activeTab, browserItems, commands, editorItems, tabBarOrder, terminalTabs } = model
  const { setNodeRef: setBodyDropRef } = useDroppable({
    id: getTabPaneBodyDroppableId(groupId),
    data: {
      kind: 'pane-body',
      groupId,
      worktreeId
    },
    disabled: !isTabDragActive
  })
  // Why: per-group anchor-name lets the worktree-level overlay position panes via CSS anchor positioning, so moving a tab between groups re-targets the anchor instead of remounting xterm (loses alt-screen TUI state) or reloading `<webview>`.
  const bodyAnchorName = tabGroupBodyAnchorName(groupId)
  // Why: memoize so a fresh style object each render doesn't break downstream memoization keyed on referential equality.
  const bodyAnchorStyle = useMemo(
    () => ({ anchorName: bodyAnchorName }) as React.CSSProperties,
    [bodyAnchorName]
  )

  // Why: TabBar is React.memo'd; inline closures here gave it new props on every
  // render (e.g. each terminal title change), re-rendering every tab's Tooltip and
  // DropdownMenu. Read the latest model via a ref so these handlers stay stable.
  const latestRef = useRef({ groupTabs: model.groupTabs, commands })
  latestRef.current = { groupTabs: model.groupTabs, commands }
  // Why: `commands` is rebuilt every render; forward each handler through a
  // stable wrapper (kept undefined when the command is absent, e.g. simulator).
  const forwardersRef = useRef(new Map<string, (...args: never[]) => unknown>())
  const stable = <K extends keyof typeof commands>(key: K): (typeof commands)[K] => {
    if (!commands[key]) {
      return commands[key]
    }
    let fn = forwardersRef.current.get(key as string)
    if (!fn) {
      fn = (...args: never[]) =>
        (latestRef.current.commands[key] as ((...a: never[]) => unknown) | undefined)?.(...args)
      forwardersRef.current.set(key as string, fn)
    }
    return fn as (typeof commands)[K]
  }
  const handleCloseTerminal = useCallback((terminalId: string) => {
    const { groupTabs, commands: cmds } = latestRef.current
    const item = resolveGroupTabFromVisibleId(groupTabs, terminalId)
    if (item?.contentType === 'terminal') {
      cmds.closeItem(item.id)
      return
    }
    // Why: agent quick-launch can briefly desync unified/runtime tab ids before the host snapshot lands, so still route close through the shared helper.
    closeTerminalTab(terminalId)
  }, [])
  const handleCloseOthers = useCallback((visibleId: string) => {
    // Why: TabBar emits entityId for terminals/browsers but unifiedTabId for editors; match both so the menu works on every tab kind.
    const { groupTabs, commands: cmds } = latestRef.current
    const item = resolveGroupTabFromVisibleId(groupTabs, visibleId)
    if (item) {
      cmds.closeOthers(item.id)
    }
  }, [])
  const handleCloseToRight = useCallback((visibleId: string) => {
    const { groupTabs, commands: cmds } = latestRef.current
    const item = resolveGroupTabFromVisibleId(groupTabs, visibleId)
    if (item) {
      cmds.closeToRight(item.id)
    }
  }, [])
  const handleCloseBrowserTab = useCallback((browserTabId: string) => {
    const { groupTabs, commands: cmds } = latestRef.current
    const item = groupTabs.find(
      (candidate) => candidate.entityId === browserTabId && candidate.contentType === 'browser'
    )
    if (item) {
      cmds.closeItem(item.id)
    }
  }, [])
  const handleMakePreviewFilePermanent = useCallback((_fileId: string, tabId?: string) => {
    if (!tabId) {
      return
    }
    const { groupTabs, commands: cmds } = latestRef.current
    const item = groupTabs.find((candidate) => candidate.id === tabId)
    if (item) {
      cmds.makePreviewFilePermanent(item.entityId, item.id)
    }
  }, [])
  const handlePinFile = useCallback((_fileId: string, tabId?: string) => {
    if (!tabId) {
      return
    }
    const { groupTabs, commands: cmds } = latestRef.current
    const item = groupTabs.find((candidate) => candidate.id === tabId)
    if (item) {
      cmds.pinFile(item.entityId, item.id)
    }
  }, [])

  const tabBar = (
    <TabBar
      tabs={terminalTabs}
      activeTabId={activeTab?.contentType === 'terminal' ? activeTab.entityId : null}
      groupId={groupId}
      worktreeId={worktreeId}
      expandedPaneByTabId={model.expandedPaneByTabId}
      onActivate={stable('activateTerminal')}
      onClose={handleCloseTerminal}
      onCloseOthers={handleCloseOthers}
      onCloseToRight={handleCloseToRight}
      onNewTerminalTab={stable('newTerminalTab')}
      onNewTerminalWithShell={stable('newTerminalWithShell')}
      onNewBrowserTab={stable('newBrowserTab')}
      onNewSimulatorTab={stable('newSimulatorTab')}
      onOpenEntry={stable('openEntry')}
      onNewFileTab={stable('newFileTab')}
      onSetCustomTitle={stable('setTabCustomTitle')}
      onSetTabColor={stable('setTabColor')}
      onTogglePaneExpand={stable('toggleTerminalPaneExpand')}
      editorFiles={editorItems}
      browserTabs={browserItems}
      activeFileId={
        activeTab?.contentType === 'terminal' ||
        activeTab?.contentType === 'browser' ||
        activeTab?.contentType === 'simulator'
          ? null
          : activeTab?.id
      }
      activeBrowserTabId={activeTab?.contentType === 'browser' ? activeTab.entityId : null}
      activeSimulatorTabId={activeTab?.contentType === 'simulator' ? activeTab.id : null}
      activeTabType={
        activeTab?.contentType === 'terminal'
          ? 'terminal'
          : activeTab?.contentType === 'browser'
            ? 'browser'
            : activeTab?.contentType === 'simulator'
              ? 'simulator'
              : 'editor'
      }
      onActivateFile={stable('activateEditor')}
      onCloseFile={stable('closeItem')}
      onActivateBrowserTab={stable('activateBrowser')}
      onCloseBrowserTab={handleCloseBrowserTab}
      onDuplicateBrowserTab={stable('duplicateBrowserTab')}
      onCloseAllFiles={stable('closeAllEditorTabsInGroup')}
      onMakePreviewFilePermanent={handleMakePreviewFilePermanent}
      onPinFile={handlePinFile}
      tabBarOrder={tabBarOrder}
      hoveredTabInsertion={hoveredTabInsertion}
    />
  )

  const menuButtonClassName =
    'my-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
  // Why: focused-only so quick commands and Close split pane stay with the active pane and unfocused strips stay compact.
  const focusedActionChromeClassName = `flex shrink-0 items-center gap-0.5 overflow-hidden transition-[opacity] duration-150 ${
    isFocused ? 'ml-1.5 pointer-events-auto opacity-100' : 'pointer-events-none opacity-0 w-0'
  }`
  return (
    <div
      // Why: vertical borders stay `border-border` so the focus highlight (--accent ~#f5f5f5 in light) doesn't paint a near-white strip by the resize handle; only the bottom border changes on focus.
      // Why: unfocused split groups dim subtly so the focused one reads as selected; only when hasSplitGroups since a lone group has nothing to contrast against.
      className={`group/tab-group relative flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden${
        hasSplitGroups
          ? // Why: skip border-l/border-r on edge-touching groups; the split-layout wrapper and right sidebar already paint borders at those seams (double line otherwise).
            ` ${
              touchesLeftEdge || suppressLeftBorder ? '' : 'border-l'
            } ${touchesRightEdge || suppressRightBorder ? '' : 'border-r'} ${
              touchesBottomEdge || suppressBottomBorder ? '' : 'border-b'
            } border-border ${
              isFocused && !touchesBottomEdge && !suppressBottomBorder ? 'border-b-accent' : ''
            } ${isFocused ? '' : 'opacity-95'}`
          : ''
      }`}
      onPointerDown={commands.focusGroup}
      // Why: keyboard/AT focus can enter a split group without a pointer event, so sync group focus to DOM focus for global shortcuts.
      onFocusCapture={commands.focusGroup}
    >
      {/* Why: each split group needs its own tab row because multiple groups can show at once but the titlebar has only one shared center slot. */}
      {/* Why: macOS hiddenInset titleBarStyle makes -webkit-app-region: drag the only way to move the window from this tab row. */}
      <div
        className="h-[32px] shrink-0 border-b border-border bg-card"
        data-tab-group-strip-id={groupId}
        data-terminal-focus-release-surface="true"
        data-worktree-id={worktreeId}
      >
        <div className="flex h-full items-stretch pr-1.5">
          {/* Why: Electron drag hit-test respects no-drag only on DOM descendants, not z-index siblings, so this no-drag spacer keeps the collapsed left-sidebar's floating toggle clickable. */}
          {reserveCollapsedSidebarHeaderSpace && !sidebarOpen ? (
            <div
              className="shrink-0"
              style={
                {
                  width: 'var(--collapsed-sidebar-header-width)',
                  WebkitAppRegion: 'no-drag'
                } as React.CSSProperties
              }
            />
          ) : null}
          <div className="min-w-0 flex-1 h-full">{tabBar}</div>
          <div
            className="ml-1.5 flex shrink-0 items-center gap-0.5"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            <div className={focusedActionChromeClassName}>
              {isFocused ? (
                <TabBarQuickCommandsButton worktreeId={worktreeId} groupId={groupId} />
              ) : null}
              {isFocused && hasSplitGroups ? (
                <Tooltip>
                  <DropdownMenu modal={false}>
                    <TooltipTrigger asChild>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label={translate(
                            'auto.components.tab.group.TabGroupPanel.9acaf92093',
                            'Pane Actions'
                          )}
                          onClick={(event) => {
                            event.stopPropagation()
                          }}
                          className={menuButtonClassName}
                        >
                          <Ellipsis className="size-4" />
                        </button>
                      </DropdownMenuTrigger>
                    </TooltipTrigger>
                    <DropdownMenuContent align="end" side="bottom" sideOffset={4}>
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => {
                          commands.closeGroup()
                        }}
                      >
                        <X className="size-4" />
                        {translate(
                          'auto.components.tab.group.TabGroupPanel.closePaneColumn',
                          'Close split pane'
                        )}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <TooltipContent side="bottom" sideOffset={6}>
                    {translate(
                      'auto.components.tab.group.TabGroupPanel.9acaf92093',
                      'Pane Actions'
                    )}
                  </TooltipContent>
                </Tooltip>
              ) : null}
            </div>
          </div>
          {/* Why: Electron drag hit-test respects no-drag only on DOM descendants, not z-index siblings, so this no-drag spacer keeps the floating right-sidebar toggle + window controls clickable. */}
          {reserveClosedExplorerToggleSpace && !rightSidebarOpen ? (
            <div
              className="shrink-0"
              style={
                {
                  width: 'calc(40px + var(--window-controls-width, 0px))',
                  WebkitAppRegion: 'no-drag'
                } as React.CSSProperties
              }
            />
          ) : null}
        </div>
      </div>

      <div
        ref={setBodyDropRef}
        data-tab-group-body-id={groupId}
        data-worktree-id={worktreeId}
        className="relative flex-1 min-h-0 overflow-hidden"
        style={bodyAnchorStyle}
      >
        {/* Why: empty anchor so the agent-sessions tour reads as a terminal-area tip, not toolbar chrome. */}
        {isFocused ? (
          <div
            className="pointer-events-none absolute inset-x-0 top-1/4 h-px"
            data-contextual-tour-target="workspace-agent-terminal-tip"
          />
        ) : null}
        {activeTab &&
          activeTab.contentType !== 'terminal' &&
          activeTab.contentType !== 'browser' &&
          activeTab.contentType !== 'simulator' && (
            <div className="absolute inset-0 flex min-h-0 min-w-0">
              {/* Why: split groups render editor content in a plain relative pane body, not the legacy Terminal.tsx flex column. */}
              <Suspense
                fallback={
                  <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
                    {translate(
                      'auto.components.tab.group.TabGroupPanel.814fb04c43',
                      'Loading editor...'
                    )}
                  </div>
                }
              >
                <EditorPanel activeFileId={activeTab.entityId} activeViewStateId={activeTab.id} />
              </Suspense>
            </div>
          )}

        {/* Why: terminal/browser/simulator panes render at the worktree level (overlay layers); per-group rendering remounted xterm/webview/simulator on split moves. */}
      </div>
    </div>
  )
}
