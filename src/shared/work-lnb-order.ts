import { getWorkStatus } from './work-status'

type LnbGroup = {
  id: string
  name: string
  tabOrder: number
  parentGroupId?: string | null
  status?: string
}

/**
 * Work-mode LNB visibility (D6 of the Work-status design): only Works that are
 * actively in progress show in the sidebar. A Work with no stored status reads as
 * in progress (getWorkStatus fallback).
 */
export function isWorkVisibleInLnb(group: { status?: string }): boolean {
  return getWorkStatus(group) === 'in-progress'
}

/** Sibling order in the LNB group tree: the user's drag order (tabOrder), then name. */
export function compareLnbSiblings(
  left: { tabOrder: number; name: string },
  right: { tabOrder: number; name: string }
): number {
  return left.tabOrder - right.tabOrder || left.name.localeCompare(right.name)
}

/**
 * The project groups the Work-mode LNB shows, in the order it shows them:
 * hidden groups dropped, children nested under a visible parent (else promoted to
 * the root), siblings by compareLnbSiblings, depth-first.
 */
export function orderGroupsLikeLnb<T extends LnbGroup>(groups: readonly T[]): T[] {
  const visible = groups.filter(isWorkVisibleInLnb)
  const byId = new Map(visible.map((g) => [g.id, g]))
  const children = new Map<string | null, T[]>()
  for (const group of visible) {
    const parent = group.parentGroupId && byId.has(group.parentGroupId) ? group.parentGroupId : null
    children.set(parent, [...(children.get(parent) ?? []), group])
  }
  for (const list of children.values()) {
    list.sort(compareLnbSiblings)
  }
  const out: T[] = []
  const seen = new Set<string>()
  const visit = (group: T): void => {
    if (seen.has(group.id)) {
      return
    }
    seen.add(group.id)
    out.push(group)
    for (const child of children.get(group.id) ?? []) {
      visit(child)
    }
  }
  for (const root of children.get(null) ?? []) {
    visit(root)
  }
  return out
}
