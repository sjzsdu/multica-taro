import { useEffect, useState } from 'react'
import { Text, View } from '@tarojs/components'
import type { ChatPendingTask, TaskMessagePayload } from '@/api/types'
import { formatElapsedSecs } from '@/utils/chat-format'
import './chat-run-status.scss'

interface ChatRunStatusProps {
  pendingTask: ChatPendingTask | null | undefined
  /** Task start time, as a millisecond timestamp or ISO date string. */
  startedAt?: number | string | null
  runMessages?: readonly TaskMessagePayload[]
}

const TOOL_LABELS: Record<string, string> = {
  bash: '执行命令',
  exec: '执行命令',
  read: '读取文件',
  glob: '读取文件',
  grep: '搜索代码',
  write: '修改文件',
  edit: '修改文件',
  multi_edit: '修改文件',
  multiedit: '修改文件',
  web_search: '联网搜索',
  websearch: '联网搜索',
}

function toTimestamp(value: number | string | null | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value) {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function latestToolUse(messages: readonly TaskMessagePayload[]): TaskMessagePayload | null {
  let latest: TaskMessagePayload | null = null
  for (const message of messages) {
    if (message.type !== 'tool_use') continue
    if (!latest || message.seq >= latest.seq) latest = message
  }
  return latest
}

function statusLabel(
  status: string | undefined,
  messages: readonly TaskMessagePayload[],
): string {
  if (status === 'waiting_local_directory') return '等待本地目录'
  if (status === 'queued') return '排队中'

  const tool = latestToolUse(messages)?.tool
  if (tool) {
    const label = TOOL_LABELS[tool.toLowerCase()]
    if (label) return label
  }
  return '运行中'
}

export function ChatRunStatus({ pendingTask, startedAt, runMessages = [] }: ChatRunStatusProps) {
  if (!pendingTask?.task_id) return null
  return (
    <ActiveChatRunStatus
      key={pendingTask.task_id}
      pendingTask={pendingTask}
      startedAt={startedAt}
      runMessages={runMessages}
    />
  )
}

function ActiveChatRunStatus({ pendingTask, startedAt, runMessages = [] }: ChatRunStatusProps) {
  const [anchorMs] = useState(
    () =>
      toTimestamp(startedAt) ??
      toTimestamp(pendingTask?.created_at) ??
      Date.now(),
  )
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  const elapsedSec = Math.max(0, Math.floor((now - anchorMs) / 1000))
  const label = statusLabel(pendingTask?.status, runMessages)
  const tone =
    pendingTask?.status === 'waiting_local_directory'
      ? 'waiting'
      : pendingTask?.status === 'queued'
        ? 'queued'
        : 'running'

  return (
    <View className='chat-run-status'>
      <View className={`chat-run-status__dot chat-run-status__dot--${tone}`} />
      <Text className='chat-run-status__label'>{label}</Text>
      <Text className='chat-run-status__elapsed'>{formatElapsedSecs(elapsedSec)}</Text>
    </View>
  )
}
