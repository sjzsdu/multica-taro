import { useEffect, useRef } from 'react'
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query'
import Taro from '@tarojs/taro'
import * as chatApi from '@/api/endpoints/chat'
import { USE_MOCK } from '@/api/mock'
import type {
  ChatMessage,
  ChatMessagesPage,
  ChatPendingTask,
  ChatSession,
  SendChatMessageResponse,
} from '@/api/types'
import { errorMessage } from '@/api/client'
import { useWorkspaceStore } from '@/stores/workspace-store'

/** Workspace-scoped chat query keys. */
export const chatKeys = {
  sessions: (slug: string | null) => ['chat', slug, 'sessions'] as const,
  session: (slug: string | null, id: string) => ['chat', slug, 'session', id] as const,
  messages: (slug: string | null, id: string) =>
    ['chat', slug, 'session', id, 'messages'] as const,
  pendingTask: (slug: string | null, id: string) =>
    ['chat', slug, 'session', id, 'pending-task'] as const,
  unreadCount: (slug: string | null) => ['chat', slug, 'unread-count'] as const,
}

export interface ChatMessageCursor {
  created_at: string
  id: string
}

type ChatMessagePages = InfiniteData<ChatMessagesPage, ChatMessageCursor | null>

function useSlug(): string | null {
  return useWorkspaceStore((state) => state.currentSlug)
}

function sortSessions(sessions: ChatSession[]): ChatSession[] {
  return [...sessions].sort((a, b) => {
    const pinned = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
    if (pinned !== 0) return pinned
    const aTime = a.last_message?.created_at || a.updated_at
    const bTime = b.last_message?.created_at || b.updated_at
    return bTime.localeCompare(aTime)
  })
}

export function useChatSessions() {
  const slug = useSlug()
  return useQuery<ChatSession[]>({
    queryKey: chatKeys.sessions(slug),
    queryFn: () => chatApi.listChatSessions('all'),
    enabled: Boolean(slug),
    staleTime: 15_000,
    select: sortSessions,
  })
}

export function useChatSession(sessionId: string) {
  const slug = useSlug()
  return useQuery<ChatSession>({
    queryKey: chatKeys.session(slug, sessionId),
    queryFn: () => chatApi.getChatSession(sessionId),
    enabled: Boolean(slug && sessionId),
    staleTime: 15_000,
  })
}

export function useChatMessages(sessionId: string) {
  const slug = useSlug()
  return useInfiniteQuery<
    ChatMessagesPage,
    Error,
    ChatMessagePages,
    ReturnType<typeof chatKeys.messages>,
    ChatMessageCursor | null
  >({
    queryKey: chatKeys.messages(slug, sessionId),
    queryFn: ({ pageParam }) =>
      chatApi.listChatMessagesPage(sessionId, { before: pageParam, limit: 50 }),
    initialPageParam: null,
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    enabled: Boolean(slug && sessionId),
    staleTime: Infinity,
  })
}

export function useChatPendingTask(sessionId: string) {
  const slug = useSlug()
  const queryClient = useQueryClient()
  const query = useQuery<ChatPendingTask>({
    queryKey: chatKeys.pendingTask(slug, sessionId),
    queryFn: () => chatApi.getPendingChatTask(sessionId),
    enabled: Boolean(slug && sessionId),
    // The mock backend appends its canned reply on a 3s timer and emits no
    // realtime event, so poll faster there. Live servers push `chat:done`;
    // the slower poll is only a safety net.
    refetchInterval: (query) =>
      query.state.data?.task_id ? (USE_MOCK ? 500 : 5000) : false,
  })

  // A running → idle transition means the turn finished and a reply was
  // persisted. Refresh the transcript and list here so the reply shows up even
  // when no `chat:done` event arrives (mock mode, or a socket that just
  // reconnected). Scoped to the same session so switching sessions never
  // triggers a stray refetch.
  const previousRef = useRef<{ sessionId: string; taskId: string | null }>({
    sessionId,
    taskId: null,
  })
  useEffect(() => {
    const taskId = query.data?.task_id ?? null
    const previous = previousRef.current
    previousRef.current = { sessionId, taskId }
    if (previous.sessionId !== sessionId || !previous.taskId || taskId) return
    void queryClient.invalidateQueries({ queryKey: chatKeys.messages(slug, sessionId) })
    void queryClient.invalidateQueries({ queryKey: chatKeys.sessions(slug) })
    void queryClient.invalidateQueries({ queryKey: chatKeys.unreadCount(slug) })
  }, [query.data?.task_id, queryClient, slug, sessionId])

  return query
}

