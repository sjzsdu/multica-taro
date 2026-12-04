import { useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, Text, View } from '@tarojs/components'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import {
  Avatar,
  EmptyState,
  InlineError,
  PrimaryButton,
  Spinner,
} from '@/components/ui'
import { ChatAgentPicker } from '@/components/chat/chat-agent-picker'
import {
  ChatComposer,
  type ComposerAttachment,
} from '@/components/chat/chat-composer'
import { ChatMessageBubble } from '@/components/chat/chat-message-bubble'
import { ChatRunStatus } from '@/components/chat/chat-run-status'
import { ChatRunTranscript } from '@/components/chat/chat-run-transcript'
import { useAuthGuard } from '@/hooks/use-auth-guard'
import { useAgents } from '@/hooks/use-api'
import {
  NEW_SESSION_DRAFT_KEY,
  useChatStore,
} from '@/stores/chat-store'
import { useChatRunStore } from '@/stores/chat-run-store'
import {
  useCancelChatTask,
  useChatMessages,
  useChatPendingTask,
  useChatSession,
  useChatSessions,
  useCreateChatSession,
  useMarkChatSessionRead,
  useSendChatMessage,
} from '@/hooks/use-chat'
import { errorMessage } from '@/api/client'
import { uploadFile } from '@/api/endpoints/issues'
import { USE_MOCK, rememberMockAttachment } from '@/api/mock'
import type {
  Agent,
  Attachment,
  ChatMessage,
  TaskMessagePayload,
} from '@/api/types'
import { chatSessionTitle, chatErrorMessage } from '@/utils/chat-format'
import './index.scss'

const MAX_ATTACHMENTS = 9
const BOTTOM_ANCHOR_A = 'chat-bottom-a'
const BOTTOM_ANCHOR_B = 'chat-bottom-b'
const EMPTY_RUN_MESSAGES: TaskMessagePayload[] = []

