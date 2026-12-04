import type { QueryClient } from '@tanstack/react-query'
import {
  chatKeys,
  clearPendingTask,
  patchMessage,
  upsertMessage,
} from '@/hooks/use-chat'
import { useChatStore } from '@/stores/chat-store'
import { useChatRunStore } from '@/stores/chat-run-store'
import type {
  ChatMessage,
  ChatMessageKind,
  ChatQuickAction,
  ChatSession,
  TaskMessagePayload,
} from '@/api/types'
import type { WSMessage } from './ws-client'

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function readString(
  record: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = record[key]
  return typeof value === 'string' ? value : undefined
}

function readNumber(
  record: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = record[key]
  return typeof value === 'number' ? value : undefined
}

function readQuickActions(
  record: Record<string, unknown>,
): ChatQuickAction[] | undefined {
  const value = record.quick_actions
  return Array.isArray(value) ? (value as ChatQuickAction[]) : undefined
}

const MESSAGE_KINDS: ReadonlySet<string> = new Set<ChatMessageKind>([
  'message',
  'no_response',
  'onboarding_kickoff',
  'onboarding_opening',
  'wakeup',
])

function readMessageKind(
  record: Record<string, unknown>,
): ChatMessageKind | undefined {
  const value = record.message_kind
  return typeof value === 'string' && MESSAGE_KINDS.has(value)
    ? (value as ChatMessageKind)
    : undefined
}

function invalidateSessions(
  queryClient: QueryClient,
  slug: string | null,
): void {
  queryClient.invalidateQueries({ queryKey: chatKeys.sessions(slug) })
  queryClient.invalidateQueries({ queryKey: chatKeys.unreadCount(slug) })
}

function invalidatePendingTasks(
  queryClient: QueryClient,
  slug: string | null,
): void {
  queryClient.invalidateQueries({
    queryKey: ['chat', slug, 'session'],
    predicate: (query) =>
      query.queryKey[query.queryKey.length - 1] === 'pending-task',
  })
}

function patchSessionUnread(
  queryClient: QueryClient,
  slug: string | null,
  sessionId: string,
): void {
  queryClient.setQueryData<ChatSession[]>(chatKeys.sessions(slug), (old) =>
    old?.map((session) =>
      session.id === sessionId
        ? { ...session, has_unread: false, unread_count: 0 }
        : session,
    ),
  )
  queryClient.setQueryData<ChatSession>(
    chatKeys.session(slug, sessionId),
    (old) => (old ? { ...old, has_unread: false, unread_count: 0 } : old),
  )
}

/**
 * Routes a realtime `chat:*` / `task:*` event into the React Query caches.
 *
 * Returns true when the event was consumed (the caller should stop routing),
 * false when the bridge should keep dispatching it to the issue/inbox
 * handlers. `task:*` events other than `task:message` still invalidate the
 * chat pending-task queries but are not consumed, because the same event also
 * drives issue detail refreshes.
 */
export function applyChatEvent(
  queryClient: QueryClient,
  slug: string | null,
  message: WSMessage,
): boolean {
  const { type } = message
  const payload = asRecord(message.payload)

  if (type === 'task:message') {
    const sessionId = payload ? readString(payload, 'chat_session_id') : undefined
    const taskId = payload ? readString(payload, 'task_id') : undefined
    if (payload && sessionId && taskId) {
      useChatRunStore
        .getState()
        .pushRunMessage(taskId, payload as unknown as TaskMessagePayload)
      return true
    }
    invalidatePendingTasks(queryClient, slug)
    return false
  }

  if (type.startsWith('task:')) {
    // Progress ticks are high-frequency; the pending-task query polls on its
    // own while a turn is running.
    if (type !== 'task:progress') invalidatePendingTasks(queryClient, slug)
    return false
  }

  if (!type.startsWith('chat:')) return false

  switch (type) {
    case 'chat:message': {
      if (!payload) return true
      const sessionId = readString(payload, 'chat_session_id')
      const messageId = readString(payload, 'message_id')
      if (!sessionId || !messageId) return true

      // Only patch an already-cached transcript: an unseen session is loaded
      // fresh when it is opened, so there is nothing to merge into yet.
      if (queryClient.getQueryData(chatKeys.messages(slug, sessionId)) !== undefined) {
        const role = payload.role === 'user' ? 'user' : 'assistant'
        const next: ChatMessage = {
          id: messageId,
          chat_session_id: sessionId,
          role,
          content: readString(payload, 'content') ?? '',
          task_id: readString(payload, 'task_id') ?? null,
          created_at: readString(payload, 'created_at') ?? new Date().toISOString(),
        }
        upsertMessage(queryClient, slug, sessionId, next)
      }
      invalidateSessions(queryClient, slug)
      return true
    }

    case 'chat:done': {
      if (!payload) return true
      const sessionId = readString(payload, 'chat_session_id')
      if (!sessionId) return true
      const messageId = readString(payload, 'message_id')
      const content = readString(payload, 'content')

      if (messageId && content !== undefined) {
        const quickActions = readQuickActions(payload)
        const assistant: ChatMessage = {
          id: messageId,
          chat_session_id: sessionId,
          role: 'assistant',
          content,
          task_id: readString(payload, 'task_id') ?? null,
          created_at: readString(payload, 'created_at') ?? new Date().toISOString(),
          elapsed_ms: readNumber(payload, 'elapsed_ms') ?? null,
          message_kind: readMessageKind(payload) ?? 'message',
          ...(quickActions !== undefined ? { quick_actions: quickActions } : {}),
        }
        upsertMessage(queryClient, slug, sessionId, assistant)
      } else {
        // Older servers omit the persisted row; refetch the transcript.
        queryClient.invalidateQueries({
          queryKey: chatKeys.messages(slug, sessionId),
        })
      }

      clearPendingTask(queryClient, slug, sessionId)
      invalidateSessions(queryClient, slug)
      return true
    }

    case 'chat:quick_actions': {
      if (!payload) return true
      const sessionId = readString(payload, 'chat_session_id')
      const messageId = readString(payload, 'message_id')
      if (!sessionId || !messageId) return true
      patchMessage(queryClient, slug, sessionId, messageId, {
        quick_actions: readQuickActions(payload) ?? [],
      })
      return true
    }

    case 'chat:session_read': {
      if (payload) {
        const sessionId = readString(payload, 'chat_session_id')
        if (sessionId) patchSessionUnread(queryClient, slug, sessionId)
      }
      invalidateSessions(queryClient, slug)
      return true
    }

    case 'chat:session_deleted': {
      if (payload) {
        const sessionId = readString(payload, 'chat_session_id')
        if (sessionId) {
          queryClient.removeQueries({ queryKey: chatKeys.session(slug, sessionId) })
          queryClient.removeQueries({ queryKey: chatKeys.messages(slug, sessionId) })
          queryClient.removeQueries({
            queryKey: chatKeys.pendingTask(slug, sessionId),
          })
          queryClient.setQueryData<ChatSession[]>(
            chatKeys.sessions(slug),
            (old) => old?.filter((session) => session.id !== sessionId),
          )
          if (useChatStore.getState().activeSessionId === sessionId) {
            useChatStore.getState().setActiveSession(null)
          }
        }
      }
      invalidateSessions(queryClient, slug)
      return true
    }

    case 'chat:session_created':
    case 'chat:session_updated':
    case 'chat:wakeup_changed':
    case 'chat:cancel_finalized': {
      invalidateSessions(queryClient, slug)
      return true
    }

    default:
      return false
  }
}
