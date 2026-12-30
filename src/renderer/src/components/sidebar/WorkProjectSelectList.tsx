import React, { useMemo, useState } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { RepoBadgeMark } from '@/components/repo/RepoBadgeLabel'
import { searchRepos } from '@/lib/repo-search'
import type { Repo } from '../../../../shared/types'
import { WorkProjectWorktreeProgress } from './WorkProjectWorktreeProgress'
import type { WorkProjectProgress } from './work-member-worktrees'
import { translate } from '@/i18n/i18n'

type WorkProjectSelectListProps = {
  repos: readonly Repo[]
  selected: ReadonlySet<string>
  disabled?: boolean
  /** Per-project worktree creation status while the Work is being saved. */
  progressByProjectId?: ReadonlyMap<string, WorkProjectProgress>
  /** Branch a checked project's worktree will get; computed by the pane so this stays store-free. */
  previewBranchNameByProjectId?: ReadonlyMap<string, string>
  onToggle: (projectId: string) => void
}

export function WorkProjectSelectList({
  repos,
  selected,
  disabled,
  progressByProjectId,
  previewBranchNameByProjectId,
  onToggle
}: WorkProjectSelectListProps): React.JSX.Element {
  const [query, setQuery] = useState('')
  // Why: a Work member is a worktree, and folder projects have none to give.
  const gitRepos = useMemo(() => repos.filter((repo) => repo.kind !== 'folder'), [repos])
  const visibleRepos = useMemo(
    () => (query.trim() ? searchRepos([...gitRepos], query) : [...gitRepos]),
    [query, gitRepos]
  )

  if (gitRepos.length === 0) {
    return (
      <p className="rounded-md border border-border/70 bg-muted/35 px-3 py-2 text-xs text-muted-foreground">
        {translate(
          'auto.components.sidebar.WorkProjectSelectList.noProjects',
          'No git projects are registered yet. Add a project first, then attach it to a Work.'
        )}
      </p>
    )
  }

  return (
    <div className="space-y-1.5">
      <Input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        disabled={disabled}
        className="h-8 text-xs"
        placeholder={translate(
          'auto.components.sidebar.WorkProjectSelectList.filterPlaceholder',
          'Filter projects'
        )}
      />
      {/* Why: Radix scrolls the viewport, not the root — a max-height on the root only clips the border. */}
      <ScrollArea className="rounded-md border border-border/70" viewportClassName="max-h-64">
        <div className="p-1">
          {visibleRepos.length === 0 ? (
            <p className="px-2 py-2 text-xs text-muted-foreground">
              {translate(
                'auto.components.sidebar.WorkProjectSelectList.noMatches',
                'No projects match.'
              )}
            </p>
          ) : (
            visibleRepos.map((repo) => {
              const progress = progressByProjectId?.get(repo.id)
              const previewBranch = selected.has(repo.id)
                ? previewBranchNameByProjectId?.get(repo.id)
                : undefined
              return (
                <Label
                  key={repo.id}
                  className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-xs font-normal hover:bg-accent"
                >
                  <Checkbox
                    checked={selected.has(repo.id)}
                    disabled={disabled}
                    onCheckedChange={() => onToggle(repo.id)}
                  />
                  <RepoBadgeMark color={repo.badgeColor} />
                  <span className="min-w-0 flex-1 truncate">{repo.displayName}</span>
                  {progress ? (
                    <WorkProjectWorktreeProgress status={progress} />
                  ) : previewBranch ? (
                    <span
                      className="max-w-[45%] truncate font-mono text-[11px] text-muted-foreground"
                      title={previewBranch}
                      data-work-branch-preview
                    >
                      {previewBranch}
                    </span>
                  ) : (
                    <span
                      className="max-w-[45%] truncate font-mono text-[11px] text-muted-foreground"
                      title={repo.path}
                    >
                      {repo.path}
                    </span>
                  )}
                </Label>
              )
            })
          )}
        </div>
      </ScrollArea>
    </div>
  )
}
