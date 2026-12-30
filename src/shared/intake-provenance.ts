import {
  INTAKE_EXCERPT_MAX_LENGTH,
  INTAKE_PROVENANCE_KINDS,
  INTAKE_ROOM_KINDS,
  type IntakeOrigin,
  type IntakeProvenance,
  type IntakeProvenanceOrigin
} from './intake-types'

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/
const SHA256_HEX = /^[0-9a-f]{64}$/

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function normalizeStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(isNonEmptyString) : []
}

export function truncateIntakeExcerpt(excerpt: string): string {
  return Array.from(excerpt).slice(0, INTAKE_EXCERPT_MAX_LENGTH).join('')
}

export function normalizeIntakeOrigin(value: unknown): IntakeOrigin | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }
  const raw = value as Partial<Record<keyof IntakeOrigin, unknown>>
  if (
    !isNonEmptyString(raw.connectorId) ||
    !isNonEmptyString(raw.source) ||
    !isNonEmptyString(raw.roomRef) ||
    !INTAKE_ROOM_KINDS.some((kind) => kind === raw.roomKind)
  ) {
    return undefined
  }
  return {
    connectorId: raw.connectorId,
    source: raw.source,
    roomRef: raw.roomRef,
    roomLabel: typeof raw.roomLabel === 'string' ? raw.roomLabel : '',
    roomKind: raw.roomKind as IntakeOrigin['roomKind'],
    sender: typeof raw.sender === 'string' ? raw.sender : '',
    ...(isNonEmptyString(raw.at) ? { at: raw.at } : {}),
    refs: normalizeStringList(raw.refs),
    excerpt: typeof raw.excerpt === 'string' ? truncateIntakeExcerpt(raw.excerpt) : ''
  }
}

function normalizeProvenanceOrigin(value: unknown): IntakeProvenanceOrigin | undefined {
  const origin = normalizeIntakeOrigin(value)
  const raw = value as Partial<Record<keyof IntakeProvenanceOrigin, unknown>> | undefined
  if (
    !origin ||
    !raw ||
    !isNonEmptyString(raw.candidateId) ||
    !isNonEmptyString(raw.roundId) ||
    !isFiniteNumber(raw.attachedAt)
  ) {
    return undefined
  }
  return {
    ...origin,
    candidateId: raw.candidateId,
    roundId: raw.roundId,
    attachedAt: raw.attachedAt,
    ...(typeof raw.filledDueDate === 'string' && CALENDAR_DATE.test(raw.filledDueDate)
      ? { filledDueDate: raw.filledDueDate }
      : {})
  }
}

/** Rebuilt field by field like normalizeProjectGroups, so unknown keys never reach disk. */
export function normalizeIntakeProvenance(value: unknown): IntakeProvenance | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }
  const raw = value as Partial<Record<keyof IntakeProvenance, unknown>>
  const kind = INTAKE_PROVENANCE_KINDS.find((entry) => entry === raw.kind)
  if (
    !kind ||
    !isNonEmptyString(raw.connectorId) ||
    !isNonEmptyString(raw.roundId) ||
    !isNonEmptyString(raw.candidateId) ||
    !isFiniteNumber(raw.createdAt)
  ) {
    return undefined
  }
  const origins = Array.isArray(raw.origins)
    ? raw.origins
        .map(normalizeProvenanceOrigin)
        .filter((origin): origin is IntakeProvenanceOrigin => origin !== undefined)
    : []
  return {
    kind,
    connectorId: raw.connectorId,
    roundId: raw.roundId,
    candidateId: raw.candidateId,
    createdAt: raw.createdAt,
    origins,
    writtenFiles: normalizeStringList(raw.writtenFiles),
    ...(typeof raw.pmGuideSha256 === 'string' && SHA256_HEX.test(raw.pmGuideSha256)
      ? { pmGuideSha256: raw.pmGuideSha256 }
      : {}),
    ...(normalizeStringList(raw.createdFolders).length
      ? { createdFolders: normalizeStringList(raw.createdFolders) }
      : {}),
    ...(isNonEmptyString(raw.baseFolder) ? { baseFolder: raw.baseFolder } : {}),
    ...(isFiniteNumber(raw.seenAt) ? { seenAt: raw.seenAt } : {})
  }
}
