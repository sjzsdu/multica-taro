import { useMemo, useState } from 'react'
import { View, Text, ScrollView } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import {
  Avatar,
  BottomSheet,
  InlineError,
  Spinner,
  SubPageHeader,
} from '@/components/ui'
import { useAuthGuard } from '@/hooks/use-auth-guard'
import { useAgent, useRuntimes, useUpdateAgent } from '@/hooks/use-api'
import { errorMessage } from '@/api/client'
import type { Agent, AgentRuntime, RuntimeModel } from '@/api/types'
import './index.scss'

function currentRuntimeOf(agent: Agent | undefined, runtimes: AgentRuntime[]): AgentRuntime | undefined {
  if (!agent) return undefined
  return runtimes.find((r) => r.id === agent.runtime_id)
}

function buildModelOptions(runtime: AgentRuntime | undefined): RuntimeModel[] {
  return runtime?.models ?? []
}

interface RuntimePickerSheetProps {
  runtimes: AgentRuntime[]
  currentId?: string
  open: boolean
  onClose: () => void
  onPick: (runtime: AgentRuntime) => void
}

function RuntimePickerSheet({ runtimes, currentId, open, onClose, onPick }: RuntimePickerSheetProps) {
  const onlineRuntimes = runtimes.filter((r) => r.status === 'online')
  const offlineRuntimes = runtimes.filter((r) => r.status === 'offline')

  return (
    <BottomSheet visible={open} title='选择运行时' subtitle='运行时决定 AI 工具和可用模型' onClose={onClose}>
      <ScrollView scrollY className='runtime-sheet__scroll'>
        {onlineRuntimes.length === 0 ? (
          <Text className='runtime-sheet__empty'>
            没有在线的运行时。请在网页端连接守护进程，或等已连接的电脑上线。
          </Text>
        ) : null}

        {onlineRuntimes.length > 0 ? (
          <View className='runtime-sheet__section-label'>
            <Text>在线</Text>
          </View>
        ) : null}
        {onlineRuntimes.map((runtime) => (
          <RuntimePickerRow
            key={runtime.id}
            runtime={runtime}
            selected={runtime.id === currentId}
            onClick={() => {
              onPick(runtime)
              onClose()
            }}
          />
        ))}

        {offlineRuntimes.length > 0 ? (
          <View className='runtime-sheet__section-label'>
            <Text>离线</Text>
          </View>
        ) : null}
        {offlineRuntimes.map((runtime) => (
          <RuntimePickerRow
            key={runtime.id}
            runtime={runtime}
            selected={runtime.id === currentId}
            disabled
            onClick={() => {}}
          />
        ))}
      </ScrollView>
    </BottomSheet>
  )
}

function RuntimePickerRow({
  runtime,
  selected,
  disabled,
  onClick,
}: {
  runtime: AgentRuntime
  selected?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <View
      className={`runtime-sheet__row ${disabled ? 'is-disabled' : ''}`}
      onClick={disabled ? undefined : onClick}
    >
      <View className='runtime-sheet__row-left'>
        <Text className='runtime-sheet__row-name'>
          {runtime.custom_name || runtime.name}
        </Text>
        <Text className='runtime-sheet__row-provider'>{runtime.provider}</Text>
      </View>
      {selected ? (
        <Text className='runtime-sheet__row-check'>✓</Text>
      ) : null}
      {disabled ? (
        <Text className='runtime-sheet__row-offline'>离线</Text>
      ) : null}
    </View>
  )
}

interface ModelPickerSheetProps {
  modelOptions: RuntimeModel[]
  currentValue: string | null | undefined
  open: boolean
  onClose: () => void
  onPick: (value: string | null) => void
}

function ModelPickerSheet({
  modelOptions,
  currentValue,
  open,
  onClose,
  onPick,
}: ModelPickerSheetProps) {
  if (modelOptions.length === 0) {
    return (
      <BottomSheet visible={open} title='选择模型' subtitle='该运行时使用默认模型' onClose={onClose}>
        <Text className='model-sheet__empty'>
          该运行时没有暴露可选模型，智能体会使用运行时的默认模型。
        </Text>
        <View
          className='model-sheet__use-default'
          onClick={() => {
            onPick(null)
            onClose()
          }}
        >
          <Text className='model-sheet__use-default-text'>使用默认</Text>
        </View>
      </BottomSheet>
    )
  }

  return (
    <BottomSheet visible={open} title='选择模型' onClose={onClose}>
      <ScrollView scrollY className='model-sheet__scroll'>
        <View
          className={`model-sheet__row ${!currentValue ? 'is-selected' : ''}`}
          onClick={() => {
            onPick(null)
            onClose()
          }}
        >
          <View className='model-sheet__row-main'>
            <Text className='model-sheet__row-name'>运行时默认</Text>
            <Text className='model-sheet__row-hint'>未指定时使用运行时配置的默认模型</Text>
          </View>
          {!currentValue ? <Text className='model-sheet__row-check'>✓</Text> : null}
        </View>

        {modelOptions.map((model) => (
          <View
            key={model.id}
            className={`model-sheet__row ${currentValue === model.id ? 'is-selected' : ''}`}
            onClick={() => {
              onPick(model.id)
              onClose()
            }}
          >
            <View className='model-sheet__row-main'>
              <Text className='model-sheet__row-name'>
                {model.label}
                {model.default ? <Text className='model-sheet__row-default-tag'> 默认</Text> : null}
              </Text>
              {model.provider ? (
                <Text className='model-sheet__row-hint'>{model.provider}</Text>
              ) : null}
            </View>
            {currentValue === model.id ? <Text className='model-sheet__row-check'>✓</Text> : null}
          </View>
        ))}
      </ScrollView>
    </BottomSheet>
  )
}

