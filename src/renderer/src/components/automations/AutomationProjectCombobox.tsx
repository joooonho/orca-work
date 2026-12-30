import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronsUpDown, FolderPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Command, CommandInput, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useAppStore } from '@/store'
import { isGitRepoKind } from '../../../../shared/repo-kind'
import { getRepoExecutionHostId } from '../../../../shared/execution-host'
import { isRepoSearchQueryTooLarge, searchRepos } from '@/lib/repo-search'
import { cn } from '@/lib/utils'
import { useMountedRef } from '@/hooks/useMountedRef'
import { translate } from '@/i18n/i18n'
import type { Repo } from '../../../../shared/types'
import {
  getAutomationProjectGroupForRepo,
  getAutomationProjectGroups,
  getAutomationProjectSelectedSource
} from './automation-project-groups'
import { AutomationCreateWorkRow } from './AutomationCreateWorkRow'
import { AutomationProjectRow } from './AutomationProjectRow'
import {
  AutomationFolderWorkspaceOptions,
  AutomationTargetTriggerLabel
} from './AutomationFolderWorkspaceOptions'
import {
  findAutomationFolderWorkspaceOption,
  searchAutomationFolderWorkspaceOptions,
  type AutomationFolderWorkspaceOption
} from './automation-target-options'

type AutomationProjectComboboxProps = {
  repos: Repo[]
  value: string
  onValueChange: (repoId: string) => void
  placeholder?: string
  triggerClassName?: string
  getRepoHostLabel?: (repo: Repo) => string | null | undefined
  /** Document folders ("문서함") of the user's Works, selectable as run targets. */
  folderWorkspaceOptions?: readonly AutomationFolderWorkspaceOption[]
  /** Workspace id of the selected folder workspace, when the target is one. */
  selectedFolderWorkspaceId?: string | null
  onFolderWorkspaceChange?: (option: AutomationFolderWorkspaceOption) => void
  /** Opens the "New Work" dialog; omitted where creating a Work makes no sense. */
  onCreateWork?: () => void
}

function hasMultipleHosts(repos: readonly Repo[]): boolean {
  const hostIds = new Set<string>()
  for (const repo of repos) {
    hostIds.add(getRepoExecutionHostId(repo))
    if (hostIds.size > 1) {
      return true
    }
  }
  return false
}

