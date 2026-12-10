import { useMemo } from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro from '@tarojs/taro'
import {
  Avatar,
  EmptyState,
  InlineError,
  Spinner,
  SubPageHeader,
} from '@/components/ui'
import { useAuthGuard } from '@/hooks/use-auth-guard'
import { useAgents, useRuntimes } from '@/hooks/use-api'
import { errorMessage } from '@/api/client'
import type { Agent, AgentRuntime } from '@/api/types'
import './index.scss'

/** Map runtime_id → runtime for quick lookup in row rendering. */
function buildRuntimeMap(runtimes: AgentRuntime[]): Map<string, AgentRuntime> {
  const map = new Map<string, AgentRuntime>()
  for (const r of runtimes) map.set(r.id, r)
  return map
}

function AgentRow({
  agent,
  runtime,
  onClick,
}: {
  agent: Agent
  runtime?: AgentRuntime
  onClick: () => void
}) {
  const status = agent.runtime_bound === false ? 'unbound' : runtime?.status === 'offline' ? 'offline' : 'online'

  const statusDot = status === 'online' ? '●' : '○'
  const statusColor =
    status === 'online' ? 'var(--success)' : status === 'offline' ? 'var(--warning)' : 'var(--text-tertiary)'
  const statusLabel =
    status === 'online' ? '在线' : status === 'offline' ? '运行时离线' : '未绑定运行时'

  return (
    <View className='agent-row' onClick={onClick}>
      <Avatar src={agent.avatar_url} name={agent.name} size='md' />
      <View className='agent-row__main'>
        <View className='agent-row__title-row'>
          <Text className='agent-row__name'>{agent.name}</Text>
          {agent.system_key ? (
            <Text className='agent-row__system'>系统</Text>
          ) : null}
        </View>
        {agent.description ? (
          <Text className='agent-row__desc'>{agent.description}</Text>
        ) : null}
        <View className='agent-row__meta'>
          <Text className='agent-row__status' style={{ color: statusColor }}>
            <Text>{statusDot}</Text> {statusLabel}
          </Text>
          {runtime ? (
            <>
              <Text className='agent-row__dot'>·</Text>
              <Text className='agent-row__runtime'>{runtime.name}</Text>
            </>
          ) : null}
          {agent.model ? (
            <>
              <Text className='agent-row__dot'>·</Text>
              <Text className='agent-row__model'>{agent.model}</Text>
            </>
          ) : null}
        </View>
      </View>
      <Text className='agent-row__chevron'>›</Text>
    </View>
  )
}

export default function AgentsPage() {
  const status = useAuthGuard()
  const agents = useAgents()
  const runtimes = useRuntimes()

  const runtimeMap = useMemo(
    () => buildRuntimeMap(runtimes.data ?? []),
    [runtimes.data],
  )

  const visibleAgents = useMemo(
    () => (agents.data ?? []).filter((a) => !a.archived_at).sort((a, b) => {
      // Online first, then alphabetical
      const aOnline = a.runtime_bound !== false && runtimeMap.get(a.runtime_id)?.status !== 'offline' ? 0 : 1
      const bOnline = b.runtime_bound !== false && runtimeMap.get(b.runtime_id)?.status !== 'offline' ? 0 : 1
      if (aOnline !== bOnline) return aOnline - bOnline
      return a.name.localeCompare(b.name)
    }),
    [agents.data, runtimeMap],
  )

  const handleOpen = (agent: Agent) => {
    void Taro.navigateTo({ url: `/pages/agent-detail/index?id=${agent.id}` })
  }

  return (
    <View className='agents'>
      <SubPageHeader title='智能体' subtitle='管理运行时、模型和配置' />
      <ScrollView className='agents__scroll' scrollY>
        {agents.isLoading ? <Spinner label='加载智能体…' /> : null}
        {runtimes.isLoading && !agents.isLoading ? null : null}

        {agents.isError ? (
          <InlineError
            message={errorMessage(agents.error)}
            onRetry={() => void agents.refetch()}
          />
        ) : null}

        {!agents.isLoading && !agents.isError && visibleAgents.length === 0 ? (
          <EmptyState
            title='还没有智能体'
            description='在网页端创建第一个智能体，它会出现在这里。'
          />
        ) : null}

        <View className='agents__list'>
          {visibleAgents.map((agent) => (
            <AgentRow
              key={agent.id}
              agent={agent}
              runtime={runtimeMap.get(agent.runtime_id)}
              onClick={() => handleOpen(agent)}
            />
          ))}
        </View>

        <View className='agents__footer' />
      </ScrollView>
    </View>
  )
}
