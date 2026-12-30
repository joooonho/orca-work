import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectiveAllowedFlags, isCommandGroup, specPaths } from './args'
import { main } from './index'
import { COMMAND_SPECS } from './specs'

// Why: upstream keeps these families out of root help on purpose; new families must be listed.
const ROOT_HELP_OMITTED_GROUPS = new Set(['agent', 'capture', 'cookie', 'intercept'])

function registryGroups(): string[][] {
  const seen = new Map<string, string[]>()
  for (const path of COMMAND_SPECS.flatMap(specPaths)) {
    for (let length = 1; length < path.length; length += 1) {
      const prefix = path.slice(0, length)
      seen.set(prefix.join(' '), prefix)
    }
  }
  return [...seen.values()]
}

async function runCli(argv: string[]): Promise<{ output: string; exitCode: number }> {
  const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
  process.exitCode = 0
  await main(argv, '/tmp/repo')
  const output = logSpy.mock.calls.flat().join('\n')
  logSpy.mockRestore()
  return { output, exitCode: Number(process.exitCode ?? 0) }
}

afterEach(() => {
  process.exitCode = 0
})

describe('command group help', () => {
  it.each([
    ['work --help', ['work', '--help']],
    ['work', ['work']],
    ['help work', ['help', 'work']],
    ['work --json', ['work', '--json']]
  ])('`orca %s` lists the Work commands', async (_label, argv) => {
    const { output, exitCode } = await runCli(argv)

    expect(exitCode).toBe(0)
    expect(output).not.toContain('Unknown command')
    expect(output).toContain('orca work\n\nUsage: orca work <command> [options]\n\nCommands:')
    for (const command of ['create', 'list', 'show', 'context', 'status', 'attach', 'detach']) {
      expect(output).toMatch(new RegExp(`^  ${command} `, 'm'))
    }
    expect(output).toContain('Run `orca work <command> --help` for command-specific usage.')
  })

  it('`orca intake --help` lists every intake command', async () => {
    const { output, exitCode } = await runCli(['intake', '--help'])

    expect(exitCode).toBe(0)
    expect(output).toContain('Usage: orca intake <command> [options]')
    for (const command of [
      'status',
      'config',
      'rounds',
      'list',
      'run-now',
      'accept',
      'dismiss',
      'sources',
      'read',
      'revert'
    ]) {
      expect(output).toMatch(new RegExp(`^  ${command} `, 'm'))
    }
  })

  it('`orca schedule --help` lists every schedule command', async () => {
    const { output, exitCode } = await runCli(['schedule', '--help'])

    expect(exitCode).toBe(0)
    expect(output).toContain('Usage: orca schedule <command> [options]')
    for (const command of ['list', 'add', 'done', 'reopen', 'rm']) {
      expect(output).toMatch(new RegExp(`^  ${command} `, 'm'))
    }
  })

  it('still rejects a mistyped command inside a group', async () => {
    const { output, exitCode } = await runCli(['work', 'lst', '--help'])

    expect(exitCode).toBe(1)
    expect(output).toContain('Unknown command: work lst')
  })

  it('treats every command prefix in the registry as a group', () => {
    const groups = registryGroups()
    expect(groups.map((group) => group.join(' '))).toEqual(
      expect.arrayContaining(['work', 'intake', 'schedule', 'agent hooks', 'storage local'])
    )
    for (const group of groups) {
      expect(isCommandGroup(COMMAND_SPECS, group), group.join(' ')).toBe(true)
    }
    expect(isCommandGroup(COMMAND_SPECS, ['work', 'create'])).toBe(false)
    expect(isCommandGroup(COMMAND_SPECS, ['bogus'])).toBe(false)
    expect(isCommandGroup(COMMAND_SPECS, [])).toBe(false)
  })

  it('answers --help for every registry group with that group’s own commands', async () => {
    for (const group of registryGroups()) {
      const label = group.join(' ')
      const { output, exitCode } = await runCli([...group, '--help'])

      expect(exitCode, label).toBe(0)
      expect(output.startsWith(`orca ${label}\n`), label).toBe(true)
      const commands = output.split('\n').filter((line) => /^ {2}\S/.test(line))
      expect(commands.length, label).toBeGreaterThan(0)
    }
  })

  it('lists a nested group relative to its prefix', async () => {
    const { output } = await runCli(['tab', 'profile', '--help'])

    expect(output).toContain('Usage: orca tab profile <command> [options]')
    expect(output).toMatch(/^ {2}list /m)
    expect(output).not.toMatch(/^ {2}profile list/m)
    expect(output).not.toMatch(/^ {2}switch /m)
  })

  it('lists every command family in root help', async () => {
    const { output } = await runCli(['--help'])
    const families = new Set(registryGroups().map((group) => group[0]))

    for (const family of families) {
      if (ROOT_HELP_OMITTED_GROUPS.has(family)) {
        continue
      }
      expect(output, family).toMatch(new RegExp(`^  ${family}( |$)`, 'm'))
    }
    expect(output).toContain('\nWorks:\n')
    expect(output).toContain('\nSchedule:\n')
    expect(output).toContain('\nIntake:\n')
  })

  it('documents the exact --branch flag on worktree create', async () => {
    const { output } = await runCli(['worktree', 'create', '--help'])

    expect(output).toContain('Usage: orca worktree create --name <name> [--branch <branch>]')
    expect(output).toContain(
      '--branch <branch>      Exact new git branch, kept as given (e.g. feature/PROJ-123)'
    )
    expect(output).toContain('--branch <branch> creates exactly that git branch')
    expect(output).toContain(
      '$ orca worktree create --repo name:acme-app --branch feature/PROJ-123'
    )
  })

  it('does not offer the browser --page flag on Work, schedule, or intake commands', () => {
    const forkFamilies = new Set(['work', 'schedule', 'intake'])
    const specs = COMMAND_SPECS.filter((spec) => forkFamilies.has(spec.path[0]))

    expect(specs.length).toBeGreaterThan(0)
    for (const spec of specs) {
      expect(effectiveAllowedFlags(spec), spec.path.join(' ')).not.toContain('page')
    }
  })
})
