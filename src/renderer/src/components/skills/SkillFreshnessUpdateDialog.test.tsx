// @vitest-environment happy-dom

import { act, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  SkillFreshnessInstallation,
  SkillFreshnessInventory
} from '../../../../shared/skill-freshness'
import { SkillFreshnessUpdateDialog } from './SkillFreshnessUpdateDialog'
import {
  consumeSkillFreshnessUpdateDialogRequest,
  requestSkillFreshnessUpdateDialog
} from './skill-freshness-update-dialog'

const mocks = vi.hoisted(() => ({
  inventory: null as SkillFreshnessInventory | null,
  loading: false,
  error: null as string | null,
  refresh: vi.fn(),
  notifyChanged: vi.fn(),
  installBundled: vi.fn(),
  takeNotice: vi.fn(),
  toastSuccess: vi.fn(),
  toastWarning: vi.fn()
}))

vi.mock('@/hooks/useSkillFreshness', () => ({
  useSkillFreshness: () => ({
    inventory: mocks.inventory,
    loading: mocks.loading,
    error: mocks.error,
    refresh: mocks.refresh
  })
}))

vi.mock('@/hooks/useInstalledAgentSkills', () => ({
  notifyInstalledAgentSkillsChanged: mocks.notifyChanged
}))

vi.mock('sonner', () => ({
  toast: { success: mocks.toastSuccess, warning: mocks.toastWarning }
}))

// Radix Dialog/Collapsible internals (portal, focus-scope) are exercised in
// Electron QA; here the content logic is what matters, so use plain wrappers.
vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({ open, children }: { open: boolean; children?: ReactNode }) =>
    open ? <div data-dialog-open="true">{children}</div> : null,
  DialogContent: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children?: ReactNode }) => <p>{children}</p>,
  DialogFooter: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children?: ReactNode }) => <h2>{children}</h2>
}))

vi.mock('@/components/ui/collapsible', () => ({
  Collapsible: ({
    children,
    defaultOpen = false
  }: {
    children?: ReactNode
    defaultOpen?: boolean
  }) => {
    // Model Radix's uncontrolled default: changing defaultOpen only matters
    // when the keyed disclosure remounts.
    const [open] = useState(defaultOpen)
    return <div data-collapsible-open={String(open)}>{children}</div>
  },
  CollapsibleTrigger: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  CollapsibleContent: ({ children }: { children?: ReactNode }) => <div>{children}</div>
}))

function placement(
  name: string,
  overrides: Partial<SkillFreshnessInstallation> = {}
): SkillFreshnessInstallation {
  return {
    id: `${name}-${overrides.rootId ?? 'home-agents'}`,
    name,
    rootId: 'home-agents',
    providers: ['agent-skills'],
    sourceKind: 'home',
    sourceLabel: 'Agent skills home',
    unresolvedPath: `/home/.agents/skills/${name}`,
    resolvedPath: `/home/.agents/skills/${name}`,
    physicalIdentity: `physical-${name}`,
    topology: 'canonical-copy',
    status: 'outdated',
    installedReleaseRevision: 1,
    installedAppVersion: '1.0.0',
    currentReleaseRevision: 2,
    currentPackageDigest: 'current',
    currentAppVersion: '2.0.0',
    observedPackageDigest: 'old',
    errorCategory: null,
    ...overrides
  }
}

function eligibleInventory(): SkillFreshnessInventory {
  return {
    schemaVersion: 1,
    installations: [placement('orca-cli')],
    eligibleUpdateNames: ['orca-cli'],
    scannedAt: 1
  }
}

let root: Root | null = null
let container: HTMLDivElement | null = null

async function renderDialog(): Promise<void> {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(<SkillFreshnessUpdateDialog />)
  })
}

async function rerender(): Promise<void> {
  await act(async () => {
    root?.render(<SkillFreshnessUpdateDialog />)
  })
}

async function openViaRequest(): Promise<void> {
  await act(async () => {
    requestSkillFreshnessUpdateDialog()
  })
}

