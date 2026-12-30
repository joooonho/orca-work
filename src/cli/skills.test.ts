import { beforeEach, describe, expect, it, vi } from 'vitest'

const { guideModuleLoadMock, runtimeClientConstructorMock, runtimeCallMock } = vi.hoisted(() => ({
  guideModuleLoadMock: vi.fn(),
  runtimeClientConstructorMock: vi.fn(),
  runtimeCallMock: vi.fn()
}))

vi.mock('./bundled-skill-guides.js', () => {
  guideModuleLoadMock()
  return {
    BUNDLED_SKILL_GUIDES: [
      {
        name: 'zeta',
        description: 'Use when zeta work\nspans lines.',
        markdown: '# Zeta\n',
        fullMarkdown: '# Zeta\n\n## References\n\nZeta reference.\n',
        aliases: []
      },
      {
        name: 'alpha',
        description: 'Use when alpha work is needed.',
        markdown: '# Alpha\n\nShort.\n',
        fullMarkdown: '# Alpha\n\nShort.\n\n## References\n\nFull.\n',
        aliases: ['legacy-alpha']
      }
    ]
  }
})

vi.mock('./runtime-client', () => {
  class RuntimeClient {
    constructor() {
      runtimeClientConstructorMock()
    }

    call(method: string, params?: unknown): Promise<unknown> {
      return runtimeCallMock(method, params)
    }
  }

  class RuntimeClientError extends Error {
    readonly code: string
    readonly data?: unknown

    constructor(code: string, message: string, data?: unknown) {
      super(message)
      this.code = code
      this.data = data
    }
  }

  class RuntimeRpcFailureError extends RuntimeClientError {
    readonly response: unknown

    constructor(response: unknown) {
      super('runtime_error', 'runtime_error')
      this.response = response
    }
  }

  return {
    RuntimeClient,
    RuntimeClientError,
    RuntimeRpcFailureError,
    serveOrcaApp: vi.fn(),
    getDefaultUserDataPath: vi.fn(() => '/tmp/orca-user-data')
  }
})

import { dispatch } from './dispatch'
import { main } from './index'

const INSTALL_RESULT = {
  skills: [
    {
      name: 'orca-cli',
      status: 'installed',
      packageDigest: 'a'.repeat(64),
      canonicalPath: '/home/me/.agents/skills/orca-cli',
      aliasPaths: ['/home/me/.claude/skills/orca-cli'],
      copyPaths: [],
      backups: [
        {
          originalPath: '/home/me/.claude/skills/orca-cli',
          backupPath: '/data/skill-backups/stamp/.claude/skills/orca-cli'
        }
      ],
      error: null
    },
    {
      name: 'orchestration',
      status: 'unchanged',
      packageDigest: 'b'.repeat(64),
      canonicalPath: '/home/me/.agents/skills/orchestration',
      aliasPaths: [],
      copyPaths: [],
      backups: [],
      error: null
    }
  ],
  backupRoot: '/data/skill-backups/stamp',
  lockFile: {
    path: '/home/me/.agents/.skill-lock.json',
    removedEntries: ['orchestration'],
    backupPath: '/data/skill-backups/stamp/.agents/.skill-lock.json',
    error: null
  }
}

