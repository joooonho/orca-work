// @vitest-environment happy-dom

import { act, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentSkillSetupPanel } from './AgentSkillSetupPanel'
import { TooltipProvider } from '../ui/tooltip'

const mocks = vi.hoisted(() => ({
  installBundled: vi.fn()
}))

const INSTALL_RESULT = {
  skills: [
    {
      name: 'orca-cli',
      status: 'installed',
      packageDigest: 'a'.repeat(64),
      canonicalPath: '/home/me/.agents/skills/orca-cli',
      aliasPaths: ['/home/me/.claude/skills/orca-cli'],
      copyPaths: [],
      backups: [
        {
          originalPath: '/home/me/.claude/skills/orca-cli',
          backupPath: '/user-data/skill-backups/stamp/.claude/skills/orca-cli'
        }
      ],
      error: null
    }
  ],
  backupRoot: '/user-data/skill-backups/stamp',
  lockFile: null
}

function panelProps(
  overrides: Partial<ComponentProps<typeof AgentSkillSetupPanel>> = {}
): ComponentProps<typeof AgentSkillSetupPanel> {
  return {
    title: 'CLI skill',
    description: 'Enables agents to use Orca workflows.',
    skillNames: ['orca-cli'],
    installed: false,
    loading: false,
    error: null,
    onRecheck: vi.fn(),
    ...overrides
  }
}

function renderPanel(overrides: Partial<ComponentProps<typeof AgentSkillSetupPanel>> = {}): string {
  return renderToStaticMarkup(<AgentSkillSetupPanel {...panelProps(overrides)} />)
}

