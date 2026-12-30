import type { IntakeCandidate, IntakeProvenance, IntakeProvenanceOrigin } from './intake-types'

type ProvenanceSource = Pick<IntakeCandidate, 'id' | 'roundId' | 'origin'>

export function buildIntakeProvenanceOrigin(
  candidate: ProvenanceSource,
  attachedAt: number,
  filledDueDate?: string
): IntakeProvenanceOrigin {
  return {
    ...candidate.origin,
    candidateId: candidate.id,
    roundId: candidate.roundId,
    attachedAt,
    ...(filledDueDate ? { filledDueDate } : {})
  }
}

export function buildIntakeProvenance(
  candidate: ProvenanceSource,
  options: {
    now: number
    writtenFiles?: readonly string[]
    createdFolders?: readonly string[]
    baseFolder?: string
    kind?: IntakeProvenance['kind']
    filledDueDate?: string
  }
): IntakeProvenance {
  return {
    kind: options.kind ?? 'created-by-intake',
    connectorId: candidate.origin.connectorId,
    roundId: candidate.roundId,
    candidateId: candidate.id,
    createdAt: options.now,
    origins: [buildIntakeProvenanceOrigin(candidate, options.now, options.filledDueDate)],
    writtenFiles: [...(options.writtenFiles ?? [])],
    ...(options.createdFolders?.length ? { createdFolders: [...options.createdFolders] } : {}),
    ...(options.baseFolder ? { baseFolder: options.baseFolder } : {})
  }
}

export type IntakeWorkCreateInput = {
  name: string
  createdFrom: 'intake'
  status: 'pending'
  intakeProvenance: IntakeProvenance
}

/** Why both fixed values: otherwise an intake Work looks manual or fills the in-progress sidebar (22 §5-3). */
export function buildIntakeWorkCreateInput(
  candidate: Pick<IntakeCandidate, 'id' | 'roundId' | 'title' | 'origin'>,
  options: {
    now: number
    writtenFiles?: readonly string[]
    createdFolders?: readonly string[]
    baseFolder?: string
  }
): IntakeWorkCreateInput {
  return {
    name: candidate.title.trim(),
    createdFrom: 'intake',
    status: 'pending',
    intakeProvenance: buildIntakeProvenance(candidate, options)
  }
}