export default function ChatPage() {
  const status = useAuthGuard()
  const router = useRouter()
  const routerSessionId =
    typeof router.params.session === 'string' ? router.params.session : ''

  const activeSessionId = useChatStore((state) => state.activeSessionId)
  const selectedAgentId = useChatStore((state) => state.selectedAgentId)
  const setActiveSession = useChatStore((state) => state.setActiveSession)
  const setSelectedAgent = useChatStore((state) => state.setSelectedAgent)
  const setDraft = useChatStore((state) => state.setDraft)
  const clearDraft = useChatStore((state) => state.clearDraft)

  const [freshSession, setFreshSession] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [atBottom, setAtBottom] = useState(true)
  const [scrollTarget, setScrollTarget] = useState('')
  /** Task whose transcript stays collapsed after the turn finished. */
  const [finishedRunTaskId, setFinishedRunTaskId] = useState('')

  const atBottomRef = useRef(true)
  const bottomAnchorFlipRef = useRef(false)
  const pendingAnchorRef = useRef<string | null>(null)
  const viewportHeightRef = useRef(0)
  const contentHeightRef = useRef(0)
  const lastSessionRef = useRef('')
  const previousMessageCountRef = useRef(0)
  const markedReadRef = useRef<string | null>(null)
  const freshBaseRef = useRef<string | null>(null)
  const previousRunningTaskRef = useRef('')
  /** True between requesting an older page and the anchored scroll landing. */
  const loadOlderGuardRef = useRef(false)
  const loadOlderTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const sessionsQuery = useChatSessions()
  const agentsQuery = useAgents()

  const sessions = sessionsQuery.data ?? []
  const recentSession = useMemo(() => {
    const active = sessions.filter((item) => item.status !== 'archived')
    if (active.length === 0) return null
    return [...active].sort((a, b) => {
      const aTime = a.last_message?.created_at || a.updated_at
      const bTime = b.last_message?.created_at || b.updated_at
      return bTime.localeCompare(aTime)
    })[0]
  }, [sessions])
  const sessionId = freshSession
    ? ''
    : routerSessionId || activeSessionId || recentSession?.id || ''

  const sessionQuery = useChatSession(sessionId)
  const session =
    sessionQuery.data ?? sessions.find((item) => item.id === sessionId) ?? null

  const messagesQuery = useChatMessages(sessionId)
  const pendingQuery = useChatPendingTask(sessionId)

  const createSession = useCreateChatSession()
  const sendMessage = useSendChatMessage()
  const cancelTask = useCancelChatTask()
  const markRead = useMarkChatSessionRead()

  const draftKey = sessionId || NEW_SESSION_DRAFT_KEY
  const draft = useChatStore((state) => state.drafts[draftKey])
  const draftText = draft?.text ?? ''
  const draftAttachments = (draft?.attachments ?? []) as ComposerAttachment[]

  const messages = useMemo<ChatMessage[]>(() => {
    const pages = messagesQuery.data?.pages ?? []
    const seen = new Set<string>()
    const rows: ChatMessage[] = []
    // Page 0 is the newest window and each page is chronological inside, so
    // walking the pages backwards yields one oldest-first transcript.
    for (let pageIndex = pages.length - 1; pageIndex >= 0; pageIndex -= 1) {
      const page = pages[pageIndex]
      for (let rowIndex = 0; rowIndex < page.messages.length; rowIndex += 1) {
        const message = page.messages[rowIndex]
        if (seen.has(message.id)) continue
        seen.add(message.id)
        // Wakeup / onboarding turns are internal and never rendered.
        if (
          message.message_kind === 'wakeup' ||
          message.message_kind === 'onboarding_kickoff'
        ) {
          continue
        }
        rows.push(message)
      }
    }
    return rows
  }, [messagesQuery.data])

  const agents = agentsQuery.data ?? []
  const availableAgents = useMemo(
    () =>
      agents.filter(
        (agent) => !agent.archived_at && agent.system_key !== 'mika',
      ),
    [agents],
  )
  const activeAgentId = session?.agent_id || selectedAgentId
  const currentAgent = activeAgentId
    ? agents.find((agent) => agent.id === activeAgentId)
    : undefined

  const pendingTask = pendingQuery.data
  const runningTaskId = pendingTask?.task_id || ''
  const sending = Boolean(runningTaskId) || sendMessage.isPending
  // A finished turn keeps its transcript on screen, collapsed, instead of the
  // whole block unmounting when the pending task clears.
  const transcriptTaskId = runningTaskId || finishedRunTaskId
  const runMessages = useChatRunStore((state) =>
    transcriptTaskId
      ? state.runs[transcriptTaskId] ?? EMPTY_RUN_MESSAGES
      : EMPTY_RUN_MESSAGES,
  )

  const runtimeMissing = Boolean(
    currentAgent &&
      (currentAgent.runtime_bound === false ||
        currentAgent.runtime_availability === 'offline'),
  )
  const archived = session?.status === 'archived'
  const noAgents = agentsQuery.isSuccess && availableAgents.length === 0
  const agentMissing =
    Boolean(activeAgentId) && agentsQuery.isSuccess && !currentAgent
  const banner = archived
    ? '该对话已归档，取消归档后可继续发送'
    : noAgents
      ? '当前工作区没有可用的智能体，暂时无法回复'
      : agentMissing
        ? '当前智能体不可用，暂时无法回复'
        : runtimeMissing
          ? '智能体未绑定或离线运行时，暂时无法回复'
          : ''

  const title = session ? chatSessionTitle(session.title) : '新对话'
  const subtitle = currentAgent?.name || '选择智能体开始对话'

  const updateAtBottom = (value: boolean) => {
    if (atBottomRef.current === value) return
    atBottomRef.current = value
    setAtBottom(value)
  }

  const scrollToBottom = () => {
    bottomAnchorFlipRef.current = !bottomAnchorFlipRef.current
    setScrollTarget(
      bottomAnchorFlipRef.current ? BOTTOM_ANCHOR_A : BOTTOM_ANCHOR_B,
    )
  }

  const measureList = () => {
    const query = Taro.createSelectorQuery()
    query.select('.chat__messages').boundingClientRect()
    query.select('.chat__messages-inner').boundingClientRect()
    query.exec((result) => {
      const viewport = result?.[0] as { height?: number } | null
      const content = result?.[1] as { height?: number } | null
      viewportHeightRef.current = viewport?.height ?? 0
      contentHeightRef.current = content?.height ?? 0
    })
  }

  useEffect(() => {
    const timer = setTimeout(measureList, 60)
    return () => clearTimeout(timer)
  }, [sessionId, messages.length, banner])

  // Follow the chat-store when the session list page picks another session.
  useEffect(() => {
    if (!freshSession) return
    if (activeSessionId && activeSessionId !== freshBaseRef.current) {
      setFreshSession(false)
    }
  }, [freshSession, activeSessionId])

  useEffect(() => {
    if (!sessionId) return
    if (activeSessionId !== sessionId) setActiveSession(sessionId)
  }, [activeSessionId, sessionId, setActiveSession])

  useEffect(() => {
    if (session?.agent_id && session.agent_id !== selectedAgentId) {
      setSelectedAgent(session.agent_id)
    }
  }, [session?.agent_id, selectedAgentId, setSelectedAgent])

  // Mark the session read once it is visible with unread replies.
  useEffect(() => {
    if (!session?.id) return
    if (!session.has_unread) {
      markedReadRef.current = null
      return
    }
    if (markedReadRef.current === session.id) return
    markedReadRef.current = session.id
    markRead.mutate(session.id)
  }, [session?.id, session?.has_unread, markRead])

  // A different session starts pinned to the bottom.
  useEffect(() => {
    const previousSessionId = lastSessionRef.current
    if (previousSessionId === sessionId) return
    lastSessionRef.current = sessionId
    pendingAnchorRef.current = null
    if (previousSessionId) {
      // Run transcripts belong to the session they streamed in. A first
      // assignment (no session → new session) keeps the frames of the turn
      // that is already streaming.
      previousRunningTaskRef.current = ''
      setFinishedRunTaskId('')
      useChatRunStore.getState().resetAll()
    }
    updateAtBottom(true)
    if (messages.length > 0) scrollToBottom()
  }, [sessionId, messages.length])

  // A new turn replaces the previous turn's collapsed transcript, which keeps
  // the run store from growing one entry per finished turn.
  useEffect(() => {
    const previous = previousRunningTaskRef.current
    previousRunningTaskRef.current = runningTaskId
    if (runningTaskId) {
      if (previous && previous !== runningTaskId) {
        useChatRunStore.getState().clearRun(previous)
        setFinishedRunTaskId('')
      }
      return
    }
    if (previous) setFinishedRunTaskId(previous)
  }, [runningTaskId])

  // New messages stick to the bottom only when the reader is already there.
  useEffect(() => {
    const previous = previousMessageCountRef.current
    previousMessageCountRef.current = messages.length
    if (messages.length > previous && atBottomRef.current) scrollToBottom()
  }, [messages.length])

  /**
   * Releases the "loading an older page" guard. It is held until the anchored
   * scroll lands, because the freshly prepended rows keep `scrollTop` under the
   * trigger threshold and would otherwise start a second `fetchNextPage` before
   * the view jumps down.
   */
  const releaseOlderLoad = () => {
    loadOlderGuardRef.current = false
    if (loadOlderTimerRef.current) {
      clearTimeout(loadOlderTimerRef.current)
      loadOlderTimerRef.current = null
    }
  }

  /** Holds the guard with a fallback release in case the anchor never lands. */
  const holdOlderLoad = () => {
    loadOlderGuardRef.current = true
    if (loadOlderTimerRef.current) clearTimeout(loadOlderTimerRef.current)
    loadOlderTimerRef.current = setTimeout(releaseOlderLoad, 800)
  }

  // Once an older page lands, keep the previously-first message in view.
  useEffect(() => {
    if (messagesQuery.isFetchingNextPage) return
    const anchor = pendingAnchorRef.current
    if (!anchor) {
      releaseOlderLoad()
      return
    }
    pendingAnchorRef.current = null
    setScrollTarget(`chat-msg-${anchor}`)
    // The guard is only released once the jump is observed, or by this timer.
    holdOlderLoad()
  }, [messagesQuery.isFetchingNextPage, messages.length])

  useDidShow(() => {
    if (status === 'authenticated') void sessionsQuery.refetch()
  })

  const patchAttachments = (
    key: string,
    updater: (items: ComposerAttachment[]) => ComposerAttachment[],
  ) => {
    const current = useChatStore.getState().drafts[key]
    const items = (current?.attachments ?? []) as ComposerAttachment[]
    setDraft(key, { text: current?.text ?? '', attachments: updater(items) })
  }

  const handleChange = (value: string) => {
    const current = useChatStore.getState().drafts[draftKey]
    setDraft(draftKey, {
      text: value,
      attachments: current?.attachments ?? [],
    })
  }

  const handlePickImage = async () => {
    const current = (useChatStore.getState().drafts[draftKey]?.attachments ??
      []) as ComposerAttachment[]
    const remaining = MAX_ATTACHMENTS - current.length
    if (remaining <= 0) {
      Taro.showToast({ title: `最多添加 ${MAX_ATTACHMENTS} 张图片`, icon: 'none' })
      return
    }

    let paths: string[] = []
    try {
      const result = await Taro.chooseImage({
        count: remaining,
        sizeType: ['compressed'],
        sourceType: ['album', 'camera'],
      })
      paths = result.tempFilePaths ?? []
    } catch {
      // User cancelled the picker.
      return
    }
    if (paths.length === 0) return

    const locals: ComposerAttachment[] = paths.map((path, index) => ({
      id: `local-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
      filename: path.split('/').pop() || '图片',
      content_type: 'image/jpeg',
      local_path: path,
      uploading: true,
    }))
    patchAttachments(draftKey, (items) => [...items, ...locals])

    await Promise.all(
      locals.map(async (local) => {
        try {
          const uploaded = await uploadFile(local.local_path as string)
          // The mock backend owns no upload route; hand it the attachment so a
          // later message refetch can rebuild it from `attachment_ids`.
          if (USE_MOCK) rememberMockAttachment(uploaded)
          patchAttachments(draftKey, (items) =>
            items.map((item) =>
              item.id === local.id
                ? {
                    ...uploaded,
                    local_path: local.local_path,
                    uploading: false,
                  }
                : item,
            ),
          )
        } catch (error) {
          patchAttachments(draftKey, (items) =>
            items.map((item) =>
              item.id === local.id
                ? { ...item, uploading: false, uploadError: true }
                : item,
            ),
          )
          Taro.showToast({ title: errorMessage(error), icon: 'none' })
        }
      }),
    )
  }

  const handleRemoveAttachment = (attachment: ComposerAttachment) => {
    patchAttachments(draftKey, (items) =>
      items.filter((item) => item.id !== attachment.id),
    )
  }

  const handleSend = async (text: string, ignoreAttachments = false) => {
    const content = text.trim()
    if (!content || sendMessage.isPending || createSession.isPending) return
    if (archived) return

    const items = ignoreAttachments
      ? []
      : ((useChatStore.getState().drafts[draftKey]?.attachments ??
          []) as ComposerAttachment[])
    if (items.some((item) => item.uploading)) {
      Taro.showToast({ title: '图片还在上传中', icon: 'none' })
      return
    }
    if (items.some((item) => item.uploadError)) {
      Taro.showToast({ title: '有图片上传失败，请删除后重试', icon: 'none' })
      return
    }

    const readyAttachments: Attachment[] = items.filter(
      (item) => Boolean(item.id) && !item.id.startsWith('local-'),
    )
    const attachmentIds = readyAttachments.map((item) => item.id)
    const agentId = session?.agent_id || selectedAgentId
    let targetSessionId = sessionId

    if (!targetSessionId) {
      if (!agentId) {
        setPickerOpen(true)
        Taro.showToast({ title: '请先选择智能体', icon: 'none' })
        return
      }
      try {
        const created = await createSession.mutateAsync({ agent_id: agentId })
        targetSessionId = created.id
        setFreshSession(false)
        setActiveSession(created.id)
        setSelectedAgent(created.agent_id || agentId)
        const newDraft = useChatStore.getState().drafts[NEW_SESSION_DRAFT_KEY]
        if (newDraft) {
          setDraft(created.id, newDraft)
          clearDraft(NEW_SESSION_DRAFT_KEY)
        }
      } catch (error) {
        Taro.showToast({ title: chatErrorMessage(error), icon: 'none' })
        return
      }
    }

    try {
      await sendMessage.mutateAsync({
        sessionId: targetSessionId,
        content,
        attachmentIds,
        attachments: readyAttachments,
      })
      clearDraft(targetSessionId)
      if (draftKey !== targetSessionId) clearDraft(draftKey)
      updateAtBottom(true)
      scrollToBottom()
    } catch (error) {
      // Keep the draft so the user can retry.
      Taro.showToast({ title: chatErrorMessage(error), icon: 'none' })
    }
  }

  const handleQuickAction = (prompt: string) => {
    void handleSend(prompt, true)
  }

  const handleStop = () => {
    if (!runningTaskId || cancelTask.isPending) return
    cancelTask.mutate({ sessionId, taskId: runningTaskId })
  }

  const handlePickAgent = (agent: Agent) => {
    freshBaseRef.current = activeSessionId
    setSelectedAgent(agent.id)
    setActiveSession(null)
    setFreshSession(true)
  }

  const handleNewChat = () => {
    setPickerOpen(true)
  }

  const handleScroll = (event: {
    detail: { scrollTop: number; scrollHeight?: number }
  }) => {
    const top = event.detail.scrollTop
    const contentHeight = event.detail.scrollHeight || contentHeightRef.current
    const viewportHeight = viewportHeightRef.current
    if (contentHeight > 0 && viewportHeight > 0) {
      updateAtBottom(contentHeight - top - viewportHeight < 90)
    }

    if (top > 40) {
      // The anchored jump has landed; older pages may be requested again.
      releaseOlderLoad()
    }

    if (
      top < 40 &&
      !loadOlderGuardRef.current &&
      messagesQuery.hasNextPage &&
      !messagesQuery.isFetchingNextPage &&
      messages.length > 0 &&
      !pendingAnchorRef.current
    ) {
      pendingAnchorRef.current = messages[0]?.id ?? null
      // Request-time hold: the landing effect re-arms it around the jump.
      loadOlderGuardRef.current = true
      void messagesQuery.fetchNextPage()
    }
  }

  /** The conversation is a pushed page; its back target is the chat tab. */
  const openSessionList = () => {
    if (Taro.getCurrentPages().length > 1) {
      void Taro.navigateBack()
      return
    }
    void Taro.switchTab({ url: '/pages/chat-sessions/index' })
  }

  if (status === 'loading') {
    return <Spinner label='正在恢复会话…' />
  }

  const showEmpty = !sessionId && !sessionsQuery.isError
  const showMessageEmpty =
    Boolean(sessionId) &&
    !messagesQuery.isLoading &&
    !messagesQuery.isError &&
    messages.length === 0

  return (
    <View className='chat'>
      <View className='chat__header'>
        <View className='chat__back' onClick={openSessionList}>
          <View className='chat__back-arrow' />
        </View>
        <View className='chat__heading'>
          {currentAgent ? (
            <Avatar
              src={currentAgent.avatar_url}
              name={currentAgent.name}
              size='sm'
            />
          ) : null}
          <View className='chat__heading-text'>
            <Text className='chat__title'>{title}</Text>
            <Text className='chat__subtitle'>{subtitle}</Text>
          </View>
        </View>
        <View className='chat__new' onClick={handleNewChat}>
          <Text className='chat__new-text'>新对话</Text>
        </View>
      </View>

      {banner ? (
        <View className='chat__banner'>
          <Text className='chat__banner-text'>{banner}</Text>
        </View>
      ) : null}

      <View className='chat__body'>
        <ScrollView
          className='chat__messages'
          scrollY
          scrollWithAnimation
          scrollIntoView={scrollTarget || undefined}
          onScroll={handleScroll}
          onScrollToLower={() => updateAtBottom(true)}
          enhanced
          showScrollbar={false}
        >
          <View className='chat__messages-inner'>
            {sessionsQuery.isError && !session ? (
              <InlineError
                message={errorMessage(sessionsQuery.error)}
                onRetry={() => void sessionsQuery.refetch()}
              />
            ) : null}

            {showEmpty ? (
              <View className='chat__empty'>
                <EmptyState
                  title='开始新的对话'
                  description={
                    currentAgent
                      ? `与 ${currentAgent.name} 开始一段新对话。`
                      : '选择一个智能体开始对话。'
                  }
                  action={
                    <PrimaryButton
                      label='选择智能体开始对话'
                      onClick={() => setPickerOpen(true)}
                    />
                  }
                />
              </View>
            ) : null}

            {messagesQuery.isLoading && sessionId ? (
              <Spinner label='加载消息…' />
            ) : null}

            {messagesQuery.isError ? (
              <InlineError
                message={errorMessage(messagesQuery.error)}
                onRetry={() => void messagesQuery.refetch()}
              />
            ) : null}

            {showMessageEmpty ? (
              <View className='chat__empty'>
                <EmptyState
                  title='还没有消息'
                  description='发送第一条消息开始对话。'
                />
              </View>
            ) : null}

            {messages.map((message) => (
              <View
                key={message.id}
                id={`chat-msg-${message.id}`}
                className='chat__message'
              >
                <ChatMessageBubble
                  message={message}
                  agentName={currentAgent?.name}
                  agentAvatarUrl={currentAgent?.avatar_url}
                  quickActionsDisabled={sending}
                  onPickQuickAction={handleQuickAction}
                />
              </View>
            ))}

            {runningTaskId ? (
              <View className='chat__run'>
                <ChatRunStatus
                  pendingTask={pendingTask}
                  startedAt={pendingTask?.created_at}
                  runMessages={runMessages}
                />
                <ChatRunTranscript
                  runMessages={runMessages}
                  taskId={runningTaskId}
                />
              </View>
            ) : (
              // Finished turn: keep the step list as a collapsed block instead
              // of unmounting it the moment the pending task clears.
              <ChatRunTranscript runMessages={runMessages} taskId={transcriptTaskId} />
            )}

            <View id={BOTTOM_ANCHOR_A} className='chat__anchor' />
            <View id={BOTTOM_ANCHOR_B} className='chat__anchor' />
          </View>
        </ScrollView>

        {!atBottom && messages.length > 0 ? (
          <View
            className='chat__to-bottom'
            onClick={() => {
              updateAtBottom(true)
              scrollToBottom()
            }}
          >
            <Text className='chat__to-bottom-text'>回到底部</Text>
          </View>
        ) : null}
      </View>

      <View className='chat__composer'>
        <ChatComposer
          value={draftText}
          attachments={draftAttachments}
          sending={sending}
          disabled={createSession.isPending || archived}
          runtimeMissing={runtimeMissing}
          onChange={handleChange}
          onSend={(value) => {
            void handleSend(value)
          }}
          onStop={handleStop}
          onPickImage={() => {
            void handlePickImage()
          }}
          onRemoveAttachment={handleRemoveAttachment}
        />
      </View>

      <ChatAgentPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={handlePickAgent}
      />
    </View>
  )
}