export function useChatUnreadCount() {
  const slug = useSlug()
  return useQuery<number>({
    queryKey: chatKeys.unreadCount(slug),
    queryFn: async () => {
      const sessions = await chatApi.listChatSessions('all')
      return sessions.filter(
        (session) => session.status !== 'archived' && session.has_unread,
      ).length
    },
    enabled: Boolean(slug),
    staleTime: 15_000,
  })
}

/* ------------------------------------------------------------------ */
/* Cache helpers (shared with realtime wiring)                         */
/* ------------------------------------------------------------------ */

function emptyPage(message: ChatMessage): ChatMessagesPage {
  return { messages: [message], limit: 50, has_more: false, next_cursor: null }
}

function updateMessagePages(
  queryClient: QueryClient,
  slug: string | null,
  sessionId: string,
  updater: (pages: ChatMessagesPage[]) => ChatMessagesPage[],
): void {
  queryClient.setQueryData<ChatMessagePages>(
    chatKeys.messages(slug, sessionId),
    (old) => {
      if (!old) return old
      const pages = updater(old.pages)
      if (pages === old.pages) return old
      return { ...old, pages }
    },
  )
}

/** Add a message to the newest page (API pages are newest first). */
export function appendMessage(
  queryClient: QueryClient,
  slug: string | null,
  sessionId: string,
  message: ChatMessage,
): void {
  queryClient.setQueryData<ChatMessagePages>(
    chatKeys.messages(slug, sessionId),
    (old) => {
      if (!old) {
        return { pages: [emptyPage(message)], pageParams: [null] }
      }
      if (old.pages.some((page) => page.messages.some((item) => item.id === message.id))) {
        return old
      }
      return {
        ...old,
        pages: old.pages.map((page, index) =>
          index === 0 ? { ...page, messages: [message, ...page.messages] } : page,
        ),
      }
    },
  )
}

/** Replace a message by id, or append it when it is not cached yet. */
export function upsertMessage(
  queryClient: QueryClient,
  slug: string | null,
  sessionId: string,
  message: ChatMessage,
): void {
  let found = false
  updateMessagePages(queryClient, slug, sessionId, (pages) =>
    pages.map((page) => {
      const index = page.messages.findIndex((item) => item.id === message.id)
      if (index === -1) return page
      found = true
      const messages = [...page.messages]
      messages[index] = message
      return { ...page, messages }
    }),
  )
  if (!found) appendMessage(queryClient, slug, sessionId, message)
}

/** Merge a partial update into a cached message. */
export function patchMessage(
  queryClient: QueryClient,
  slug: string | null,
  sessionId: string,
  messageId: string,
  patch: Partial<ChatMessage>,
): void {
  updateMessagePages(queryClient, slug, sessionId, (pages) =>
    pages.map((page) => {
      const index = page.messages.findIndex((item) => item.id === messageId)
      if (index === -1) return page
      const messages = [...page.messages]
      messages[index] = { ...messages[index], ...patch }
      return { ...page, messages }
    }),
  )
}

export function removeMessage(
  queryClient: QueryClient,
  slug: string | null,
  sessionId: string,
  messageId: string,
): void {
  updateMessagePages(queryClient, slug, sessionId, (pages) =>
    pages.map((page) =>
      page.messages.some((item) => item.id === messageId)
        ? { ...page, messages: page.messages.filter((item) => item.id !== messageId) }
        : page,
    ),
  )
}

