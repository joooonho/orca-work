import React, { useCallback, useMemo, useState } from 'react'
import { Briefcase, FolderOpen, Kanban, Layers, List, Plus, Trash2 } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAppStore } from '@/store'
import { getAllWorktreesFromState } from '@/store/selectors'
import { translate } from '@/i18n/i18n'
import { WorkDeleteDialog } from './WorkDeleteDialog'
import { selectWorkFolderTerminalCount } from './work-folder-terminal-count'
import { selectWorkListEntries, type WorkListEntry } from './work-list-entries'
import { useWorkDeletion } from './use-work-deletion'
import { todayIsoDate } from '../../../../shared/work-schedule'
import { useSetWorkStatus, WorkStatusDropdown } from './work-status-menu'
import { WorkDueBadge } from './work-due-badge'
import { WorkKanbanBoard } from './WorkKanbanBoard'
import { readWorkListView, writeWorkListView, type WorkListView } from './work-kanban'
import { RepoIconGlyph } from '@/components/repo/repo-icon'
import { resolveWorkHeaderColor } from './project-header-color'

function browserStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function WorkRowMeta({ entry }: { entry: WorkListEntry }): React.JSX.Element {
  return (
    <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
      <span className="flex items-center gap-1">
        <Layers className="size-3" aria-hidden />
        {translate('auto.components.sidebar.WorkListPane.projectCount', '{{value0}} project(s)', {
          value0: entry.projectCount
        })}
      </span>
      {entry.documentFolderPath ? (
        <span className="flex min-w-0 items-center gap-1">
          <FolderOpen className="size-3 shrink-0" aria-hidden />
          <span className="truncate font-mono" title={entry.documentFolderPath}>
            {entry.documentFolderPath}
          </span>
        </span>
      ) : null}
      {entry.linkedTaskTitle ? (
        <span className="min-w-0 truncate" title={entry.linkedTaskTitle}>
          {entry.linkedTaskTitle}
        </span>
      ) : null}
    </div>
  )
}

/**
 * The Work ("일") list: what the briefcase button opens. Creating a Work is one
 * action among many here, so it sits as its own button in the body rather than
 * being the only thing the entry point can do.
 */
