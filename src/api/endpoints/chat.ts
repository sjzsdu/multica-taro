import { getApiClient } from '../index'
import type {
  ChatMessagesPage,
  ChatPendingTask,
  ChatSession,
  SendChatMessageResponse,
} from '../types'

/** Sessions for the active workspace, newest first. `status` defaults to "all". */
export function listChatSessions(status = 'all'): Promise<ChatSession[]> {
  return getApiClient().get<ChatSession[]>('/api/chat/sessions', { status })
}

export function getChatSession(id: string): Promise<ChatSession> {
  return getApiClient().get<ChatSession>(`/api/chat/sessions/${id}`)
}

export function createChatSession(data: {
  agent_id: string
  title?: string
  project_id?: string
}): Promise<ChatSession> {
  return getApiClient().post<ChatSession>('/api/chat/sessions', data)
}

export function updateChatSession(id: string, data: { title: string }): Promise<ChatSession> {
  return getApiClient().patch<ChatSession>(`/api/chat/sessions/${id}`, data)
}

export function setChatSessionPinned(id: string, pinned: boolean): Promise<ChatSession> {
  return getApiClient().patch<ChatSession>(`/api/chat/sessions/${id}/pin`, { pinned })
}

export function setChatSessionArchived(id: string, archived: boolean): Promise<ChatSession> {
  return getApiClient().patch<ChatSession>(`/api/chat/sessions/${id}/archive`, { archived })
}

export function deleteChatSession(id: string): Promise<void> {
  return getApiClient().delete<void>(`/api/chat/sessions/${id}`)
}

export function markChatSessionRead(id: string): Promise<void> {
  return getApiClient().post<void>(`/api/chat/sessions/${id}/read`)
}

/**
 * One page of messages. Page 0 is the newest window and every page serialises
 * chronologically inside (the server fetches newest-first, then reverses the
 * window); pass `before` to walk further back in time.
 */
export function listChatMessagesPage(
  id: string,
  params: {
    before?: { created_at: string; id: string } | null
    limit?: number
  } = {},
): Promise<ChatMessagesPage> {
  return getApiClient().get<ChatMessagesPage>(`/api/chat/sessions/${id}/messages/page`, {
    limit: params.limit ?? 50,
    before_created_at: params.before?.created_at,
    before_id: params.before?.id,
  })
}

export function sendChatMessage(
  id: string,
  data: { content: string; attachment_ids?: string[] },
): Promise<SendChatMessageResponse> {
  return getApiClient().post<SendChatMessageResponse>(`/api/chat/sessions/${id}/messages`, {
    content: data.content,
    steer: true,
    ...(data.attachment_ids && data.attachment_ids.length > 0
      ? { attachment_ids: data.attachment_ids }
      : {}),
  })
}

export function getPendingChatTask(id: string): Promise<ChatPendingTask> {
  return getApiClient().get<ChatPendingTask>(`/api/chat/sessions/${id}/pending-task`)
}

export function cancelChatTask(taskId: string): Promise<void> {
  return getApiClient().post<void>(`/api/tasks/${taskId}/cancel`)
}
