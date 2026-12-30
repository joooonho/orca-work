import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildAgentContext } from '../agent-context'
import { parseArgs } from '../args'
import { BUNDLED_SKILL_GUIDES } from '../bundled-skill-guides'
import { main } from '../index'
import { COMMAND_SPECS } from './index'

async function runCli(argv: string[]): Promise<{ output: string; exitCode: number }> {
  const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  process.exitCode = 0
  await main(argv, '/tmp/repo')
  const output = [...logSpy.mock.calls, ...errorSpy.mock.calls].flat().join('\n')
  logSpy.mockRestore()
  errorSpy.mockRestore()
  return { output, exitCode: Number(process.exitCode ?? 0) }
}

afterEach(() => {
  process.exitCode = 0
})

describe('room-grant in the command surface (36)', () => {
  it('`orca work --help` lists it', async () => {
    const { output } = await runCli(['work', '--help'])

    expect(output).toMatch(/^ {2}room-grant {2,}Let an agent hear about a linked room/m)
  })

  it('`orca work room-grant --help` carries the grant rules and every flag', async () => {
    const { output, exitCode } = await runCli(['work', 'room-grant', '--help'])

    expect(exitCode).toBe(0)
    expect(output).toContain('Grant only when the user tells you to.')
    expect(output).toContain('send includes read')
    expect(output).toContain('--level <read|send>')
    expect(output).toContain('--terminal <handle>   The agent to grant; default: this terminal')
    expect(output).toContain('--until <time>')
    expect(output).toContain('--purpose <text>')
    expect(output).toContain('--revoke')
    expect(output).toContain('--list')
  })

  it('reads --list and --revoke as switches', () => {
    const parsed = parseArgs(['work', 'room-grant', '--revoke', '--room', 'direct-1'])

    expect(parsed.flags.get('revoke')).toBe(true)
    expect(parsed.flags.get('room')).toBe('direct-1')
    expect(parseArgs(['work', 'room-grant', '--list', '--json']).flags.get('list')).toBe(true)
  })

  it('is in the agent-context schema', () => {
    const grant = buildAgentContext(COMMAND_SPECS).commands.find(
      (command) => command.command === 'work room-grant'
    )

    expect(grant?.flags).toEqual(
      expect.arrayContaining(['room', 'level', 'terminal', 'until', 'purpose', 'revoke', 'list'])
    )
  })

  it('is taught by the bundled orca-cli guide, self-grant and revoke included', () => {
    const guide = BUNDLED_SKILL_GUIDES.find((entry) => entry.name === 'orca-cli')!

    expect(guide.fullMarkdown).toContain(
      'ORCA work room-grant --room <ref> --level send --purpose "<what the user asked>"'
    )
    expect(guide.fullMarkdown).toContain('The agent that runs `room-link` gets a `read` grant')
    expect(guide.fullMarkdown).toContain('Grant only when the user tells you to')
    expect(guide.fullMarkdown).toContain('`room-grant --room <ref> --revoke`')
    expect(guide.fullMarkdown).toContain('put the room ref in its task spec')
  })
})