export default function AgentDetailPage() {
  const status = useAuthGuard()
  const router = useRouter()
  const agentId = router.params.id || ''

  const agentQuery = useAgent(agentId)
  const runtimesQuery = useRuntimes()
  const updateAgent = useUpdateAgent()

  const [runtimeSheetOpen, setRuntimeSheetOpen] = useState(false)
  const [modelSheetOpen, setModelSheetOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  const agent = agentQuery.data
  const runtimes = runtimesQuery.data ?? []

  const currentRuntime = currentRuntimeOf(agent, runtimes)

  const modelOptions = useMemo(
    () => buildModelOptions(currentRuntime),
    [currentRuntime],
  )

  const displayRuntimeName = agent
    ? (currentRuntime?.custom_name || currentRuntime?.name || agent.runtime_id)
    : '加载中…'

  const displayModel = () => {
    if (!agent) return '加载中…'
    if (!agent.model) return '运行时默认'
    const matched = modelOptions.find((m) => m.id === agent.model)
    return matched?.label ?? agent.model
  }

  const handlePickRuntime = async (runtime: AgentRuntime) => {
    if (!agent) return
    setSaving(true)
    try {
      // When changing runtime, model override may no longer be valid — let
      // backend validate and drop if it doesn't fit rather than guessing.
      await updateAgent.mutateAsync({
        id: agent.id,
        data: { runtime_id: runtime.id },
      })
      Taro.showToast({ title: '已更换运行时', icon: 'none' })
    } catch {
      // Error toast surfaced by the mutation hook.
    } finally {
      setSaving(false)
    }
  }

  const handlePickModel = async (value: string | null) => {
    if (!agent) return
    setSaving(true)
    try {
      await updateAgent.mutateAsync({
        id: agent.id,
        data: { model: value ?? '' },
      })
      Taro.showToast({ title: '已更新模型', icon: 'none' })
    } catch {
      // Noop — toast in hook.
    } finally {
      setSaving(false)
    }
  }

  const isLoading = agentQuery.isLoading || runtimesQuery.isLoading

  return (
    <View className='agent-detail'>
      <SubPageHeader title='智能体设置' subtitle={agent?.name || '加载中…'} />

      {agentQuery.isError ? (
        <InlineError
          message={errorMessage(agentQuery.error)}
          onRetry={() => void agentQuery.refetch()}
        />
      ) : null}

      {isLoading && !agent ? <Spinner label='加载中…' /> : null}

      {agent ? (
        <ScrollView className='agent-detail__scroll' scrollY>
          <View className='agent-detail__header'>
            <Avatar src={agent.avatar_url} name={agent.name} size='lg' />
            <View className='agent-detail__head-main'>
              <Text className='agent-detail__name'>{agent.name}</Text>
              {agent.description ? (
                <Text className='agent-detail__desc'>{agent.description}</Text>
              ) : null}
              {agent.runtime_bound === false ? (
                <Text className='agent-detail__warn'>未绑定运行时</Text>
              ) : currentRuntime?.status === 'offline' ? (
                <Text className='agent-detail__warn'>运行时离线</Text>
              ) : (
                <Text className='agent-detail__online'>● 在线</Text>
              )}
            </View>
          </View>

          <View className='agent-detail__section'>
            <Text className='agent-detail__section-title'>运行时 & 模型</Text>

            <View
              className='agent-detail__row'
              onClick={() => !saving && setRuntimeSheetOpen(true)}
            >
              <Text className='agent-detail__row-label'>运行时</Text>
              <View className='agent-detail__row-right'>
                <Text className='agent-detail__row-value'>{displayRuntimeName}</Text>
                <Text className='agent-detail__row-chevron'>›</Text>
              </View>
            </View>

            <View
              className='agent-detail__row'
              onClick={() => !saving && setModelSheetOpen(true)}
            >
              <Text className='agent-detail__row-label'>模型</Text>
              <View className='agent-detail__row-right'>
                <Text className='agent-detail__row-value'>{displayModel()}</Text>
                <Text className='agent-detail__row-chevron'>›</Text>
              </View>
            </View>
          </View>

          {saving ? (
            <View className='agent-detail__saving'>
              <Spinner label='保存中…' />
            </View>
          ) : null}

          <View className='agent-detail__bottom-space' />
        </ScrollView>
      ) : null}

      <RuntimePickerSheet
        runtimes={runtimes}
        currentId={agent?.runtime_id}
        open={runtimeSheetOpen}
        onClose={() => setRuntimeSheetOpen(false)}
        onPick={handlePickRuntime}
      />

      <ModelPickerSheet
        modelOptions={modelOptions}
        currentValue={agent?.model ?? null}
        open={modelSheetOpen}
        onClose={() => setModelSheetOpen(false)}
        onPick={handlePickModel}
      />
    </View>
  )
}
