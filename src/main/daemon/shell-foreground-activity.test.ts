import { describe, expect, it } from 'vitest'
import { isShellAtPrompt, parseShellProcessTable } from './shell-foreground-activity'

// pid ppid pgid tpgid comm, as printed by ps on macOS.
const table = parseShellProcessTable(`
  100     1   100     0 /x/Electron Helper
  200   100   200   201 /usr/bin/login
  201   200   201   201 /bin/zsh
  300   100   300   302 /usr/bin/login
  301   300   301   302 /bin/zsh
  302   301   302   302 /bin/bash
  400   100   400   400 /bin/zsh
  500   100   500   500 -zsh
  501   500   501   500 sleep
`)

describe('isShellAtPrompt', () => {
  it('recognizes a prompt, with and without login(1) in between', () => {
    expect(isShellAtPrompt(table, 200)).toBe(true)
    expect(isShellAtPrompt(table, 400)).toBe(true)
  })

  it('sees a shell script that reports a shell name', () => {
    expect(isShellAtPrompt(table, 300)).toBe(false)
  })

  it('sees a background job behind the prompt', () => {
    expect(isShellAtPrompt(table, 500)).toBe(false)
  })

  it('does not guess about a terminal it cannot find', () => {
    expect(isShellAtPrompt(table, 999)).toBeNull()
  })
})
