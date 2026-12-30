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

describe('room-send and room-sends in the command surface', () => {
  it('`orca work --help` lists both commands', async () => {
    const { output } = await runCli(['work', '--help'])

    expect(output).toMatch(/^ {2}room-send {2,}Send a message to one of the Work's linked/m)
    expect(output).toMatch(/^ {2}room-sends {2,}List the Work's drafts waiting for review/m)
  })

  it('`orca work room-send --help` carries the send rules and the flags', async () => {
    const { output, exitCode } = await runCli(['work', 'room-send', '--help'])

    expect(exitCode).toBe(0)
    expect(output).toContain(
      'Use only when the user told you to send, or within the purpose of a send grant the user had you take'
    )
    expect(output).toContain('Do not write the `[AI 작성]` line yourself')
    expect(output).toContain('Never send again after a failure or an unknown outcome')
    expect(output).toContain('prefer --text-file <path>')
    expect(output).toContain('--text-file <path>    Read the message from a UTF-8 file')
    expect(output).toContain(
      "--review              Queue a draft for the user's review instead of sending"
    )
  })

  it('lists both commands, flags, and notes in the agent-context schema', () => {
    const schema = buildAgentContext(COMMAND_SPECS)
    const send = schema.commands.find((command) => command.command === 'work room-send')
    const sends = schema.commands.find((command) => command.command === 'work room-sends')

    expect(send?.flags).toEqual(
      expect.arrayContaining(['room', 'text', 'text-file', 'review', 'group', 'json'])
    )
    expect(send?.notes.join('\n')).toContain('[AI 작성]')
    expect(sends?.flags).toEqual(expect.arrayContaining(['room', 'limit', 'group', 'json']))
  })

  it('reads --review as a switch wherever it stands', () => {
    const parsed = parseArgs(['work', 'room-send', '--review', 'x', '--room', 'group-88123'])

    expect(parsed.flags.get('review')).toBe(true)
    expect(parsed.commandPath).toEqual(['work', 'room-send', 'x'])
  })

  it('refuses a flag the command does not take', async () => {
    const { output, exitCode } = await runCli([
      'work',
      'room-send',
      '--room',
      'group-88123',
      '--text',
      'hi',
      '--force'
    ])

    expect(exitCode).toBe(1)
    expect(output).toContain('--force')
  })

  it('teaches both commands in the bundled orca-cli guide', () => {
    const guide = BUNDLED_SKILL_GUIDES.find((entry) => entry.name === 'orca-cli')!

    expect(guide.fullMarkdown).toContain(
      'ORCA work room-send --room <ref> --text-file <path> --review'
    )
    expect(guide.fullMarkdown).toContain('ORCA work room-sends')
    expect(guide.fullMarkdown).toContain('Never write the `[AI 작성]` line')
  })
})
