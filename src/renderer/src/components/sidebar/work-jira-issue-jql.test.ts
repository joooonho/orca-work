import { describe, expect, it } from 'vitest'
import { buildIssueJql, toWorkJiraLinkedTask } from './WorkJiraSourcePicker'
import type { JiraIssue } from '../../../../shared/types'

describe('buildIssueJql', () => {
  it('matches an exact issue key when the query looks like one', () => {
    expect(buildIssueJql('PROJ-1234')).toBe('key = "PROJ-1234" ORDER BY updated DESC')
  })

  it('falls back to a text search for free text', () => {
    expect(buildIssueJql('gateway timeout')).toBe('text ~ "gateway timeout" ORDER BY updated DESC')
  })

  it('escapes quotes and backslashes so the JQL string stays closed', () => {
    expect(buildIssueJql('say "hi"')).toBe('text ~ "say \\"hi\\"" ORDER BY updated DESC')
    expect(buildIssueJql('a\\b')).toBe('text ~ "a\\\\b" ORDER BY updated DESC')
  })

  it('does not treat a quoted lookalike as a key', () => {
    expect(buildIssueJql('PROJ-1234 timeout')).toContain('text ~')
  })
})

describe('toWorkJiraLinkedTask', () => {
  it('carries the non-numeric Jira key in jiraIdentifier', () => {
    const issue = {
      id: '1',
      key: 'PROJ-1234',
      title: 'Fix the gateway',
      url: 'https://example.atlassian.net/browse/PROJ-1234'
    } as JiraIssue

    expect(toWorkJiraLinkedTask(issue)).toEqual({
      type: 'issue',
      provider: 'jira',
      number: 0,
      title: 'PROJ-1234 Fix the gateway',
      url: 'https://example.atlassian.net/browse/PROJ-1234',
      jiraIdentifier: 'PROJ-1234'
    })
  })
})
