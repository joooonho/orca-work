// Shapes recorded from Claude Code 2.1.348 transcripts (56, 59 §1.1).
export function hookContextLine(args: {
  content: string
  hookEvent?: string
  toolUseId?: string
  timestamp?: string
}): string {
  const hookEvent = args.hookEvent ?? 'PostToolUse'
  return JSON.stringify({
    type: 'attachment',
    timestamp: args.timestamp ?? new Date().toISOString(),
    attachment: {
      type: 'hook_additional_context',
      content: [args.content],
      hookName: hookEvent === 'PostToolUse' ? 'PostToolUse:Bash' : hookEvent,
      toolUseID: args.toolUseId ?? 'toolu_01',
      hookEvent
    }
  })
}

export function hookCancelledLine(args: {
  hookEvent?: string
  toolUseId?: string
  timestamp?: string
}): string {
  const hookEvent = args.hookEvent ?? 'PostToolUse'
  return JSON.stringify({
    type: 'attachment',
    timestamp: args.timestamp ?? new Date().toISOString(),
    attachment: {
      type: 'hook_cancelled',
      hookName: `${hookEvent}:Bash`,
      toolUseID: args.toolUseId ?? 'toolu_01',
      hookEvent,
      durationMs: 11_223,
      timedOut: true,
      timeoutMs: 10_000
    }
  })
}

export function toolOutputLine(text: string): string {
  return JSON.stringify({
    type: 'user',
    timestamp: new Date().toISOString(),
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'toolu_02', content: text }]
    }
  })
}
