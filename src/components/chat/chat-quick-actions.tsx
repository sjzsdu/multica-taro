import { useState } from 'react'
import { ScrollView, Text, View } from '@tarojs/components'
import './chat-quick-actions.scss'

export type ChatQuickAction = {
  label: string
  prompt: string
  primary?: boolean
}

/** Suggested follow-ups shown under a chat message; at most three are rendered. */
export function ChatQuickActions({
  actions,
  disabled = false,
  onPick,
}: {
  actions: ChatQuickAction[]
  disabled?: boolean
  onPick: (prompt: string) => void | Promise<unknown>
}) {
  const [pending, setPending] = useState(false)
  const blocked = disabled || pending

  if (actions.length === 0) return null

  const handlePick = async (action: ChatQuickAction) => {
    if (blocked) return
    setPending(true)
    try {
      await onPick(action.prompt)
    } catch {
      // The send path owns its error UI; keep the pills usable for a retry.
    } finally {
      setPending(false)
    }
  }

  return (
    <ScrollView scrollX scrollWithAnimation className='chat-quick-actions'>
      <View className='chat-quick-actions__track'>
        {actions.slice(0, 3).map((action, index) => (
          <View
            key={`${action.label}-${index}`}
            className={`chat-quick-actions__pill ${
              action.primary ? 'is-primary' : ''
            } ${blocked ? 'is-disabled' : ''}`}
            onClick={() => {
              void handlePick(action)
            }}
          >
            <Text className='chat-quick-actions__label'>{action.label}</Text>
            {action.primary ? (
              <Text className='chat-quick-actions__arrow'>↗</Text>
            ) : null}
          </View>
        ))}
      </View>
    </ScrollView>
  )
}
