import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Check, ChevronsUpDown, Loader2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useAppStore } from '@/store'
import { jiraListIssues, jiraSearchIssues, jiraStatus } from '@/runtime/runtime-jira-client'
import type { JiraIssue } from '../../../../shared/types'
import type { LinkedWorkItemSummary } from '@/lib/new-workspace'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'

const ISSUE_LIMIT = 25
const SEARCH_DEBOUNCE_MS = 250

export function toWorkJiraLinkedTask(issue: JiraIssue): LinkedWorkItemSummary {
  // Why: Jira keys are not numeric, so the shared linked-task shape carries 0 and the key in jiraIdentifier.
  return {
    type: 'issue',
    provider: 'jira',
    number: 0,
    title: `${issue.key} ${issue.title}`,
    url: issue.url,
    jiraIdentifier: issue.key
  }
}

type WorkJiraSourcePickerProps = {
  value: LinkedWorkItemSummary | null
  disabled?: boolean
  onChange: (linkedTask: LinkedWorkItemSummary | null) => void
}

export function WorkJiraSourcePicker({
  value,
  disabled,
  onChange
}: WorkJiraSourcePickerProps): React.JSX.Element {
  const settings = useAppStore((s) => s.settings)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [issues, setIssues] = useState<JiraIssue[]>([])
  const [loading, setLoading] = useState(false)
  const [connected, setConnected] = useState<boolean | null>(null)
  const requestIdRef = useRef(0)

  useEffect(() => {
    if (!open) {
      return
    }
    let cancelled = false
    void jiraStatus(settings)
      .then((status) => {
        if (!cancelled) {
          setConnected(status.connected)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setConnected(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [open, settings])

  useEffect(() => {
    if (!open || connected !== true) {
      return
    }
    const requestId = ++requestIdRef.current
    const trimmedQuery = query.trim()
    setLoading(true)
    const timer = setTimeout(
      () => {
        const request = trimmedQuery
          ? jiraSearchIssues(settings, buildIssueJql(trimmedQuery), ISSUE_LIMIT)
          : jiraListIssues(settings, 'assigned', ISSUE_LIMIT)
        void request
          .then((result) => {
            if (requestId === requestIdRef.current) {
              setIssues(result)
            }
          })
          .catch(() => {
            if (requestId === requestIdRef.current) {
              setIssues([])
            }
          })
          .finally(() => {
            if (requestId === requestIdRef.current) {
              setLoading(false)
            }
          })
      },
      trimmedQuery ? SEARCH_DEBOUNCE_MS : 0
    )
    return () => {
      clearTimeout(timer)
    }
  }, [connected, open, query, settings])

  const handleSelect = useCallback(
    (issue: JiraIssue) => {
      onChange(toWorkJiraLinkedTask(issue))
      setOpen(false)
    },
    [onChange]
  )

  return (
    <div className="flex items-center gap-1.5">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className="h-8 min-w-0 flex-1 justify-between text-xs font-normal"
          >
            <span className="min-w-0 truncate">
              {value ? (
                value.title
              ) : (
                <span className="text-muted-foreground">
                  {translate(
                    'auto.components.sidebar.WorkJiraSourcePicker.placeholder',
                    'Link a Jira issue (optional)'
                  )}
                </span>
              )}
            </span>
            <ChevronsUpDown className="size-3.5 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput
              value={query}
              onValueChange={setQuery}
              placeholder={translate(
                'auto.components.sidebar.WorkJiraSourcePicker.searchPlaceholder',
                'Search issues by key or text'
              )}
            />
            <CommandList>
              {connected === false ? (
                <CommandEmpty>
                  {translate(
                    'auto.components.sidebar.WorkJiraSourcePicker.notConnected',
                    'Jira is not connected. Connect it in Settings first.'
                  )}
                </CommandEmpty>
              ) : loading ? (
                <div className="flex items-center gap-2 px-3 py-4 text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" />
                  {translate('auto.components.sidebar.WorkJiraSourcePicker.loading', 'Loading...')}
                </div>
              ) : issues.length === 0 ? (
                <CommandEmpty>
                  {translate(
                    'auto.components.sidebar.WorkJiraSourcePicker.noIssues',
                    'No issues found.'
                  )}
                </CommandEmpty>
              ) : (
                issues.map((issue) => (
                  <CommandItem
                    key={`${issue.siteId ?? ''}:${issue.key}`}
                    value={issue.key}
                    onSelect={() => handleSelect(issue)}
                    className="text-xs"
                  >
                    <Check
                      className={cn(
                        'size-3.5',
                        value?.jiraIdentifier === issue.key ? 'opacity-100' : 'opacity-0'
                      )}
                    />
                    <span className="font-mono text-[11px] text-muted-foreground">{issue.key}</span>
                    <span className="min-w-0 truncate">{issue.title}</span>
                  </CommandItem>
                ))
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {value ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={disabled}
          onClick={() => onChange(null)}
          aria-label={translate(
            'auto.components.sidebar.WorkJiraSourcePicker.clear',
            'Clear linked issue'
          )}
        >
          <X className="size-3.5" />
        </Button>
      ) : null}
    </div>
  )
}

/** Matches an exact issue key first, then falls back to a text search. */
export function buildIssueJql(query: string): string {
  const escaped = query.replace(/["\\]/g, '\\$&')
  if (/^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(query)) {
    return `key = "${escaped}" ORDER BY updated DESC`
  }
  return `text ~ "${escaped}" ORDER BY updated DESC`
}