async function clickButton(label: string): Promise<void> {
  const button = Array.from(container?.querySelectorAll('button') ?? []).find(
    (candidate) => candidate.textContent?.trim() === label
  )
  expect(button).toBeDefined()
  await act(async () => {
    button?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

describe('SkillFreshnessUpdateDialog', () => {
  beforeEach(() => {
    consumeSkillFreshnessUpdateDialogRequest()
    mocks.inventory = eligibleInventory()
    mocks.loading = false
    mocks.error = null
    mocks.refresh.mockReset()
    mocks.notifyChanged.mockReset()
    mocks.installBundled.mockReset()
    mocks.installBundled.mockResolvedValue({
      skills: [
        {
          name: 'orca-cli',
          status: 'installed',
          packageDigest: 'a'.repeat(64),
          canonicalPath: '/home/.agents/skills/orca-cli',
          aliasPaths: ['/home/.claude/skills/orca-cli'],
          copyPaths: [],
          backups: [],
          error: null
        }
      ],
      backupRoot: null,
      lockFile: null
    })
    mocks.takeNotice.mockReset()
    mocks.takeNotice.mockResolvedValue(null)
    mocks.toastSuccess.mockReset()
    mocks.toastWarning.mockReset()
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        skills: {
          installBundled: mocks.installBundled,
          takeBundledAutoUpdateNotice: mocks.takeNotice
        }
      }
    })
  })

  afterEach(async () => {
    if (root) {
      await act(async () => root?.unmount())
    }
    root = null
    container?.remove()
    container = null
    Reflect.deleteProperty(window, 'api')
  })

  function updateButton(): HTMLButtonElement | undefined {
    return Array.from(container?.querySelectorAll('button') ?? []).find(
      (candidate) => candidate.textContent?.trim() === 'Update from this app'
    )
  }

  it('stays closed until an open request arrives', async () => {
    await renderDialog()
    expect(container?.querySelector('[data-dialog-open]')).toBeNull()
  })

  it('installs the eligible names from the app bundle and shows where they went', async () => {
    await renderDialog()
    await openViaRequest()

    expect(container?.textContent).toContain('1 skill can be updated safely')
    expect(container?.textContent).not.toContain('npx skills')
    await clickButton('Update from this app')

    expect(mocks.installBundled).toHaveBeenCalledWith({ names: ['orca-cli'] })
    expect(mocks.notifyChanged).toHaveBeenCalled()
    expect(container?.textContent).toContain('/home/.agents/skills/orca-cli')
    expect(container?.textContent).toContain('/home/.claude/skills/orca-cli')
  })

  it('offers the update once a request made before inventory loads gets a scan', async () => {
    mocks.inventory = null
    await openViaRequest()
    await renderDialog()

    expect(container?.querySelector('[data-dialog-open]')).not.toBeNull()
    expect(updateButton()).toBeUndefined()

    mocks.inventory = eligibleInventory()
    await rerender()

    expect(updateButton()?.disabled).toBe(false)
  })

  it('shows the up-to-date state once every installation is current', async () => {
    await renderDialog()
    await openViaRequest()

    mocks.inventory = {
      schemaVersion: 1,
      installations: [
        placement('orca-cli', { status: 'current', observedPackageDigest: 'current' })
      ],
      eligibleUpdateNames: [],
      scannedAt: 2
    }
    await rerender()

    expect(container?.textContent).toContain('All installed Orca skills are up to date.')
    expect(updateButton()).toBeUndefined()
  })

  it('auto-expands Details when a rescan changes the result to blocked', async () => {
    await renderDialog()
    await openViaRequest()
    expect(container?.querySelector('[data-collapsible-open="false"]')).not.toBeNull()

    mocks.inventory = {
      schemaVersion: 1,
      installations: [placement('orca-cli', { topology: 'read-only' })],
      eligibleUpdateNames: [],
      scannedAt: 2
    }
    await rerender()

    expect(container?.querySelector('[data-collapsible-open="true"]')).not.toBeNull()
  })

  it('does not let a stale list authorize an update while a rescan is pending', async () => {
    mocks.loading = true
    await renderDialog()
    await openViaRequest()

    expect(updateButton()?.disabled).toBe(true)
    await clickButton('Update from this app')
    expect(mocks.installBundled).not.toHaveBeenCalled()
  })

  it('shows a failed scan as an error instead of indefinite progress', async () => {
    mocks.inventory = null
    mocks.error = 'Could not inspect installed skills.'
    await renderDialog()
    await openViaRequest()

    expect(container?.textContent).toContain('Could not inspect installed skills.')
    expect(container?.textContent).not.toContain('Checking installed Orca skills')
    expect(updateButton()).toBeUndefined()
  })

  it('explains a poisoned sibling in Details without offering an update', async () => {
    mocks.inventory = {
      schemaVersion: 1,
      installations: [
        placement('orca-cli'),
        placement('orca-cli', {
          id: 'repo-copy',
          rootId: 'repo',
          sourceKind: 'repo',
          topology: 'repo-scope',
          status: 'unrecognized',
          unresolvedPath: '/repo/.agents/skills/orca-cli'
        })
      ],
      eligibleUpdateNames: [],
      scannedAt: 1
    }
    await renderDialog()
    await openViaRequest()

    expect(container?.textContent).toContain(
      'it may be modified, or a different skill with the same name'
    )
    expect(container?.textContent).toContain('Unrecognized')
    expect(updateButton()).toBeUndefined()
  })

  it('explains a self-blocked read-only placement without blaming a sibling', async () => {
    mocks.inventory = {
      schemaVersion: 1,
      installations: [placement('orca-cli', { topology: 'read-only' })],
      eligibleUpdateNames: [],
      scannedAt: 1
    }
    await renderDialog()
    await openViaRequest()

    expect(container?.textContent).toContain(
      'read-only location, so Orca left it out of the update'
    )
    expect(container?.textContent).toContain('Read only')
  })

  it('re-inventories installed skills when the dialog closes', async () => {
    await renderDialog()
    await openViaRequest()

    await clickButton('Close')

    expect(mocks.notifyChanged).toHaveBeenCalledTimes(1)
    expect(container?.querySelector('[data-dialog-open]')).toBeNull()
  })

  it('forces a re-check from the Re-check affordance', async () => {
    await renderDialog()
    await openViaRequest()

    await clickButton('Re-check')

    expect(mocks.refresh).toHaveBeenCalledTimes(1)
  })

  it('announces skills the app refreshed at launch', async () => {
    mocks.takeNotice.mockResolvedValue({
      updated: ['orca-cli', 'orchestration'],
      failed: [{ name: 'computer-use', error: 'EACCES' }]
    })
    await renderDialog()
    await act(async () => {})

    expect(mocks.toastSuccess).toHaveBeenCalledWith('Updated Orca skills to this build', {
      description: 'orca-cli, orchestration'
    })
    expect(mocks.toastWarning).toHaveBeenCalledWith('Some Orca skills could not be updated', {
      description: 'computer-use: EACCES'
    })
  })
})
