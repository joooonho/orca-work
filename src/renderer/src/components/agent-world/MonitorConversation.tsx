import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown } from 'lucide-react'
import CommentMarkdown from '@/components/sidebar/CommentMarkdown'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { NativeChatToolRun } from '../native-chat/NativeChatToolRun'
import {
  isNearBottom,
  shouldShowJumpToLatest,
  type ScrollGeometry
} from '../native-chat/native-chat-autoscroll'
import type { ConversationItem } from './agent-transcript'
import type { TranscriptSource } from './useAgentTranscript'

function geometryOf(el: HTMLElement): ScrollGeometry {
  return { scrollTop: el.scrollTop, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }
}

function clock(at: number | null): string {
  return at === null
    ? ''
    : new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function Bubble({ item, name }: { item: ConversationItem; name: string }): React.JSX.Element {
  const mine = item.side === 'user'
  return (
    <div className={cn('flex flex-col gap-1', mine ? 'items-end' : 'items-start')}>
      <span className="px-1 text-[10px] text-white/45">
        {[mine ? translate('agentWorld.monitor.you', 'You') : name, clock(item.timestamp)]
          .filter(Boolean)
          .join(' · ')}
      </span>
      <div
        className={cn(
          'max-w-[85%] rounded-2xl px-3 py-2 text-[13px] leading-relaxed',
          mine
            ? 'rounded-br-sm bg-sky-600/90 text-white'
            : 'rounded-bl-sm border border-white/10 bg-white/[0.06] text-white/90'
        )}
      >
        {item.markdown ? (
          <CommentMarkdown content={item.markdown} variant="document" className="text-[13px]" />
        ) : null}
        {item.tools.length > 0 ? (
          <NativeChatToolRun blocks={item.tools} expandSignal={false} />
        ) : null}
      </div>
    </div>
  )
}

/** Messenger-style session transcript with stick-to-bottom and a jump-to-latest pill. */
export function MonitorConversation({
  items,
  source,
  loading,
  name
}: {
  items: ConversationItem[]
  source: TranscriptSource
  loading: boolean
  name: string
}): React.JSX.Element {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(true)
  const [showJump, setShowJump] = useState(false)

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && stuck) {
      el.scrollTop = el.scrollHeight
    }
  }, [items, stuck])

  const onScroll = (): void => {
    const el = scrollRef.current
    if (!el) {
      return
    }
    const geometry = geometryOf(el)
    const near = isNearBottom(geometry)
    setStuck(near)
    setShowJump(shouldShowJumpToLatest(near, geometry))
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {source !== 'transcript' ? (
        <div className="border-b border-white/10 px-4 py-1.5 text-[11px] text-white/50">
          {source === 'demo'
            ? translate('agentWorld.monitor.demoTranscript', 'Demo agent: a made-up session.')
            : translate(
                'agentWorld.monitor.fallbackTranscript',
                'No session transcript yet: showing the last prompt and reply.'
              )}
        </div>
      ) : null}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto scrollbar-sleek px-4 py-3"
      >
        {items.length === 0 ? (
          <span className="m-auto text-[12px] text-white/50">
            {loading
              ? translate('agentWorld.monitor.loading', 'Loading the conversation…')
              : translate('agentWorld.monitor.empty', 'No messages yet.')}
          </span>
        ) : (
          items.map((item) => <Bubble key={item.id} item={item} name={name} />)
        )}
      </div>
      {showJump ? (
        <Button
          size="xs"
          variant="secondary"
          className="absolute bottom-3 left-1/2 -translate-x-1/2 shadow-lg"
          onClick={() => {
            const el = scrollRef.current
            el?.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
            setStuck(true)
            setShowJump(false)
          }}
        >
          <ArrowDown />
          {translate('agentWorld.monitor.jumpLatest', 'Jump to latest')}
        </Button>
      ) : null}
    </div>
  )
}
