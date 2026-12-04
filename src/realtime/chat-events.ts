import type { QueryClient } from '@tanstack/react-query'
import {
  CHAT_TEMP_TASK_PREFIX,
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
  ChatPendingTask,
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
 * True when this client already holds the live transcript of `taskId`.
 *
 * `task:message` is a workspace-wide firehose: every client receives every
 * run in the workspace, but only the turn the user is watching is worth
 * caching (MUL-6396). Two signals count as "held":
 *
 *   - frames already landed in the run store, and
 *   - the session's pending-task cache names this task (the chat page registers
 *     the query when a session opens, before its run starts streaming).
 *
 * Frames for a task we do not hold are dropped: the rows are persisted before
 * they are broadcast, so the next open fetches the whole timeline.
 */
function isChatRunHeld(
  queryClient: QueryClient,
  slug: string | null,
  taskId: string,
): boolean {
  if (useChatRunStore.getState().runs[taskId] !== undefined) return true
  return (
    queryClient.getQueryCache().findAll({
      queryKey: ['chat', slug, 'session'],
      predicate: (query) =>
        query.queryKey[query.queryKey.length - 1] === 'pending-task' &&
        (query.state.data as ChatPendingTask | undefined)?.task_id === taskId,
    }).length > 0
  )
}

/**
 * True while this client is waiting for a send response, i.e. a pending task
 * still carries the optimistic `temp-*` id instead of the real task id. Chat
 * frames that arrive inside this window cannot be matched to a run yet, so they
 * are buffered instead of dropped.
 */
function isChatSendInFlight(
  queryClient: QueryClient,
  slug: string | null,
): boolean {
  return (
    queryClient.getQueryCache().findAll({
      queryKey: ['chat', slug, 'session'],
      predicate: (query) => {
        if (query.queryKey[query.queryKey.length - 1] !== 'pending-task') {
          return false
        }
        const taskId = (query.state.data as ChatPendingTask | undefined)?.task_id
        return typeof taskId === 'string' && taskId.startsWith(CHAT_TEMP_TASK_PREFIX)
      },
    }).length > 0
  )
}

/**
 * Routes a realtime `chat:*` / `task:*` event into the React Query caches.
 *
 * Returns true when the event was consumed (the caller should stop routing),
 * false when the bridge should keep dispatching it to the issue/inbox
 * handlers. Chat lifecycle `task:*` events (they carry `chat_session_id`) are
 * consumed after invalidating the chat pending-task queries; only issue runs
 * fall through, because the same event also drives issue detail refreshes.
 */
export function applyChatEvent(
  queryClient: QueryClient,
  slug: string | null,
  message: WSMessage,
): boolean {
  const { type } = message
  const payload = asRecord(message.payload)

  if (type === 'task:message') {
    // The event envelope carries the chat session, the payload never does:
    // `TaskMessagePayload` has only task_id / issue_id (protocol/messages.go).
    const taskId = payload ? readString(payload, 'task_id') : undefined
    const issueId = payload ? readString(payload, 'issue_id') : undefined
    if (payload && taskId && isChatRunHeld(queryClient, slug, taskId)) {
      useChatRunStore
        .getState()
        .pushRunMessage(taskId, payload as unknown as TaskMessagePayload)
      // Consumed: a chat frame must never invalidate the issue caches.
      return true
    }
    // A run with no issue id is a chat run this client is not watching. When the
    // send response is still in flight its task id is not registered yet, so
    // hold the first frames instead of losing them.
    if (!issueId) {
      if (payload && taskId && isChatSendInFlight(queryClient, slug)) {
        useChatRunStore
          .getState()
          .bufferRunMessage(taskId, payload as unknown as TaskMessagePayload)
      }
      return true
    }
    // An issue run's streamed frames are high-frequency; the issue detail is
    // refreshed by the lifecycle events below, not per frame.
    return false
  }

  if (type.startsWith('task:')) {
    // Progress ticks are high-frequency; the pending-task query polls on its
    // own while a turn is running.
    if (type !== 'task:progress') invalidatePendingTasks(queryClient, slug)
    // Chat lifecycle events (task:queued / dispatched / completed …) carry
    // chat_session_id and no issue_id. Consume them so the bridge's generic
    // task:* branch cannot invalidate the issue list for a chat turn.
    if (payload && readString(payload, 'chat_session_id')) return true
    return false
  }

  if (!type.startsWith('chat:')) return false

  switch (type) {
    case 'chat:message': {
      if (!payload) return true
      const sessionId = readString(payload, 'chat_session_id')
      const messageId = readString(payload, 'message_id')
      if (!sessionId || !messageId) return true

      // Only merge into an already-cached transcript: an unseen session is
      // loaded fresh when it is opened, so there is nothing to write into yet.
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
        // Merge, never overwrite: this echo has no `attachments`.
        upsertMessage(queryClient, slug, sessionId, next)
      }
      // The echo is thin, so a refetch is what fills in attachments / elapsed
      // time and reconciles anything this client did not send itself.
      queryClient.invalidateQueries({ queryKey: chatKeys.messages(slug, sessionId) })
      invalidateSessions(queryClient, slug)
      return true
    }

    case 'chat:done': {
      if (!payload) return true
      const sessionId = readString(payload, 'chat_session_id')
      if (!sessionId) return true
      const taskId = readString(payload, 'task_id')
      const messageId = readString(payload, 'message_id')
      const content = readString(payload, 'content')
      const cached =
        queryClient.getQueryData(chatKeys.messages(slug, sessionId)) !== undefined

      if (cached && messageId && content !== undefined) {
        const quickActions = readQuickActions(payload)
        const assistant: ChatMessage = {
          id: messageId,
          chat_session_id: sessionId,
          role: 'assistant',
          content,
          task_id: taskId ?? null,
          created_at: readString(payload, 'created_at') ?? new Date().toISOString(),
          elapsed_ms: readNumber(payload, 'elapsed_ms') ?? null,
          message_kind: readMessageKind(payload) ?? 'message',
          ...(quickActions !== undefined ? { quick_actions: quickActions } : {}),
        }
        upsertMessage(queryClient, slug, sessionId, assistant)
      } else {
        // Either the transcript was never fetched here or an older server
        // omitted the persisted row. Never seed a one-message page — with
        // `staleTime: Infinity` that stub would masquerade as the whole
        // history and lose attachments plus pagination.
        queryClient.invalidateQueries({
          queryKey: chatKeys.messages(slug, sessionId),
        })
      }

      // The run's frames stay in the store so the chat page can collapse the
      // finished transcript instead of dropping the whole block; the page
      // clears that entry when the next turn starts (`clearRun`). A very early
      // `chat:done` also adopts frames still waiting on the send response.
      if (taskId) useChatRunStore.getState().claimBufferedRun(taskId)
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
