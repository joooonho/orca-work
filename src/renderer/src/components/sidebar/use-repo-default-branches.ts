import { useEffect, useState } from 'react'

const EMPTY: ReadonlyMap<string, string | null> = new Map()

/**
 * Default branch (`origin/HEAD`) per repo, resolved by the main process on demand
 * for the projects a Work form has checked. `null` means unknown — the naming
 * code then falls back to the main checkout's branch. Missing rows are still
 * loading. The result is what Work member branches are named and created from.
 */
export function useRepoDefaultBranches(
  projectIds: Iterable<string>
): ReadonlyMap<string, string | null> {
  const [byRepoId, setByRepoId] = useState<ReadonlyMap<string, string | null>>(EMPTY)
  const wanted = [...projectIds].filter((id) => !byRepoId.has(id))
  const wantedKey = wanted.join('\n')

  useEffect(() => {
    if (wanted.length === 0) {
      return
    }
    let cancelled = false
    const getDefaultBranch = window.api?.repos?.getDefaultBranch
    void Promise.all(
      wanted.map(async (repoId) => {
        if (!getDefaultBranch) {
          return [repoId, null] as const
        }
        try {
          return [repoId, await getDefaultBranch({ repoId })] as const
        } catch {
          return [repoId, null] as const
        }
      })
    ).then((entries) => {
      if (cancelled) {
        return
      }
      setByRepoId((current) => {
        const next = new Map(current)
        for (const [repoId, branch] of entries) {
          next.set(repoId, branch)
        }
        return next
      })
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- wantedKey is the stable form of `wanted`
  }, [wantedKey])

  return byRepoId
}
