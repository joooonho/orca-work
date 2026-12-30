import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  buildIntakeFolderSegments,
  intakeCalendarDateFromIso,
  resolveUniqueIntakeFolderName
} from '../../shared/intake-folder-rule'
import type { IntakeFolderPreview } from '../../shared/intake-hub-types'
import type { IntakeCandidate, IntakeFolderRule } from '../../shared/intake-types'
import { expandIntakeHomePath } from './connector-commands'

export function readFolderNames(dir: string): string[] {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

export type IntakeWorkFolderPlan = {
  baseFolder: string
  /** Relative to the base; the last one is the Work folder name before " (n)" is added. */
  segments: string[]
  parent: string
}

/** Null until a base folder is configured; `date` (`YYYY-MM-DD`) picks the month and week folders. */
export function planWorkFolder(
  rule: IntakeFolderRule,
  input: { title: string; date: string }
): IntakeWorkFolderPlan | null {
  if (!rule.baseFolder) {
    return null
  }
  const segments = buildIntakeFolderSegments(rule, input)
  const baseFolder = expandIntakeHomePath(rule.baseFolder)
  return { baseFolder, segments, parent: join(baseFolder, ...segments.slice(0, -1)) }
}

/** The week follows the message's date, not the accept's (22 §4-7). */
export function planIntakeWorkFolder(
  rule: IntakeFolderRule,
  candidate: Pick<IntakeCandidate, 'title' | 'origin'>,
  today: string
): IntakeWorkFolderPlan | null {
  const date = intakeCalendarDateFromIso(candidate.origin.at ?? '') ?? today
  return planWorkFolder(rule, { title: candidate.title, date })
}

/** What an accept would create right now; it reads the parent folder but creates nothing. */
export function previewIntakeWorkFolder(plan: IntakeWorkFolderPlan | null): IntakeFolderPreview {
  if (!plan) {
    return { ok: false, reason: 'folder-rule-missing' }
  }
  const wanted = plan.segments.at(-1)!
  const leaf = resolveUniqueIntakeFolderName(wanted, readFolderNames(plan.parent))
  return {
    ok: true,
    baseFolder: plan.baseFolder,
    segments: [...plan.segments.slice(0, -1), leaf],
    folderPath: join(plan.parent, leaf),
    renamed: leaf !== wanted
  }
}
