import { hashString } from './world-character-goals'
import { characterTraits, type CharacterTraits } from './character-traits'

/** Shirt colour per agent family so you can tell agents apart at a glance. */
const AGENT_SHIRTS: Record<string, string> = {
  claude: '#d97757',
  codex: '#10a37f',
  gemini: '#4285f4',
  opencode: '#7c5cff',
  grok: '#2b2b2b',
  cursor: '#3b3b46',
  aider: '#14b8a6'
}

const SKIN_TONES = ['#f1c7a5', '#e0ac85', '#c68a62', '#8d5a3c', '#f6d5bd']
const HAIR_COLORS = ['#1f1a17', '#3b2a20', '#6b4a2f', '#b8864b', '#2d2d33', '#7a3b2e']
const PANTS = ['#2f3542', '#3d4a5c', '#4a4038', '#22262e']

export type CharacterAppearance = CharacterTraits & {
  shirt: string
  skin: string
  hair: string
  pants: string
}

export function characterAppearance(paneKey: string, agentType: string): CharacterAppearance {
  const hash = hashString(paneKey)
  const family = agentType.toLowerCase()
  const shirt = AGENT_SHIRTS[family] ?? `hsl(${hashString(family) % 360}, 55%, 52%)`
  return {
    shirt,
    skin: SKIN_TONES[hash % SKIN_TONES.length],
    hair: HAIR_COLORS[(hash >>> 3) % HAIR_COLORS.length],
    pants: PANTS[(hash >>> 6) % PANTS.length],
    ...characterTraits(paneKey)
  }
}

export const STATE_COLORS: Record<string, string> = {
  working: '#22c55e',
  blocked: '#ef4444',
  waiting: '#f59e0b',
  done: '#60a5fa',
  idle: '#9ca3af'
}
