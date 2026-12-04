import { useMemo, useState } from 'react'
import { View, Text, ScrollView, Input } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import type { Agent, ChatSession } from '@/api/types'
import { errorMessage } from '@/api/client'
import { ChatAgentPicker } from '@/components/chat/chat-agent-picker'
import { ChatSessionRow } from '@/components/chat/chat-session-row'
import { TabBadge } from '@/components/tab-badge'
import {
  BottomSheet,
  Chevron,
  EmptyState,
  InlineError,
  PageHeader,
  PrimaryButton,
  Spinner,
} from '@/components/ui'
import { useAuthGuard } from '@/hooks/use-auth-guard'
import {
  useArchiveChatSession,
  useChatSessions,
  useCreateChatSession,
  useDeleteChatSession,
  usePinChatSession,
  useUpdateChatSession,
} from '@/hooks/use-chat'
import { useChatStore } from '@/stores/chat-store'
import { chatErrorMessage, chatSessionTitle } from '@/utils/chat-format'
import './index.scss'

export default function ChatSessionsPage() {
  const status = useAuthGuard()
  const sessionsQuery = useChatSessions()

  const activeSessionId = useChatStore((state) => state.activeSessionId)
  const setActiveSession = useChatStore((state) => state.setActiveSession)
  const setSelectedAgent = useChatStore((state) => state.setSelectedAgent)

  const rename = useUpdateChatSession()
  const pin = usePinChatSession()
  const archive = useArchiveChatSession()
  const remove = useDeleteChatSession()
  const create = useCreateChatSession()

  const [menuSessionId, setMenuSessionId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)

  const sessions = useMemo(() => sessionsQuery.data ?? [], [sessionsQuery.data])

  // Coming back from a conversation leaves the last message / unread flag
  // stale; refresh the list whenever this tab becomes visible again.
  const refetchSessions = sessionsQuery.refetch
  useDidShow(() => {
    if (status === 'authenticated') void refetchSessions()
  })

  const pinned = useMemo(
    () => sessions.filter((session) => session.status !== 'archived' && session.pinned),
    [sessions],
  )
  const others = useMemo(
    () => sessions.filter((session) => session.status !== 'archived' && !session.pinned),
    [sessions],
  )
  const archived = useMemo(
    () => sessions.filter((session) => session.status === 'archived'),
    [sessions],
  )

  const menuSession = menuSessionId
    ? sessions.find((session) => session.id === menuSessionId) ?? null
    : null

  /**
   * The conversation is a pushed page now; the list is the chat tab root, so
   * opening a row must not leave the tab (that needs `switchTab`).
   */
  const openChat = (id: string) => {
    setActiveSession(id)
    setPickerOpen(false)
    void Taro.navigateTo({ url: `/pages/chat/index?session=${id}` })
  }

  const handleSelect = (session: ChatSession) => {
    openChat(session.id)
  }

  const openMenu = (session: ChatSession) => {
    setMenuSessionId(session.id)
    setRenameValue(session.title || '')
  }

  const closeMenu = () => setMenuSessionId(null)

  const handleRename = () => {
    if (!menuSession) return
    const title = renameValue.trim()
    if (!title) return
    rename.mutate(
      { id: menuSession.id, title },
      {
        onSuccess: () => {
          closeMenu()
          Taro.showToast({ title: '已重命名', icon: 'none' })
        },
        onError: (error) => Taro.showToast({ title: chatErrorMessage(error), icon: 'none' }),
      },
    )
  }

  const handleTogglePin = () => {
    if (!menuSession) return
    const pinnedValue = !menuSession.pinned
    pin.mutate(
      { id: menuSession.id, pinned: pinnedValue },
      {
        onSuccess: () => {
          closeMenu()
          Taro.showToast({ title: pinnedValue ? '已置顶' : '已取消置顶', icon: 'none' })
        },
        onError: (error) => Taro.showToast({ title: chatErrorMessage(error), icon: 'none' }),
      },
    )
  }

  const handleToggleArchive = () => {
    if (!menuSession) return
    const nextArchived = menuSession.status !== 'archived'
    archive.mutate(
      { id: menuSession.id, archived: nextArchived },
      {
        onSuccess: () => {
          closeMenu()
          Taro.showToast({ title: nextArchived ? '已归档' : '已取消归档', icon: 'none' })
        },
        onError: (error) => Taro.showToast({ title: chatErrorMessage(error), icon: 'none' }),
      },
    )
  }

  const handleDelete = async () => {
    if (!menuSession) return
    const { id } = menuSession
    const result = await Taro.showModal({
      title: '删除对话',
      content: '删除后消息将无法恢复，确认删除？',
      confirmText: '删除',
      confirmColor: '#d92d20',
    })
    if (!result.confirm) return
    remove.mutate(id, {
      onSuccess: () => {
        closeMenu()
        Taro.showToast({ title: '已删除', icon: 'none' })
      },
      onError: (error) => Taro.showToast({ title: chatErrorMessage(error), icon: 'none' }),
    })
  }

  const handlePickAgent = (agent: Agent) => {
    create.mutate(
      { agent_id: agent.id },
      {
        onSuccess: (session) => {
          setSelectedAgent(agent.id)
          Taro.showToast({ title: '已创建对话', icon: 'none' })
          openChat(session.id)
        },
        onError: (error) => Taro.showToast({ title: chatErrorMessage(error), icon: 'none' }),
      },
    )
  }

  const renderRow = (session: ChatSession) => (
    <ChatSessionRow
      key={session.id}
      session={session}
      active={session.id === activeSessionId}
      onSelect={() => handleSelect(session)}
      onMore={() => openMenu(session)}
    />
  )

  if (status === 'loading') {
    return <Spinner label='正在恢复会话…' />
  }

  return (
    <View className='chat-sessions'>
      <PageHeader
        title='聊天'
        right={
          <Text className='chat-sessions__new' onClick={() => setPickerOpen(true)}>
            新对话
          </Text>
        }
      />

      <ScrollView className='chat-sessions__scroll' scrollY>
        {sessionsQuery.isLoading ? <Spinner label='加载对话…' /> : null}
        {sessionsQuery.isError ? (
          <InlineError
            message={errorMessage(sessionsQuery.error)}
            onRetry={() => void sessionsQuery.refetch()}
          />
        ) : null}

        {!sessionsQuery.isLoading && !sessionsQuery.isError && sessions.length === 0 ? (
          <EmptyState
            title='还没有对话'
            description='选择一个智能体，开始新的对话。'
            action={<PrimaryButton label='新对话' onClick={() => setPickerOpen(true)} />}
          />
        ) : null}

        {pinned.length > 0 ? (
          <View className='chat-sessions__section'>
            <Text className='chat-sessions__section-title'>置顶</Text>
            <View className='chat-sessions__group'>{pinned.map(renderRow)}</View>
          </View>
        ) : null}

        {others.length > 0 ? (
          <View className='chat-sessions__section'>
            <Text className='chat-sessions__section-title'>全部</Text>
            <View className='chat-sessions__group'>{others.map(renderRow)}</View>
          </View>
        ) : null}

        {archived.length > 0 ? (
          <View className='chat-sessions__archived'>
            <View
              className='chat-sessions__archived-toggle'
              onClick={() => setArchiveOpen((open) => !open)}
            >
              <Text className='chat-sessions__archived-label'>已归档</Text>
              <View className='chat-sessions__archived-side'>
                <Text className='chat-sessions__archived-count'>{archived.length}</Text>
                <Chevron direction={archiveOpen ? 'down' : 'right'} />
              </View>
            </View>
            {archiveOpen ? (
              <View className='chat-sessions__group chat-sessions__group--archived'>
                {archived.map(renderRow)}
              </View>
            ) : null}
          </View>
        ) : null}

        <View className='chat-sessions__bottom-space' />
      </ScrollView>

      <BottomSheet
        visible={!!menuSession}
        title='对话操作'
        subtitle={menuSession ? chatSessionTitle(menuSession.title) : undefined}
        onClose={closeMenu}
      >
        {menuSession ? (
          <View className='chat-sessions__sheet'>
            <View className='chat-sessions__rename'>
              <Input
                className='text-field chat-sessions__rename-input'
                value={renameValue}
                placeholder='对话标题'
                placeholderClass='input-placeholder'
                maxlength={120}
                onInput={(event) => setRenameValue(event.detail.value)}
                onConfirm={handleRename}
              />
              <PrimaryButton
                label='保存'
                loading={rename.isPending}
                disabled={!renameValue.trim()}
                onClick={handleRename}
              />
            </View>

            <View className='chat-sessions__sheet-row' onClick={handleTogglePin}>
              <Text className='chat-sessions__sheet-text'>
                {menuSession.pinned ? '取消置顶' : '置顶对话'}
              </Text>
            </View>

            <View className='chat-sessions__sheet-row' onClick={handleToggleArchive}>
              <Text className='chat-sessions__sheet-text'>
                {menuSession.status === 'archived' ? '取消归档' : '归档对话'}
              </Text>
            </View>

            <View
              className='chat-sessions__sheet-row chat-sessions__sheet-row--danger'
              onClick={() => void handleDelete()}
            >
              <Text className='chat-sessions__sheet-text chat-sessions__sheet-text--danger'>
                删除对话
              </Text>
            </View>
          </View>
        ) : null}
      </BottomSheet>

      <ChatAgentPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={handlePickAgent}
      />

      <TabBadge />
    </View>
  )
}