export function setPendingTask(
  queryClient: QueryClient,
  slug: string | null,
  sessionId: string,
  pendingTask: ChatPendingTask,
): void {
  queryClient.setQueryData(chatKeys.pendingTask(slug, sessionId), pendingTask)
}

export function clearPendingTask(
  queryClient: QueryClient,
  slug: string | null,
  sessionId: string,
): void {
  queryClient.setQueryData<ChatPendingTask>(chatKeys.pendingTask(slug, sessionId), {})
}

/* ------------------------------------------------------------------ */
/* Mutations                                                           */
/* ------------------------------------------------------------------ */

export function useCreateChatSession() {
  const queryClient = useQueryClient()
  const slug = useSlug()
  return useMutation<
    ChatSession,
    Error,
    { agent_id: string; title?: string; project_id?: string }
  >({
    mutationFn: (data) => chatApi.createChatSession(data),
    onSuccess: (session) => {
      queryClient.setQueryData(chatKeys.session(slug, session.id), session)
      void queryClient.invalidateQueries({ queryKey: chatKeys.sessions(slug) })
    },
  })
}

export interface SendChatMessageVariables {
  sessionId: string
  content: string
  attachmentIds?: string[]
  /** Used only for the optimistic bubble. */
  attachments?: ChatMessage['attachments']
}

interface SendChatMessageContext {
  tempId: string
  previousMessages?: ChatMessagePages
  previousPending?: ChatPendingTask
}

export function useSendChatMessage() {
  const queryClient = useQueryClient()
  const slug = useSlug()
  return useMutation<
    SendChatMessageResponse,
    Error,
    SendChatMessageVariables,
    SendChatMessageContext
  >({
    mutationFn: ({ sessionId, content, attachmentIds }) =>
      chatApi.sendChatMessage(sessionId, { content, attachment_ids: attachmentIds }),
    onMutate: async ({ sessionId, content, attachments }) => {
      await queryClient.cancelQueries({ queryKey: chatKeys.messages(slug, sessionId) })
      const previousMessages = queryClient.getQueryData<ChatMessagePages>(
        chatKeys.messages(slug, sessionId),
      )
      const previousPending = queryClient.getQueryData<ChatPendingTask>(
        chatKeys.pendingTask(slug, sessionId),
      )

      const now = new Date().toISOString()
      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      appendMessage(queryClient, slug, sessionId, {
        id: tempId,
        chat_session_id: sessionId,
        role: 'user',
        content,
        task_id: null,
        created_at: now,
        attachments: attachments ?? [],
      })
      setPendingTask(queryClient, slug, sessionId, {
        task_id: tempId,
        status: 'queued',
        created_at: now,
        supports_queue: true,
      })

      return { tempId, previousMessages, previousPending }
    },
    onError: (_error, { sessionId }, context) => {
      if (context?.previousMessages) {
        queryClient.setQueryData(
          chatKeys.messages(slug, sessionId),
          context.previousMessages,
        )
      }
      if (context?.previousPending) {
        queryClient.setQueryData(
          chatKeys.pendingTask(slug, sessionId),
          context.previousPending,
        )
      } else {
        clearPendingTask(queryClient, slug, sessionId)
      }
    },
    onSuccess: (response, { sessionId, content, attachments }, context) => {
      if (context?.tempId) removeMessage(queryClient, slug, sessionId, context.tempId)
      upsertMessage(queryClient, slug, sessionId, {
        id: response.message_id,
        chat_session_id: sessionId,
        role: 'user',
        content,
        task_id: response.task_id || null,
        created_at:
          response.message_created_at || response.created_at || new Date().toISOString(),
        attachments: attachments ?? [],
      })
      setPendingTask(queryClient, slug, sessionId, {
        task_id: response.task_id,
        status: response.queued ? 'queued' : 'running',
        created_at: response.created_at,
        supports_queue: response.supports_queue,
      })
      void queryClient.invalidateQueries({ queryKey: chatKeys.sessions(slug) })
    },
  })
}

