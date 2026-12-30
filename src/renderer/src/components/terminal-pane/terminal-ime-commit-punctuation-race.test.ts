// @vitest-environment happy-dom
import { Terminal } from '@xterm/xterm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installTerminalImeCompositionTracker } from './terminal-ime-composition-tracker'
import { installTerminalImeNativeTextForwarder } from './terminal-ime-native-text-forwarder'
import type { MacNativeTextInputSourceFeatures } from './terminal-ime-input-source'

const KOREAN_FEATURES = {
  forwardAsciiPunctuation: true,
  forwardShortTextReplacements: false
} satisfies MacNativeTextInputSourceFeatures

function nextEventLoop(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0))
}

// Why: happy-dom omits the legacy keyCode/charCode fields xterm still reads.
function keyboardEvent(
  type: 'keydown' | 'keypress' | 'keyup',
  init: { key: string; code?: string; keyCode: number; isComposing?: boolean }
): KeyboardEvent {
  const event = new KeyboardEvent(type, {
    key: init.key,
    code: init.code,
    isComposing: init.isComposing ?? false,
    bubbles: true,
    cancelable: true
  })
  Object.defineProperty(event, 'keyCode', { value: init.keyCode })
  Object.defineProperty(event, 'which', { value: init.keyCode })
  if (type === 'keypress') {
    Object.defineProperty(event, 'charCode', { value: init.key.charCodeAt(0) })
  }
  return event
}

function setTextarea(textarea: HTMLTextAreaElement, value: string): void {
  textarea.value = value
  textarea.setSelectionRange(value.length, value.length)
}

function openWiredTerminal(features: MacNativeTextInputSourceFeatures): {
  emitted: string[]
  textarea: HTMLTextAreaElement
  dispose: () => void
} {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const terminal = new Terminal()
  terminal.open(container)
  const textarea = terminal.textarea
  if (!textarea) {
    throw new Error('xterm helper textarea was not created')
  }
  const emitted: string[] = []
  terminal.onData((data) => emitted.push(data))
  // Mirrors use-terminal-pane-lifecycle.ts: tracker + forwarder ahead of xterm's key handling.
  const tracker = installTerminalImeCompositionTracker(terminal.element)
  const forwarder = installTerminalImeNativeTextForwarder({
    terminalElement: terminal.element,
    isComposing: () => tracker.isActive(),
    xterm: terminal,
    sendInput: (data) => terminal.input(data),
    getInputSourceFeatures: () => features
  })
  terminal.attachCustomKeyEventHandler((event) => {
    if (event.isComposing || event.keyCode === 229) {
      return false
    }
    return !forwarder.claimKeyEvent(event)
  })
  return {
    emitted,
    textarea,
    dispose: () => {
      forwarder.dispose()
      tracker.dispose()
      terminal.dispose()
    }
  }
}

/** Composes `syllable` after `committed`, as the macOS 2-set Korean IME does. */
/** Starts composing `syllable` after `committed`, without yielding to xterm's timers. */
function startSyllable(textarea: HTMLTextAreaElement, committed: string, syllable: string): void {
  textarea.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  textarea.dispatchEvent(
    new CompositionEvent('compositionupdate', { data: syllable, bubbles: true })
  )
  setTextarea(textarea, committed + syllable)
  textarea.dispatchEvent(
    new InputEvent('input', { data: syllable, inputType: 'insertCompositionText', bubbles: true })
  )
}

async function composeSyllable(
  textarea: HTMLTextAreaElement,
  committed: string,
  syllable: string
): Promise<void> {
  startSyllable(textarea, committed, syllable)
  await nextEventLoop()
}

/** Space commits the live syllable together with the space (no timer turn in between). */
function commitWithSpace(textarea: HTMLTextAreaElement, committed: string, syllable: string): void {
  textarea.dispatchEvent(keyboardEvent('keydown', { key: ' ', keyCode: 229, isComposing: true }))
  textarea.dispatchEvent(
    new CompositionEvent('compositionupdate', { data: `${syllable} `, bubbles: true })
  )
  setTextarea(textarea, `${committed}${syllable} `)
  textarea.dispatchEvent(
    new InputEvent('input', {
      data: `${syllable} `,
      inputType: 'insertCompositionText',
      bubbles: true
    })
  )
  textarea.dispatchEvent(
    new CompositionEvent('compositionend', { data: `${syllable} `, bubbles: true })
  )
}

/** A non-composing printable key whose glyph Chromium commits through `insertText`. */
function typePrintable(
  textarea: HTMLTextAreaElement,
  key: string,
  code: string,
  keyCode: number
): void {
  const keydown = keyboardEvent('keydown', { key, code, keyCode })
  textarea.dispatchEvent(keydown)
  // A keydown xterm already encoded is cancelled, so Chromium inserts nothing.
  if (!keydown.defaultPrevented) {
    const keypress = keyboardEvent('keypress', { key, code, keyCode })
    textarea.dispatchEvent(keypress)
    if (!keypress.defaultPrevented) {
      setTextarea(textarea, textarea.value + key)
      textarea.dispatchEvent(
        new InputEvent('input', { data: key, inputType: 'insertText', bubbles: true })
      )
    }
  }
  textarea.dispatchEvent(keyboardEvent('keyup', { key, code, keyCode }))
}