export default function AutomationProjectCombobox({
  repos,
  value,
  onValueChange,
  placeholder = 'Select project',
  triggerClassName,
  getRepoHostLabel,
  folderWorkspaceOptions,
  selectedFolderWorkspaceId,
  onFolderWorkspaceChange,
  onCreateWork
}: AutomationProjectComboboxProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [commandValue, setCommandValue] = useState('')
  const [hostMenuProjectKey, setHostMenuProjectKey] = useState<string | null>(null)
  const hostMenuCloseTimerRef = useRef<number | null>(null)
  const hostMenuHoverRef = useRef<{
    projectKey: string | null
    row: boolean
    content: boolean
  }>({ projectKey: null, row: false, content: false })
  const addRepo = useAppStore((s) => s.addRepo)
  const fetchWorktrees = useAppStore((s) => s.fetchWorktrees)
  const [isAdding, setIsAdding] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const focusFrameRef = useRef<number | null>(null)
  const mountedRef = useMountedRef()

  const groups = useMemo(() => getAutomationProjectGroups(repos, value), [repos, value])
  const selectedGroup = useMemo(
    () => getAutomationProjectGroupForRepo(groups, value),
    [groups, value]
  )
  const selectedFolderWorkspace = useMemo(
    () =>
      findAutomationFolderWorkspaceOption(folderWorkspaceOptions ?? [], selectedFolderWorkspaceId),
    [folderWorkspaceOptions, selectedFolderWorkspaceId]
  )
  // Why: a folder-workspace target has no Repo, so the repo label must not win the trigger.
  const selectedRepo =
    selectedGroup && !selectedFolderWorkspace
      ? getAutomationProjectSelectedSource(selectedGroup, value)
      : null
  const filteredFolderWorkspaces = useMemo(
    () => searchAutomationFolderWorkspaceOptions(folderWorkspaceOptions ?? [], query),
    [folderWorkspaceOptions, query]
  )
  const showHostLabels = useMemo(() => hasMultipleHosts(repos), [repos])
  const filteredGroups = useMemo(() => {
    if (isRepoSearchQueryTooLarge(query)) {
      return []
    }
    const trimmed = query.trim()
    if (!trimmed) {
      return groups
    }
    return groups.filter((group) => searchRepos(group.sources, trimmed).length > 0)
  }, [groups, query])

  const cancelFocusFrame = useCallback((): void => {
    if (focusFrameRef.current !== null) {
      cancelAnimationFrame(focusFrameRef.current)
      focusFrameRef.current = null
    }
  }, [])

  const setInputNode = useCallback(
    (node: HTMLInputElement | null): void => {
      if (node === null) {
        cancelFocusFrame()
      }
      inputRef.current = node
    },
    [cancelFocusFrame]
  )

  const focusSearchInput = useCallback(() => {
    cancelFocusFrame()
    focusFrameRef.current = requestAnimationFrame(() => {
      focusFrameRef.current = null
      inputRef.current?.focus()
    })
  }, [cancelFocusFrame])

  const clearHostMenuCloseTimer = useCallback(() => {
    if (hostMenuCloseTimerRef.current !== null) {
      window.clearTimeout(hostMenuCloseTimerRef.current)
      hostMenuCloseTimerRef.current = null
    }
  }, [])

  const resetHostMenuHover = useCallback(() => {
    hostMenuHoverRef.current = { projectKey: null, row: false, content: false }
  }, [])

  const setHostMenuHover = useCallback(
    (projectKey: string, region: 'row' | 'content', hovered: boolean) => {
      clearHostMenuCloseTimer()
      if (hostMenuHoverRef.current.projectKey !== projectKey) {
        hostMenuHoverRef.current = { projectKey, row: false, content: false }
      }
      hostMenuHoverRef.current[region] = hovered
      if (hovered) {
        setHostMenuProjectKey(projectKey)
        return
      }
      hostMenuCloseTimerRef.current = window.setTimeout(() => {
        const hover = hostMenuHoverRef.current
        if (hover.projectKey === projectKey && !hover.row && !hover.content) {
          setHostMenuProjectKey((current) => (current === projectKey ? null : current))
          resetHostMenuHover()
        }
        hostMenuCloseTimerRef.current = null
      }, 100)
    },
    [clearHostMenuCloseTimer, resetHostMenuHover]
  )

  useEffect(() => clearHostMenuCloseTimer, [clearHostMenuCloseTimer])

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      setOpen(nextOpen)
      if (nextOpen) {
        setCommandValue(value)
        return
      }
      cancelFocusFrame()
      setQuery('')
      setHostMenuProjectKey(null)
      resetHostMenuHover()
    },
    [cancelFocusFrame, resetHostMenuHover, value]
  )

  const handleSelect = useCallback(
    (repoId: string) => {
      onValueChange(repoId)
      setOpen(false)
      setQuery('')
      setHostMenuProjectKey(null)
      resetHostMenuHover()
    },
    [onValueChange, resetHostMenuHover]
  )

  const handleSelectFolderWorkspace = useCallback(
    (option: AutomationFolderWorkspaceOption) => {
      onFolderWorkspaceChange?.(option)
      setOpen(false)
      setQuery('')
      setHostMenuProjectKey(null)
      resetHostMenuHover()
    },
    [onFolderWorkspaceChange, resetHostMenuHover]
  )

  const handleAddFolder = useCallback(async () => {
    if (isAdding) {
      return
    }
    setIsAdding(true)
    try {
      const repo = await addRepo()
      if (repo) {
        if (isGitRepoKind(repo)) {
          await fetchWorktrees(repo.id)
        }
        if (!mountedRef.current) {
          return
        }
        handleSelect(repo.id)
      }
    } finally {
      if (mountedRef.current) {
        setIsAdding(false)
      }
    }
  }, [addRepo, fetchWorktrees, handleSelect, isAdding, mountedRef])

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn(
            'h-8 min-w-[184px] justify-between px-3 text-xs font-normal',
            triggerClassName
          )}
        >
          <AutomationTargetTriggerLabel
            folderWorkspace={selectedFolderWorkspace}
            repo={selectedRepo}
            placeholder={placeholder}
          />
          <ChevronsUpDown className="size-3.5 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[var(--radix-popover-trigger-width)] min-w-[16rem] p-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          focusSearchInput()
        }}
      >
        <Command shouldFilter={false} value={commandValue} onValueChange={setCommandValue}>
          <CommandInput
            ref={setInputNode}
            placeholder={translate(
              'auto.components.automations.AutomationProjectCombobox.search',
              'Search projects/folders...'
            )}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            {filteredGroups.length === 0 && filteredFolderWorkspaces.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-muted-foreground">
                {translate(
                  'auto.components.automations.AutomationProjectCombobox.empty',
                  'No projects/folders match your search.'
                )}
              </div>
            ) : null}
            <AutomationFolderWorkspaceOptions
              options={filteredFolderWorkspaces}
              selectedWorkspaceId={selectedFolderWorkspaceId}
              activeValue={commandValue}
              showProjectsHeading={filteredGroups.length > 0}
              onHoverValueChange={setCommandValue}
              onSelect={handleSelectFolderWorkspace}
            />
            {filteredGroups.map((group) => (
              <AutomationProjectRow
                key={group.projectKey}
                group={group}
                value={value}
                activeValue={commandValue}
                hostMenuOpen={hostMenuProjectKey === group.projectKey}
                showHostLabels={showHostLabels}
                getRepoHostLabel={getRepoHostLabel}
                onHoverValueChange={setCommandValue}
                onHostMenuOpenChange={(nextOpen) =>
                  setHostMenuProjectKey(nextOpen ? group.projectKey : null)
                }
                onRowHover={(hovered) => setHostMenuHover(group.projectKey, 'row', hovered)}
                onHostMenuContentHover={(hovered) =>
                  setHostMenuHover(group.projectKey, 'content', hovered)
                }
                onSelect={handleSelect}
              />
            ))}
          </CommandList>
          <div className="border-t border-border">
            {onCreateWork ? (
              <AutomationCreateWorkRow
                onClick={() => {
                  setOpen(false)
                  onCreateWork()
                }}
                onHover={() => setCommandValue('')}
              />
            ) : null}
            <Button
              type="button"
              variant="ghost"
              disabled={isAdding}
              onClick={() => void handleAddFolder()}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setCommandValue('')}
              className="h-8 w-full justify-start rounded-none px-3 text-xs font-normal"
            >
              <FolderPlus className="size-3.5 text-muted-foreground" />
              <span>
                {isAdding
                  ? translate(
                      'auto.components.automations.AutomationProjectCombobox.adding',
                      'Adding project…'
                    )
                  : translate(
                      'auto.components.automations.AutomationProjectCombobox.addProject',
                      'Add project'
                    )}
              </span>
            </Button>
          </div>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
