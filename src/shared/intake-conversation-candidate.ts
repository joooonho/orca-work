import type { IntakeReadView } from './intake-hub-types'
import { truncateIntakeExcerpt } from './intake-provenance'
import type { IntakeCandidate } from './intake-types'

/** Marks a candidate a person made from a conversation in the hub, not one the connector judged. */
export const INTAKE_CONVERSATION_ID_SUFFIX = '#manual'
/** Such a candidate belongs to no round; provenance still needs a round id. */
export const INTAKE_CONVERSATION_ROUND_ID = 'conversation'
const TITLE_MAX_LENGTH = 80

export function isConversationIntakeCandidateId(id: string): boolean {
  return id.endsWith(INTAKE_CONVERSATION_ID_SUFFIX)
}

function compareRefs(left: string, right: string): number {
  if (/^\d+$/.test(left) && /^\d+$/.test(right)) {
    const a = BigInt(left)
    const b = BigInt(right)
    return a < b ? -1 : a > b ? 1 : 0
  }
  return left < right ? -1 : left > right ? 1 : 0
}

/** The connector's evidence body (`{source}:{roomRef}:{first}-{last}`) plus the suffix, so N2 matching sees the same messages. */
export function buildConversationCandidateId(
  source: string,
  roomRef: string,
  refs: readonly string[]
): string {
  const sorted = [...refs].sort(compareRefs)
  const first = sorted[0]
  const last = sorted.at(-1)
  const span = first === last ? first : `${first}-${last}`
  return `${source}:${roomRef}:${span}${INTAKE_CONVERSATION_ID_SUFFIX}`
}

type Evidence = { sender: string; at: string | null; text: string; ref: string }

function collectEvidence(read: IntakeReadView, refs: readonly string[]): Evidence[] {
  const byRef = new Map<string, Evidence>()
  for (const bundle of read.bundles) {
    bundle.refs.forEach((ref, index) => {
      byRef.set(ref, { ref, sender: bundle.sender, at: bundle.at, text: bundle.texts[index] ?? '' })
    })
  }
  for (const mail of read.mails) {
    const text = [mail.subject, mail.preview].filter(Boolean).join('\n')
    byRef.set(mail.ref, { ref: mail.ref, sender: mail.sender, at: mail.at, text })
  }
  return refs.map((ref) => {
    const found = byRef.get(ref)
    // Why: the excerpt comes from what the connector read, never from text the renderer sent.
    if (!found) {
      throw new Error(
        `intake_evidence_not_in_read: ${ref} is not in the last read of ${read.room.ref}`
      )
    }
    return found
  })
}

function titleFrom(excerpt: string, fallback: string): string {
  const line = excerpt
    .split('\n')
    .map((entry) => entry.trim())
    .find(Boolean)
  return line ? Array.from(line).slice(0, TITLE_MAX_LENGTH).join('') : fallback
}

/** A pending Work candidate built only from the connector's last read of the room. */
export function buildConversationCandidate(
  read: IntakeReadView,
  refs: readonly string[],
  context: { connectorId: string; now: number }
): IntakeCandidate {
  const unique = [...new Set(refs)]
  if (unique.length === 0) {
    throw new Error('intake_evidence_missing: choose at least one message')
  }
  const evidence = collectEvidence(read, unique).sort((left, right) =>
    compareRefs(left.ref, right.ref)
  )
  const times = evidence.map((entry) => entry.at).filter((at): at is string => Boolean(at))
  const excerpt = truncateIntakeExcerpt(evidence.map((entry) => entry.text).join('\n'))
  const { room } = read
  return {
    id: buildConversationCandidateId(room.source, room.ref, unique),
    roundId: INTAKE_CONVERSATION_ROUND_ID,
    kind: 'work',
    title: titleFrom(excerpt, `${room.label || room.ref} 대화`),
    origin: {
      connectorId: context.connectorId,
      source: room.source,
      roomRef: room.ref,
      roomLabel: room.label,
      roomKind: room.kind,
      sender: [...new Set(evidence.map((entry) => entry.sender).filter(Boolean))].join(', '),
      ...(times.length ? { at: times.sort()[0] } : {}),
      refs: evidence.map((entry) => entry.ref),
      excerpt
    },
    // Why: a person chose these messages, so there is no model confidence to doubt.
    confidence: 'high',
    reviewReasons: [],
    state: 'pending',
    createdAt: context.now,
    updatedAt: context.now
  }
}