export function WorkListPane({
  onCreate,
  onOpen,
  onClose
}: {
  onCreate: () => void
  /** Opens the Work's detail/edit pane. */
  onOpen: (groupId: string) => void
  onClose: () => void
}): React.JSX.Element {
  const projectGroups = useAppStore((s) => s.projectGroups)
  const folderWorkspaces = useAppStore((s) => s.folderWorkspaces)
  const worktrees = useAppStore(useShallow((s) => getAllWorktreesFromState(s)))

  const [query, setQuery] = useState('')
  const [view, setViewState] = useState<WorkListView>(() => readWorkListView(browserStorage()))
  const setView = useCallback((next: WorkListView) => {
    setViewState(next)
    writeWorkListView(browserStorage(), next)
  }, [])
  const [pendingDelete, setPendingDelete] = useState<WorkListEntry | null>(null)

  const entries = useMemo(
    () =>
      selectWorkListEntries({ projectGroups, folderWorkspaces, worktrees, today: todayIsoDate() }),
    [folderWorkspaces, projectGroups, worktrees]
  )

  const visibleEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) {
      return entries
    }
    return entries.filter((entry) => entry.group.name.toLowerCase().includes(needle))
  }, [entries, query])

  const folderTerminalCount = useAppStore((s) =>
    selectWorkFolderTerminalCount(s, pendingDelete?.group.id ?? null)
  )
  const deletion = useWorkDeletion(pendingDelete?.group.id ?? null)
  const setWorkStatus = useSetWorkStatus()

  const handleConfirmDelete = useCallback(
    async (options: { deleteMemberWorktrees: boolean; deleteAutomations: boolean }) => {
      if (!pendingDelete) {
        return
      }
      await deletion.confirmDelete(options)
      setPendingDelete(null)
    },
    [deletion, pendingDelete]
  )

  return (
    <div
      className="mt-3 flex min-h-0 min-w-0 max-h-full flex-col overflow-hidden rounded-md border border-border/50 bg-muted/50 shadow-sm"
      data-work-list-pane
    >
      <div className="flex flex-none flex-wrap items-center gap-2 border-b border-border/50 px-4 py-2.5">
        <h2 className="mr-auto text-sm font-medium">
          {translate('auto.components.sidebar.WorkListPane.title', 'Work')}
        </h2>
        {entries.length > 0 ? (
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-8 w-44 text-xs"
            placeholder={translate(
              'auto.components.sidebar.WorkListPane.filterPlaceholder',
              'Filter work'
            )}
          />
        ) : null}
        {entries.length > 0 ? (
          <div
            className="flex items-center rounded-md border border-border/60 p-0.5"
            role="group"
            aria-label={translate('auto.components.sidebar.WorkListPane.viewToggle', 'View')}
          >
            {(
              [
                [
                  'board',
                  Kanban,
                  translate('auto.components.sidebar.WorkListPane.boardView', 'Board')
                ],
                ['list', List, translate('auto.components.sidebar.WorkListPane.listView', 'List')]
              ] as const
            ).map(([id, Icon, label]) => (
              <Button
                key={id}
                type="button"
                variant={view === id ? 'secondary' : 'ghost'}
                size="icon-sm"
                className="size-7"
                aria-label={label}
                aria-pressed={view === id}
                data-work-list-view={id}
                onClick={() => setView(id)}
              >
                <Icon className="size-3.5" />
              </Button>
            ))}
          </div>
        ) : null}
        <Button
          type="button"
          size="sm"
          className="h-8 text-xs"
          onClick={onCreate}
          data-work-list-create
        >
          <Plus className="size-3.5" />
          {translate('auto.components.sidebar.WorkListPane.create', 'New Work')}
        </Button>
      </div>

      {view === 'board' && visibleEntries.length > 0 ? (
        <div className="flex min-h-[24rem] flex-1 flex-col p-3">
          <WorkKanbanBoard
            entries={visibleEntries}
            onOpen={onOpen}
            onDelete={setPendingDelete}
            onMove={(groupId, status) => void setWorkStatus(groupId, status)}
          />
        </div>
      ) : (
        <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <div className="mx-auto flex max-w-3xl flex-col gap-2">
            {entries.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-border/70 px-4 py-10 text-center">
                <Briefcase className="size-5 text-muted-foreground" aria-hidden />
                <p className="text-xs text-muted-foreground">
                  {translate(
                    'auto.components.sidebar.WorkListPane.empty',
                    'No work yet. A Work binds several projects to one document folder and task source.'
                  )}
                </p>
              </div>
            ) : visibleEntries.length === 0 ? (
              <p className="px-1 py-6 text-center text-xs text-muted-foreground">
                {translate('auto.components.sidebar.WorkListPane.noMatches', 'No work matches.')}
              </p>
            ) : (
              visibleEntries.map((entry) => (
                <div
                  key={entry.group.id}
                  data-work-list-row
                  className="flex min-w-0 items-start gap-3 rounded-md border border-border/60 bg-background/60 pr-2 transition-colors hover:border-border hover:bg-muted/60"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2 py-2.5 pl-3">
                    <span className="flex h-4 flex-none items-center">
                      <WorkStatusDropdown
                        status={entry.status}
                        colour={entry.group.color}
                        workName={entry.group.name}
                        onSelect={(status) => void setWorkStatus(entry.group.id, status)}
                      />
                    </span>
                    <button
                      type="button"
                      data-work-list-open
                      className="min-w-0 flex-1 rounded-md text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      onClick={() => onOpen(entry.group.id)}
                      aria-label={translate(
                        'auto.components.sidebar.WorkListPane.openWork',
                        'Open {{value0}}',
                        { value0: entry.group.name }
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        {entry.group.icon ? (
                          <RepoIconGlyph
                            repoIcon={entry.group.icon}
                            color={resolveWorkHeaderColor(entry.group.color)}
                            className="size-4 shrink-0 text-muted-foreground"
                            iconClassName="size-3.5"
                          />
                        ) : null}
                        <span className="min-w-0 flex-1 truncate text-xs font-medium">
                          {entry.group.name}
                        </span>
                        <WorkDueBadge entry={entry} />
                      </div>
                      <WorkRowMeta entry={entry} />
                    </button>
                  </div>
                  <div className="flex flex-none items-center gap-1 py-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => setPendingDelete(entry)}
                      aria-label={translate(
                        'auto.components.sidebar.WorkListPane.deleteWork',
                        'Delete {{value0}}',
                        { value0: entry.group.name }
                      )}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <div className="flex flex-none items-center justify-end border-t border-border/50 px-4 py-2.5">
        <Button type="button" variant="outline" size="sm" className="text-xs" onClick={onClose}>
          {translate('auto.components.sidebar.WorkListPane.close', 'Close')}
        </Button>
      </div>

      <WorkDeleteDialog
        open={pendingDelete !== null}
        workName={pendingDelete?.group.name ?? ''}
        projectCount={deletion.projectCount}
        removableWorktreeCount={deletion.removableWorktreeCount}
        mainCheckoutMemberCount={deletion.mainCheckoutMemberCount}
        folderTerminalCount={folderTerminalCount}
        automationCount={deletion.automationCount}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDelete(null)
          }
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}

export default WorkListPane
