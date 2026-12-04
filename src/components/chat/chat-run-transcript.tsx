import { useState } from 'react'
import { Text, View } from '@tarojs/components'
import type { TaskMessagePayload } from '@/api/types'
import './chat-run-transcript.scss'

interface ChatRunTranscriptProps {
  runMessages: readonly TaskMessagePayload[]
  taskId?: string | null
}

const RESULT_LIMIT = 240

function summarizeInput(input: Record<string, unknown> | undefined): string {
  if (!input) return ''

  const pick = (key: string): string | undefined => {
    const value = input[key]
    return typeof value === 'string' && value.length > 0 ? value : undefined
  }

  const short = (value: string): string =>
    value.length > 100 ? `${value.slice(0, 100)}…` : value

  const direct =
    pick('query') ??
    pick('file_path') ??
    pick('path') ??
    pick('pattern') ??
    pick('description')
  if (direct) return short(direct)

  const command = pick('command')
  if (command) return short(command)

  const prompt = pick('prompt')
  if (prompt) return short(prompt)

  for (const value of Object.values(input)) {
    if (typeof value === 'string' && value.length > 0 && value.length < 120) {
      return value
    }
  }
  return ''
}

function toolResultText(item: TaskMessagePayload): string {
  const output = item.output ?? item.content ?? ''
  return output.length > RESULT_LIMIT ? `${output.slice(0, RESULT_LIMIT)}…` : output
}

export function ChatRunTranscript({ runMessages, taskId }: ChatRunTranscriptProps) {
  const scoped = taskId
    ? runMessages.filter((message) => message.task_id === taskId)
    : runMessages
  const steps = scoped
    .filter(
      (message) =>
        message.type === 'tool_use' ||
        message.type === 'tool_result' ||
        message.type === 'error',
    )
    .slice()
    .sort((a, b) => a.seq - b.seq)

  if (steps.length === 0) return null

  return <TranscriptBody key={taskId ?? 'run'} steps={steps} />
}

function TranscriptBody({ steps }: { steps: TaskMessagePayload[] }) {
  const [expanded, setExpanded] = useState(false)

  return (
    <View className={`chat-run-transcript ${expanded ? 'is-open' : ''}`}>
      <View
        className='chat-run-transcript__toggle'
        onClick={() => setExpanded((value) => !value)}
      >
        <View className='chat-run-transcript__chevron' />
        <Text className='chat-run-transcript__title'>{steps.length} 个步骤</Text>
      </View>

      {expanded ? (
        <View className='chat-run-transcript__list'>
          {steps.map((step) => (
            <StepRow key={`${step.task_id}-${step.seq}`} step={step} />
          ))}
        </View>
      ) : null}
    </View>
  )
}

function StepRow({ step }: { step: TaskMessagePayload }) {
  if (step.type === 'tool_use') {
    const summary = summarizeInput(step.input)
    return (
      <View className='chat-run-transcript__row'>
        <Text className='chat-run-transcript__tool'>{step.tool ?? '工具'}</Text>
        {summary ? (
          <Text className='chat-run-transcript__summary'>{summary}</Text>
        ) : null}
      </View>
    )
  }

  if (step.type === 'tool_result') {
    const result = toolResultText(step)
    return (
      <View className='chat-run-transcript__row'>
        <Text className='chat-run-transcript__result-label'>结果</Text>
        <Text className='chat-run-transcript__result'>{result}</Text>
      </View>
    )
  }

  return (
    <View className='chat-run-transcript__row'>
      <Text className='chat-run-transcript__error'>{step.content || '运行出错'}</Text>
    </View>
  )
}
