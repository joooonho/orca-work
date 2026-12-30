import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { RepositoryIconTabs } from '@/components/settings/RepositoryIconTabs'
import { WorkIconField } from './WorkIconField'

vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>
}))

const UPLOAD = {
  type: 'image' as const,
  src: 'data:image/png;base64,iVBORw0KGgo=',
  source: 'upload' as const,
  label: 'logo.png'
}

describe('WorkIconField', () => {
  it('offers PNG upload but hides the GitHub avatar and favicon sources', () => {
    const html = renderToStaticMarkup(
      <WorkIconField value={UPLOAD} color="" disabled={false} onChange={vi.fn()} />
    )

    expect(html).toContain('Upload PNG')
    expect(html).toContain('logo.png')
    expect(html).toContain(UPLOAD.src)
    expect(html).not.toContain('Use GitHub Avatar')
    expect(html).not.toContain('example.com')
    expect(html).toContain('>Image<')
  })

  it('shows the default glyph and a disabled reset when no icon is set', () => {
    const html = renderToStaticMarkup(
      <WorkIconField value={null} color="#3b82f6" disabled={false} onChange={vi.fn()} />
    )

    expect(html).toContain('lucide-folder-tree')
    expect(html).toContain('Default')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*Reset/)
  })

  it('tints a Lucide icon with the Work color', () => {
    const html = renderToStaticMarkup(
      <WorkIconField
        value={{ type: 'lucide', name: 'Rocket' }}
        color="#3b82f6"
        disabled={false}
        onChange={vi.fn()}
      />
    )

    expect(html).toContain('lucide-rocket')
    expect(html).toContain('color:#3b82f6')
  })
})

describe('RepositoryIconTabs for a project', () => {
  it('still offers the GitHub avatar and favicon sources', () => {
    const html = renderToStaticMarkup(
      <RepositoryIconTabs
        initialTab="avatar"
        selectedLucideName={null}
        selectedEmoji=""
        loadingGitHub={false}
        onSetIcon={vi.fn()}
        onUseGitHubAvatar={vi.fn()}
      />
    )

    expect(html).toContain('Use GitHub Avatar')
    expect(html).toContain('example.com')
    expect(html).toContain('>Avatar<')
  })
})
