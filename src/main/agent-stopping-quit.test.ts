import { describe, expect, it, vi } from 'vitest'
import { AgentStoppingQuit } from './agent-stopping-quit'

/**
 * Replays the order in which Electron reports a quit: app.quit() emits before-quit synchronously and
 * asks the window to close; the quit goes on only once the renderer agrees.
 */
function createApp(options: { confirm?: () => Promise<boolean> } = {}) {
  const stopAgents = vi.fn(async () => {})
  let windowOpen = true
  const quitOutcomes: ('stopped agents' | 'kept agents')[] = []
  const emitQuit = (): void => {
    quit.onBeforeQuit()
    if (windowOpen) {
      quit.onWindowCloseRequested()
      return
    }
    quitOutcomes.push(quit.stopIfRequested() ? 'stopped agents' : 'kept agents')
  }
  const quit = new AgentStoppingQuit({
    confirm: options.confirm ?? (async () => true),
    quitApp: emitQuit,
    stopAgents
  })
  return {
    quit,
    stopAgents,
    quitOutcomes,
    pressCmdQ: emitQuit,
    clickCloseButton: () => quit.onWindowCloseRequested(),
    rendererAgreesToClose: () => {
      windowOpen = false
      quit.continueQuit()
    }
  }
}

describe('AgentStoppingQuit', () => {
  it('stops the agents once the confirmed quit is committed, not before', async () => {
    const app = createApp()
    await app.quit.prompt()
    expect(app.stopAgents).not.toHaveBeenCalled()

    app.rendererAgreesToClose()
    expect(app.quitOutcomes).toEqual(['stopped agents'])
    expect(app.stopAgents).toHaveBeenCalledTimes(1)
  })

  it('neither quits nor stops anything when the user cancels', async () => {
    const app = createApp({ confirm: async () => false })
    await app.quit.prompt()
    app.pressCmdQ()
    app.rendererAgreesToClose()
    expect(app.quitOutcomes).toEqual(['kept agents'])
    expect(app.stopAgents).not.toHaveBeenCalled()
  })

  it('keeps the agents on a normal quit', () => {
    const app = createApp()
    app.pressCmdQ()
    app.rendererAgreesToClose()
    expect(app.quitOutcomes).toEqual(['kept agents'])
  })

  it('keeps the agents on Cmd+Q after beforeunload blocked the confirmed quit', async () => {
    const app = createApp()
    await app.quit.prompt()
    app.quit.onQuitAborted()
    app.pressCmdQ()
    app.rendererAgreesToClose()
    expect(app.quitOutcomes).toEqual(['kept agents'])
  })

  it('keeps the agents on Cmd+Q after a prompt silently abandoned the confirmed quit', async () => {
    const app = createApp()
    await app.quit.prompt()
    // Cancel in an unsaved-changes prompt: main hears nothing.
    app.pressCmdQ()
    app.rendererAgreesToClose()
    expect(app.quitOutcomes).toEqual(['kept agents'])
  })

  it('keeps the agents when the window is closed after an abandoned quit', async () => {
    const app = createApp()
    await app.quit.prompt()
    app.clickCloseButton()
    app.rendererAgreesToClose()
    expect(app.quitOutcomes).toEqual(['kept agents'])
  })

  it('stops the agents when a second confirmed quit follows an abandoned one', async () => {
    const app = createApp()
    await app.quit.prompt()
    app.quit.onQuitAborted()
    await app.quit.prompt()
    app.rendererAgreesToClose()
    expect(app.quitOutcomes).toEqual(['stopped agents'])
  })

  it('asks once while the question is open', async () => {
    let answer = (_yes: boolean): void => {}
    const confirm = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)))
    const app = createApp({ confirm })
    const first = app.quit.prompt()
    await app.quit.prompt()
    answer(false)
    await first
    expect(confirm).toHaveBeenCalledTimes(1)
  })

  it('asks again after the question itself failed', async () => {
    const confirm = vi.fn().mockRejectedValueOnce(new Error('no display')).mockResolvedValue(false)
    const app = createApp({ confirm })
    await expect(app.quit.prompt()).rejects.toThrow('no display')
    await app.quit.prompt()
    expect(confirm).toHaveBeenCalledTimes(2)
  })

  it('makes a second Cmd+Q wait for the stop already running', async () => {
    const app = createApp()
    await app.quit.prompt()
    app.rendererAgreesToClose()
    const running = app.quit.stopIfRequested()
    app.quit.onBeforeQuit()
    expect(app.quit.stopIfRequested()).toBe(running)
    expect(app.stopAgents).toHaveBeenCalledTimes(1)
  })
})
