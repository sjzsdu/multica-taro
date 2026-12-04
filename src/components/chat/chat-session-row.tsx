import { Text, View } from '@tarojs/components'
import type { ITouchEvent } from '@tarojs/components'
import type { ChatSession } from '@/api/types'
import { Avatar, Badge } from '@/components/ui'
import { useAgents } from '@/hooks/use-api'
import { FAILURE_REASON_LABELS, chatSessionTitle } from '@/utils/chat-format'
import './chat-session-row.scss'

/** Zero-padded component of `HH:mm` / `MM-DD`. */
function pad(value: number): string {
  return value < 10 ? `0${value}` : `${value}`
}

/** List timestamp: `HH:mm` for today, `MM-DD` for anything older. */
function sessionTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const today =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  if (today) return `${pad(date.getHours())}:${pad(date.getMinutes())}`
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** One-line preview of the last message; markdown noise collapsed. */
function sessionPreview(session: ChatSession): string {
  const last = session.last_message
  if (!last) return ''
  if (last.failure_reason) return FAILURE_REASON_LABELS.default
  return last.content.replace(/\s+/g, ' ').replace(/[#>*`~]/g, '').trim()
}

export interface ChatSessionRowProps {
  session: ChatSession
  /** Highlights the row that the chat page is currently showing. */
  active?: boolean
  onSelect: () => void
  /** Opens the caller's row action sheet (rename / pin / archive / delete). */
  onMore: () => void
}

/**
 * Session row for the chat list: agent avatar, title, last-message preview,
 * timestamp, unread dot, pinned marker and a trailing "⋯" that hands the row
 * menu over to the caller.
 */
export function ChatSessionRow({
  session,
  active = false,
  onSelect,
  onMore,
}: ChatSessionRowProps) {
  const agents = useAgents()
  const agent = (agents.data ?? []).find((item) => item.id === session.agent_id)
  const title = chatSessionTitle(session.title)
  const preview = sessionPreview(session)
  const failed = Boolean(session.last_message?.failure_reason)
  const time = sessionTime(session.last_message?.created_at || session.updated_at)

  const handleMore = (event: ITouchEvent) => {
    event.stopPropagation()
    onMore()
  }

  return (
    <View
      className={`chat-session-row ${active ? 'is-active' : ''}`}
      onClick={onSelect}
    >
      <Avatar src={agent?.avatar_url} name={agent?.name || title} size='md' />

      <View className='chat-session-row__body'>
        <View className='chat-session-row__heading'>
          {session.pinned ? (
            <Text className='chat-session-row__pin'>置顶</Text>
          ) : null}
          <Text className={`chat-session-row__title ${session.has_unread ? 'is-unread' : ''}`}>
            {title}
          </Text>
        </View>
        <Text
          className={`chat-session-row__preview ${failed ? 'is-failed' : ''}`}
        >
          {preview}
        </Text>
      </View>

      <View className='chat-session-row__side'>
        <Text className='chat-session-row__time'>{time}</Text>
        {session.has_unread ? <Badge dot /> : null}
      </View>

      <Text className='chat-session-row__more' onClick={handleMore}>
        ⋯
      </Text>
    </View>
  )
}
