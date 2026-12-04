import { useMemo } from 'react'
import { Text, View } from '@tarojs/components'
import type { ChatMessage } from '@/api/types'
import { Avatar } from '@/components/ui'
import { MarkdownBody } from '@/components/markdown'
import { parseMarkdown } from '@/utils/markdown'
import {
  failureReasonLabel,
  formatElapsedMs,
  formatUserContent,
} from '@/utils/chat-format'
import { ChatQuickActions } from './chat-quick-actions'
import { ChatAttachmentGrid } from './chat-attachment-grid'
import './chat-message-bubble.scss'

export interface ChatMessageBubbleProps {
  message: ChatMessage
  /** Assistant identity drawn beside a full-width reply. */
  agentName?: string
  agentAvatarUrl?: string | null
  /** Disables the follow-up pills while a reply is in flight. */
  quickActionsDisabled?: boolean
  onPickQuickAction?: (prompt: string) => void | Promise<unknown>
}

/**
 * One turn in a chat session. Assistant replies span the column (avatar on the
 * left, full-width body) so long Markdown is not squeezed into a narrow bubble;
 * user turns keep the solid bubble on the right to separate the two voices.
 */
export function ChatMessageBubble({
  message,
  agentName,
  agentAvatarUrl,
  quickActionsDisabled = false,
  onPickQuickAction,
}: ChatMessageBubbleProps) {
  const isAssistant = message.role === 'assistant'
  const content = message.content ?? ''
  const blocks = useMemo(
    () => (isAssistant && content ? parseMarkdown(content).blocks : []),
    [isAssistant, content],
  )

  // Wakeup / onboarding turns are internal inputs, never rendered in the thread.
  if (message.message_kind === 'wakeup' || message.message_kind === 'onboarding_kickoff') {
    return null
  }

  const failureReason = message.failure_reason?.trim() || ''
  const elapsedMs = typeof message.elapsed_ms === 'number' ? message.elapsed_ms : null
  const attachments = message.attachments ?? []
  const quickActions = message.quick_actions ?? []
  const handlePick = onPickQuickAction ?? (() => undefined)
  const hasBody = Boolean(content) || attachments.length > 0

  const body = (
    <>
      {isAssistant ? (
        content ? (
          <MarkdownBody blocks={blocks} withAnchors={false} compact />
        ) : null
      ) : content ? (
        <Text className='chat-message-bubble__text'>
          {formatUserContent(content)}
        </Text>
      ) : null}
      {attachments.length > 0 ? (
        <ChatAttachmentGrid attachments={attachments} />
      ) : null}
    </>
  )

  const meta = failureReason ? (
    <View className='chat-message-bubble__meta chat-message-bubble__meta--failed'>
      <Text className='chat-message-bubble__failure'>
        {failureReasonLabel(failureReason)}
      </Text>
      {elapsedMs !== null ? (
        <Text className='chat-message-bubble__elapsed'>
          失败耗时 {formatElapsedMs(elapsedMs)}
        </Text>
      ) : null}
    </View>
  ) : isAssistant && elapsedMs !== null ? (
    <View className='chat-message-bubble__meta'>
      <Text className='chat-message-bubble__elapsed'>
        回复耗时 {formatElapsedMs(elapsedMs)}
      </Text>
    </View>
  ) : null

  const actions =
    quickActions.length > 0 ? (
      <View className='chat-message-bubble__quick-actions'>
        <ChatQuickActions
          actions={quickActions}
          disabled={quickActionsDisabled}
          onPick={handlePick}
        />
      </View>
    ) : null

  if (isAssistant) {
    return (
      <View className='chat-message-bubble chat-message-bubble--assistant'>
        <View className='chat-message-bubble__row'>
          <Avatar src={agentAvatarUrl} name={agentName} size='sm' />
          <View className='chat-message-bubble__content'>
            {hasBody ? (
              <View
                className={`chat-message-bubble__bubble chat-message-bubble__bubble--wide ${
                  failureReason ? 'is-failed' : ''
                }`}
              >
                {body}
              </View>
            ) : null}
            {meta}
            {actions}
          </View>
        </View>
      </View>
    )
  }

  return (
    <View className='chat-message-bubble chat-message-bubble--user'>
      {hasBody ? (
        <View
          className={`chat-message-bubble__bubble ${failureReason ? 'is-failed' : ''}`}
        >
          {body}
        </View>
      ) : null}
      {meta}
      {actions}
    </View>
  )
}
