import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { BrowserUseSkillStep } from './BrowserUseSkillStep'

const capturedPanel = vi.hoisted(() => ({
  props: null as null | Record<string, unknown>
}))

vi.mock('./AgentSkillSetupPanel', () => ({
  AgentSkillSetupPanel: (props: Record<string, unknown>) => {
    capturedPanel.props = props
    return <div data-testid="browser-use-skill-step" />
  }
}))

describe('BrowserUseSkillStep', () => {
  it('installs the bundled orca-cli skill and forwards the agent runtime', () => {
    renderToStaticMarkup(
      <BrowserUseSkillStep
        runtime="wsl"
        skillDetected
        skillLoading={false}
        skillError={null}
        onRecheck={vi.fn()}
      />
    )

    expect(capturedPanel.props).toEqual(
      expect.objectContaining({
        skillNames: ['orca-cli'],
        runtime: 'wsl',
        installed: true
      })
    )
  })
})