export function useCancelChatTask() {
  const queryClient = useQueryClient()
  const slug = useSlug()
  return useMutation<void, Error, { sessionId: string; taskId: string }>({
    mutationFn: ({ taskId }) => chatApi.cancelChatTask(taskId),
    onSuccess: (_data, { sessionId }) => {
      clearPendingTask(queryClient, slug, sessionId)
      void queryClient.invalidateQueries({ queryKey: chatKeys.messages(slug, sessionId) })
      void queryClient.invalidateQueries({ queryKey: chatKeys.sessions(slug) })
    },
    onError: (error) => {
      Taro.showToast({ title: errorMessage(error), icon: 'none' })
    },
  })
}

export function useMarkChatSessionRead() {
  const queryClient = useQueryClient()
  const slug = useSlug()
  return useMutation<void, Error, string>({
    mutationFn: (sessionId) => chatApi.markChatSessionRead(sessionId),
    onSuccess: (_data, sessionId) => {
      queryClient.setQueryData<ChatSession>(
        chatKeys.session(slug, sessionId),
        (old) => (old ? { ...old, has_unread: false, unread_count: 0 } : old),
      )
      queryClient.setQueryData<ChatSession[]>(chatKeys.sessions(slug), (old) =>
        old?.map((session) =>
          session.id === sessionId
            ? { ...session, has_unread: false, unread_count: 0 }
            : session,
        ),
      )
      void queryClient.invalidateQueries({ queryKey: chatKeys.unreadCount(slug) })
    },
  })
}

export function useUpdateChatSession() {
  const queryClient = useQueryClient()
  const slug = useSlug()
  return useMutation<ChatSession, Error, { id: string; title: string }>({
    mutationFn: ({ id, title }) => chatApi.updateChatSession(id, { title }),
    onSuccess: (session) => {
      queryClient.setQueryData(chatKeys.session(slug, session.id), session)
      queryClient.setQueryData<ChatSession[]>(chatKeys.sessions(slug), (old) =>
        old?.map((item) => (item.id === session.id ? session : item)),
      )
    },
  })
}

export function usePinChatSession() {
  const queryClient = useQueryClient()
  const slug = useSlug()
  return useMutation<ChatSession, Error, { id: string; pinned: boolean }>({
    mutationFn: ({ id, pinned }) => chatApi.setChatSessionPinned(id, pinned),
    onSuccess: (session) => {
      queryClient.setQueryData(chatKeys.session(slug, session.id), session)
      queryClient.setQueryData<ChatSession[]>(chatKeys.sessions(slug), (old) =>
        old ? sortSessions(old.map((item) => (item.id === session.id ? session : item))) : old,
      )
    },
  })
}

export function useArchiveChatSession() {
  const queryClient = useQueryClient()
  const slug = useSlug()
  return useMutation<ChatSession, Error, { id: string; archived: boolean }>({
    mutationFn: ({ id, archived }) => chatApi.setChatSessionArchived(id, archived),
    onSuccess: (session) => {
      queryClient.setQueryData(chatKeys.session(slug, session.id), session)
      queryClient.setQueryData<ChatSession[]>(chatKeys.sessions(slug), (old) =>
        old?.map((item) => (item.id === session.id ? session : item)),
      )
    },
  })
}

export function useDeleteChatSession() {
  const queryClient = useQueryClient()
  const slug = useSlug()
  return useMutation<void, Error, string>({
    mutationFn: (id) => chatApi.deleteChatSession(id),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: chatKeys.session(slug, id) })
      queryClient.removeQueries({ queryKey: chatKeys.messages(slug, id) })
      queryClient.removeQueries({ queryKey: chatKeys.pendingTask(slug, id) })
      queryClient.setQueryData<ChatSession[]>(chatKeys.sessions(slug), (old) =>
        old?.filter((session) => session.id !== id),
      )
      void queryClient.invalidateQueries({ queryKey: chatKeys.sessions(slug) })
      void queryClient.invalidateQueries({ queryKey: chatKeys.unreadCount(slug) })
    },
  })
}