describe('Korean commit followed immediately by punctuation (41-재현-보고 cause A)', () => {
  let dispose: (() => void) | null = null

  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      measureText: () => ({ width: 10 })
    } as unknown as CanvasRenderingContext2D)
  })

  afterEach(() => {
    dispose?.()
    dispose = null
    vi.restoreAllMocks()
    document.body.replaceChildren()
  })

  it('keeps the committed syllable and space before a forwarded "." typed inside the commit timer', async () => {
    const wired = openWiredTerminal(KOREAN_FEATURES)
    dispose = wired.dispose
    const { emitted, textarea } = wired

    await composeSyllable(textarea, '', '파')
    textarea.dispatchEvent(new CompositionEvent('compositionend', { data: '파', bubbles: true }))
    await composeSyllable(textarea, '파', '일')

    // 41-재현-보고 §2-3: compositionend, then `.` keydown + insertText within 1ms.
    commitWithSpace(textarea, '파', '일')
    typePrintable(textarea, '.', 'Period', 190)
    await nextEventLoop()
    for (const [key, code, keyCode] of [
      ['/', 'Slash', 191],
      ['s', 'KeyS', 83],
      ['r', 'KeyR', 82],
      ['c', 'KeyC', 67]
    ] as const) {
      typePrintable(textarea, key, code, keyCode)
    }
    await nextEventLoop()

    expect(emitted.join('')).toBe('파일 ./src')
  })

  it('keeps order when several forwarded punctuation keys land inside the commit timer', async () => {
    const wired = openWiredTerminal(KOREAN_FEATURES)
    dispose = wired.dispose
    const { emitted, textarea } = wired

    await composeSyllable(textarea, '', '값')
    commitWithSpace(textarea, '', '값')
    typePrintable(textarea, '-', 'Minus', 189)
    typePrintable(textarea, '@', 'Digit2', 50)
    await nextEventLoop()
    await nextEventLoop()

    expect(emitted.join('')).toBe('값 -@')
  })

  it('still forwards punctuation directly (and clears the helper) when no commit is pending', async () => {
    const wired = openWiredTerminal(KOREAN_FEATURES)
    dispose = wired.dispose
    const { emitted, textarea } = wired

    await composeSyllable(textarea, '', '파')
    commitWithSpace(textarea, '', '파')
    await nextEventLoop()
    typePrintable(textarea, '.', 'Period', 190)

    expect(emitted.join('')).toBe('파 .')
    expect(textarea.value).toBe('')
  })

  it('keeps the space committed with the syllable when xterm finalizes on a plain keydown', async () => {
    // Digits are never claimed by the forwarder, so xterm's keydown finalizes the commit itself.
    const wired = openWiredTerminal(KOREAN_FEATURES)
    dispose = wired.dispose
    const { emitted, textarea } = wired

    await composeSyllable(textarea, '', '줄')
    commitWithSpace(textarea, '', '줄')
    typePrintable(textarea, '1', 'Digit1', 49)
    await nextEventLoop()
    await nextEventLoop()

    expect(emitted.join('')).toBe('줄 1')
  })

  it('keeps a forwarded "." when a plain key finalizes the commit right after it', async () => {
    const wired = openWiredTerminal(KOREAN_FEATURES)
    dispose = wired.dispose
    const { emitted, textarea } = wired

    await composeSyllable(textarea, '', '파')
    commitWithSpace(textarea, '', '파')
    typePrintable(textarea, '.', 'Period', 190)
    typePrintable(textarea, '1', 'Digit1', 49)
    await nextEventLoop()
    await nextEventLoop()

    expect(emitted.join('')).toBe('파 .1')
  })

  it('keeps an earlier pending commit when a blocked renderer replays a whole word at once', async () => {
    // Live s3ff run under output flood: every event of `파일 ./src` ran before any timer.
    const wired = openWiredTerminal(KOREAN_FEATURES)
    dispose = wired.dispose
    const { emitted, textarea } = wired

    startSyllable(textarea, '', '파')
    textarea.dispatchEvent(new CompositionEvent('compositionend', { data: '파', bubbles: true }))
    startSyllable(textarea, '파', '일')
    commitWithSpace(textarea, '파', '일')
    typePrintable(textarea, '.', 'Period', 190)
    typePrintable(textarea, '1', 'Digit1', 49)
    await nextEventLoop()
    await nextEventLoop()

    expect(emitted.join('')).toBe('파일 .1')
  })

  it('does not resend an earlier commit when a plain keydown lands during the next composition', async () => {
    const wired = openWiredTerminal(KOREAN_FEATURES)
    dispose = wired.dispose
    const { emitted, textarea } = wired

    startSyllable(textarea, '', '파')
    textarea.dispatchEvent(new CompositionEvent('compositionend', { data: '파', bubbles: true }))
    startSyllable(textarea, '파', '일')
    // The earlier commit's timer has already sent `파`; the keydown must not send it again.
    await nextEventLoop()
    textarea.dispatchEvent(keyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13 }))
    await nextEventLoop()

    expect(emitted.join('')).toBe('파일\r')
  })
})
