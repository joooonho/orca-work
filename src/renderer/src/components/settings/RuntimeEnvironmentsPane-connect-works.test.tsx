// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../shared/constants'
import type { FolderWorkspace, ProjectGroup } from '../../../../shared/types'
import { createCompatibleRuntimeStatusResponse } from '../../runtime/runtime-compatibility-test-fixture'

vi.mock('./EphemeralVmRuntimesSection', () => ({ EphemeralVmRuntimesSection: () => null }))
vi.mock('./RuntimePairingUrlGenerator', () => ({ RuntimePairingUrlGenerator: () => null }))

it('loads the Works and document folders of a server on Connect', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const getStatus = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(createCompatibleRuntimeStatusResponse())
  const call = vi.fn(async ({ method }: { method: string }) =>
    method === 'status.get'
      ? createCompatibleRuntimeStatusResponse()
      : {
          id: method,
          ok: true,
          result: {
            repos: [],
            projects: [],
            setups: [],
            lineage: {},
            groups: [{ id: 'work-1', name: 'Work' } as ProjectGroup],
            folderWorkspaces: [{ id: 'docs-1', projectGroupId: 'work-1' } as FolderWorkspace]
          },
          _meta: { runtimeId: 'env-1' }
        }
  )
  Object.assign(window, {
    api: {
      runtimeEnvironments: {
        list: async () => [{ id: 'env-1', name: 'win', endpoints: [] }],
        getStatus,
        call
      }
    }
  })
  const { useAppStore } = await import('@/store')
  const { RuntimeEnvironmentsPane } = await import('./RuntimeEnvironmentsPane')
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  await act(async () => {
    root.render(
      <RuntimeEnvironmentsPane
        settings={getDefaultSettings('/tmp')}
        switchRuntimeEnvironment={async () => true}
      />
    )
  })
  const connect = await vi.waitFor(() => {
    const button = [...container.querySelectorAll('button')].find(
      (entry) => entry.textContent?.trim() === 'Connect' && !entry.disabled
    )
    expect(button).toBeTruthy()
    return button!
  })

  await act(async () => connect.click())

  await vi.waitFor(() => {
    expect(useAppStore.getState().projectGroups).toMatchObject([
      { id: 'work-1', executionHostId: 'runtime:env-1' }
    ])
    expect(useAppStore.getState().folderWorkspaces.map((entry) => entry.id)).toEqual(['docs-1'])
  })
  await act(async () => root.unmount())
  container.remove()
})