describe('orca skills CLI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    runtimeClientConstructorMock.mockClear()
    runtimeCallMock.mockReset()
    runtimeCallMock.mockResolvedValue({ id: 'rpc-1', ok: true, result: INSTALL_RESULT })
    process.exitCode = undefined
  })

  it('keeps the bundled table off the eager command-registry path', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})

    expect(guideModuleLoadMock).not.toHaveBeenCalled()
    await main(['status', '--help'], '/tmp/repo')
    expect(guideModuleLoadMock).not.toHaveBeenCalled()
  })

  it('dispatches an alias locally and emits the exact Markdown', async () => {
    const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)

    await dispatch(['skills', 'get'], {
      flags: new Map([['topic', 'legacy-alpha']]),
      get client(): never {
        throw new Error('skills get accessed RuntimeClient')
      },
      cwd: '/tmp/repo',
      json: false
    })

    expect(stdoutText(stdoutSpy)).toBe('# Alpha\n\nShort.\n')
  })

  it('lists canonical topics deterministically without constructing RuntimeClient', async () => {
    const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)

    await main(['skills', 'list'], '/tmp/repo')

    expect(stdoutText(stdoutSpy)).toBe(
      'alpha: Use when alpha work is needed.\nzeta: Use when zeta work spans lines.\n'
    )
    expect(runtimeClientConstructorMock).not.toHaveBeenCalled()
  })

  it('emits full Markdown for --full', async () => {
    const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)

    await main(['skills', 'get', 'alpha', '--full'], '/tmp/repo')

    expect(stdoutText(stdoutSpy)).toBe('# Alpha\n\nShort.\n\n## References\n\nFull.\n')
  })

  it('supports the canonical single-item show verb as an alias', async () => {
    const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)

    await main(['skills', 'show', 'alpha'], '/tmp/repo')

    expect(stdoutText(stdoutSpy)).toBe('# Alpha\n\nShort.\n')
  })

  it('gives list --json a stable canonical schema', async () => {
    const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)

    await main(['skills', 'list', '--json'], '/tmp/repo')

    expect(stdoutText(stdoutSpy)).toBe(
      `${JSON.stringify(
        {
          topics: [
            { name: 'alpha', description: 'Use when alpha work is needed.' },
            { name: 'zeta', description: 'Use when zeta work spans lines.' }
          ]
        },
        null,
        2
      )}\n`
    )
  })

  it('gives alias get --json the canonical name, selection, and Markdown', async () => {
    const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)

    await main(['skills', 'get', 'legacy-alpha', '--full', '--json'], '/tmp/repo')

    expect(stdoutText(stdoutSpy)).toBe(
      `${JSON.stringify(
        {
          name: 'alpha',
          full: true,
          markdown: '# Alpha\n\nShort.\n\n## References\n\nFull.\n'
        },
        null,
        2
      )}\n`
    )
  })

  it('shows leaf, group, and root help for skills', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})

    await main(['skills', 'get', '--help'], '/tmp/repo')
    await main(['skills', '--help'], '/tmp/repo')
    await main(['--help'], '/tmp/repo')

    expect(String(logSpy.mock.calls[0]?.[0])).toContain(
      'Usage: orca skills get <topic> [--full] [--json]'
    )
    expect(String(logSpy.mock.calls[1]?.[0])).toContain(
      'Commands:\n  list               List version-matched skill guides'
    )
    expect(String(logSpy.mock.calls[1]?.[0])).toContain(
      'get                Print a version-matched skill guide'
    )
    expect(String(logSpy.mock.calls[2]?.[0])).toContain('Skills:\n  skills list')
    expect(runtimeClientConstructorMock).not.toHaveBeenCalled()
  })

  it('returns a nonzero error with all canonical topics for an unknown topic', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    await main(['skills', 'get', 'missing'], '/tmp/repo')

    expect(process.exitCode).toBe(1)
    expect(errorSpy).toHaveBeenCalledWith(
      'Unknown skill topic "missing". Available topics: alpha, zeta'
    )
    expect(runtimeClientConstructorMock).not.toHaveBeenCalled()
  })

  it('asks the running app to install the default pair and prints where each skill went', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})

    await main(['skills', 'install'], '/tmp/repo')

    expect(runtimeCallMock).toHaveBeenCalledWith('skills.installBundled', {})
    expect(String(logSpy.mock.calls[0]?.[0])).toBe(
      [
        'orca-cli: installed',
        '  copy: /home/me/.agents/skills/orca-cli',
        '  link: /home/me/.claude/skills/orca-cli',
        '  backed up /home/me/.claude/skills/orca-cli -> /data/skill-backups/stamp/.claude/skills/orca-cli',
        'orchestration: already up to date',
        '  copy: /home/me/.agents/skills/orchestration',
        'skills lock: removed orchestration from /home/me/.agents/.skill-lock.json (backup: /data/skill-backups/stamp/.agents/.skill-lock.json)'
      ].join('\n')
    )
    expect(process.exitCode).toBeUndefined()
  })

  it('forwards several positional names and prints the raw result with --json', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})

    await main(['skills', 'install', 'orca-cli', 'orchestration', '--json'], '/tmp/repo')

    expect(runtimeCallMock).toHaveBeenCalledWith('skills.installBundled', {
      names: ['orca-cli', 'orchestration']
    })
    expect(JSON.parse(String(logSpy.mock.calls[0]?.[0])).result).toEqual(INSTALL_RESULT)
  })

  it('installs every bundled skill with --all and refuses names alongside it', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    await main(['skills', 'install', '--all'], '/tmp/repo')
    expect(runtimeCallMock).toHaveBeenLastCalledWith('skills.installBundled', { all: true })

    runtimeCallMock.mockClear()
    await main(['skills', 'install', 'orca-cli', '--all'], '/tmp/repo')
    expect(runtimeCallMock).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
    expect(errorSpy).toHaveBeenCalledWith('Pass skill names or --all, not both.')
  })

  it('exits nonzero when the app refused or failed a skill', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    runtimeCallMock.mockResolvedValue({
      id: 'rpc-1',
      ok: true,
      result: {
        skills: [
          {
            ...INSTALL_RESULT.skills[0],
            name: 'find-skills',
            status: 'failed',
            canonicalPath: null,
            aliasPaths: [],
            backups: [],
            error: 'not-bundled'
          }
        ],
        backupRoot: null,
        lockFile: null
      }
    })

    await main(['skills', 'install', 'find-skills'], '/tmp/repo')

    expect(String(logSpy.mock.calls[0]?.[0])).toBe('find-skills: failed: not-bundled')
    expect(process.exitCode).toBe(1)
  })

  it('lists install in the skills group help', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})

    await main(['skills', '--help'], '/tmp/repo')
    await main(['skills', 'install', '--help'], '/tmp/repo')

    expect(String(logSpy.mock.calls[0]?.[0])).toContain('install')
    expect(String(logSpy.mock.calls[1]?.[0])).toContain(
      'Usage: orca skills install [<skill>...] [--all] [--json]'
    )
    expect(runtimeCallMock).not.toHaveBeenCalled()
  })
})

function stdoutText(spy: ReturnType<typeof vi.spyOn>): string {
  return spy.mock.calls.map((call) => String(call[0])).join('')
}