function buttonLabels(html: string): string[] {
  return Array.from(html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g), ([, content]) =>
    content
      .replace(/<[^>]*>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

function buttonMarkupByLabel(html: string, label: string): string | undefined {
  return Array.from(html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g), ([button]) => button).find(
    (button) => buttonLabels(button).includes(label)
  )
}

let root: Root | null = null
let container: HTMLDivElement | null = null

async function renderInteractivePanel(
  overrides: Partial<ComponentProps<typeof AgentSkillSetupPanel>> = {}
): Promise<HTMLDivElement> {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await rerenderInteractivePanel(overrides)
  return container
}

async function rerenderInteractivePanel(
  overrides: Partial<ComponentProps<typeof AgentSkillSetupPanel>> = {}
): Promise<void> {
  await act(async () => {
    root?.render(
      <TooltipProvider>
        <AgentSkillSetupPanel {...panelProps(overrides)} />
      </TooltipProvider>
    )
  })
  await act(async () => {})
}

function findButton(label: string): HTMLButtonElement {
  const button = Array.from((container ?? document.body).querySelectorAll('button')).find(
    (candidate) => candidate.textContent?.trim() === label
  )
  expect(button).toBeDefined()
  return button as HTMLButtonElement
}

async function clickButton(label: string): Promise<void> {
  await act(async () => {
    findButton(label).dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  await act(async () => {})
}

describe('AgentSkillSetupPanel', () => {
  beforeEach(() => {
    mocks.installBundled.mockReset()
    mocks.installBundled.mockResolvedValue(INSTALL_RESULT)
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        cli: {
          getInstallStatus: vi.fn()
        },
        skills: {
          installBundled: mocks.installBundled
        }
      }
    })
  })

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount()
      })
    }
    root = null
    container?.remove()
    container = null
    Reflect.deleteProperty(window, 'api')
  })

  it('keeps the install action visible after the skill is detected', () => {
    const html = renderPanel({ installed: true })

    expect(html).toContain('Installed')
    expect(buttonLabels(html)).toContain('Update')
    expect(buttonLabels(html)).toContain('Re-check')
  })

  it('hides only re-check when installed re-checks are disabled', () => {
    const html = renderPanel({ installed: true, showRecheckWhenInstalled: false })

    expect(html).toContain('Installed')
    expect(buttonLabels(html)).toContain('Update')
    expect(buttonLabels(html)).not.toContain('Re-check')
  })

  it('keeps update copy until the installed panel checks CLI prerequisites', () => {
    const html = renderPanel({
      installed: true,
      installLabel: 'Install CLI & Skill',
      preInstallNotice: 'Install the Orca CLI before running agent skill setup.'
    })

    expect(html).toContain('Installed')
    expect(buttonLabels(html)).toContain('Update')
    expect(buttonLabels(html)).not.toContain('Install CLI &amp; Skill')
  })

  it('keeps the installed action label when CLI prerequisites are missing', async () => {
    await renderInteractivePanel({
      installed: true,
      installLabel: 'Install CLI & Skill',
      preInstallNotice: 'Install the Orca CLI before running agent skill setup.',
      getPrerequisiteStatus: vi.fn(
        async () =>
          ({
            state: 'not_installed'
          }) as Awaited<ReturnType<typeof window.api.cli.getInstallStatus>>
      ),
      isPrerequisiteAvailable: () => false
    })

    expect(findButton('Update').disabled).toBe(false)
    expect(container?.textContent).not.toContain('Install CLI & Skill')
  })

  it('can hide install after the skill is detected', () => {
    const html = renderPanel({ installed: true, showInstallWhenInstalled: false })

    expect(html).toContain('Installed')
    expect(buttonLabels(html)).not.toContain('Install')
    expect(buttonLabels(html)).toContain('Re-check')
  })

  it('keeps re-check visible before install when installed re-checks are disabled', () => {
    const html = renderPanel({ installed: false, showRecheckWhenInstalled: false })

    expect(buttonLabels(html)).toContain('Install')
    expect(buttonLabels(html)).toContain('Re-check')
  })

  it('keeps install visible but disabled when parent setup is disabled', () => {
    const html = renderPanel({ installDisabled: true })

    expect(buttonMarkupByLabel(html, 'Install')).toContain('disabled=""')
  })

  it('copies the bundled skills through the app and shows where they went', async () => {
    const onRecheck = vi.fn()
    await renderInteractivePanel({ onRecheck })

    await clickButton('Install')

    expect(mocks.installBundled).toHaveBeenCalledWith({ names: ['orca-cli'] })
    expect(onRecheck).toHaveBeenCalled()
    expect(container?.textContent).toContain('/home/me/.agents/skills/orca-cli')
    expect(container?.textContent).toContain('/home/me/.claude/skills/orca-cli')
    expect(container?.textContent).toContain(
      '/user-data/skill-backups/stamp/.claude/skills/orca-cli'
    )
    expect(container?.textContent).not.toContain('npx skills')
  })

  it('shows a visible pending state while CLI setup preflight is running', async () => {
    let resolvePreflight: (() => void) | null = null
    const preflight = new Promise<void>((resolve) => {
      resolvePreflight = resolve
    })

    await renderInteractivePanel({
      onBeforeInstall: () => preflight
    })

    await clickButton('Install')

    expect(findButton('Preparing...').disabled).toBe(true)
    expect(container?.textContent).toContain('Copying the skills bundled with this app.')
    expect(mocks.installBundled).not.toHaveBeenCalled()

    await act(async () => {
      resolvePreflight?.()
      await preflight
    })
    await act(async () => {})

    expect(mocks.installBundled).toHaveBeenCalledWith({ names: ['orca-cli'] })
  })

  it('does not install when the CLI preflight fails', async () => {
    await renderInteractivePanel({
      onBeforeInstall: async () => {
        throw new Error('registration refused')
      }
    })

    await clickButton('Install')

    expect(mocks.installBundled).not.toHaveBeenCalled()
    expect(findButton('Install').disabled).toBe(false)
  })

  it('reinstalls the same bundled names when the installed panel updates', async () => {
    await renderInteractivePanel({ installed: true, skillNames: ['orca-cli', 'orchestration'] })

    await clickButton('Update')

    expect(mocks.installBundled).toHaveBeenCalledWith({ names: ['orca-cli', 'orchestration'] })
  })

  it('shows why an install failed', async () => {
    mocks.installBundled.mockRejectedValue(new Error('No handler registered'))
    const onRecheck = vi.fn()
    await renderInteractivePanel({ onRecheck })

    await clickButton('Install')

    expect(container?.textContent).toContain('No handler registered')
    expect(onRecheck).not.toHaveBeenCalled()
  })

  it('explains that WSL is not supported instead of offering an install', async () => {
    await renderInteractivePanel({ runtime: 'wsl' })

    expect(findButton('Install').disabled).toBe(true)
    expect(container?.textContent).toContain('Installing skills into WSL is not supported yet.')
  })
})
