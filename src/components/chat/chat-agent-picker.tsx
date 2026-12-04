import { useMemo } from 'react'
import { Text, View } from '@tarojs/components'
import { Avatar, BottomSheet, EmptyState, Spinner } from '@/components/ui'
import { useAgents, useMembers } from '@/hooks/use-api'
import { useAuthStore } from '@/stores/auth-store'
import { canInvokeAgent } from '@/utils/agent-permissions'
import type { Agent } from '@/api/types'
import './chat-agent-picker.scss'

/**
 * Picker for the agents the current user may start a chat with.
 *
 * Visibility mirrors the backend invocation gate via `canInvokeAgent`, using
 * the caller's workspace role (resolved from the members list). Archived and
 * the product-defined `mika` agent are always hidden.
 */
export function ChatAgentPicker({
  open,
  onClose,
  onSelect,
}: {
  open: boolean
  onClose: () => void
  onSelect: (agent: Agent) => void
}) {
  const userId = useAuthStore((state) => state.user?.id ?? null)
  const agents = useAgents()
  const members = useMembers()

  const options = useMemo(() => {
    const role = (members.data ?? []).find((member) => member.user_id === userId)?.role ?? null
    const context = { userId, role }
    return (agents.data ?? []).filter((agent) => {
      if (agent.archived_at) return false
      if (agent.system_key === 'mika') return false
      return canInvokeAgent(agent, context).allowed
    })
  }, [agents.data, members.data, userId])

  const loading = agents.isLoading || members.isLoading

  const handleSelect = (agent: Agent) => {
    onSelect(agent)
    onClose()
  }

  return (
    <BottomSheet
      visible={open}
      title='选择智能体'
      subtitle='选择一位可调用的智能体开始对话'
      onClose={onClose}
    >
      <View className='chat-agent-picker'>
        {loading ? (
          <Spinner label='加载中…' />
        ) : options.length === 0 ? (
          <EmptyState
            title='暂无可用智能体'
            description='当前工作区没有你可以调用的智能体'
          />
        ) : (
          options.map((agent) => (
            <View
              key={agent.id}
              className='chat-agent-picker__row'
              onClick={() => handleSelect(agent)}
            >
              <Avatar src={agent.avatar_url} name={agent.name} size='md' />
              <View className='chat-agent-picker__main'>
                <View className='chat-agent-picker__title-row'>
                  <Text className='chat-agent-picker__name'>{agent.name}</Text>
                  {agent.runtime_bound === false ? (
                    <Text className='chat-agent-picker__badge'>未绑定运行时</Text>
                  ) : null}
                </View>
                {agent.description ? (
                  <Text className='chat-agent-picker__desc'>{agent.description}</Text>
                ) : null}
              </View>
            </View>
          ))
        )}
      </View>
    </BottomSheet>
  )
}
