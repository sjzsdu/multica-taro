import { useMemo } from 'react'
import { Text, View } from '@tarojs/components'
import type { ChatMessage } from '@/api/types'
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
  /** Disables the follow-up pills while a reply is in flight. */
  quickActionsDisabled?: boolean
  onPickQuickAction?: (prompt: string) => void | Promise<unknown>
}

/** One turn in a chat session: user bubble on the right, assistant on the left. */
export function ChatMessageBubble({
  message,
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

  return (
    <View className={`chat-message-bubble chat-message-bubble--${message.role}`}>
      {content || attachments.length > 0 ? (
        <View
          className={`chat-message-bubble__bubble ${failureReason ? 'is-failed' : ''}`}
        >
          {isAssistant ? (
            content ? (
              <MarkdownBody blocks={blocks} withAnchors={false} compact />
            ) : null
          ) : (
            <Text className='chat-message-bubble__text'>
              {formatUserContent(content)}
            </Text>
          )}
          {attachments.length > 0 ? (
            <ChatAttachmentGrid attachments={attachments} />
          ) : null}
        </View>
      ) : null}

      {failureReason ? (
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
      ) : null}

      {quickActions.length > 0 ? (
        <View className='chat-message-bubble__quick-actions'>
          <ChatQuickActions
            actions={quickActions}
            disabled={quickActionsDisabled}
            onPick={handlePick}
          />
        </View>
      ) : null}
    </View>
  )
}
