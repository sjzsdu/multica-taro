import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { View, Text } from '@tarojs/components'
import { useUnreadCount } from '@/hooks/use-api'
import { useChatUnreadCount } from '@/hooks/use-chat'
import { useAuthStore } from '@/stores/auth-store'
import './tab-badge.scss'

/**
 * H5 does not implement `Taro.setTabBarBadge` (the H5 tab bar never listens
 * for the event), so unread counts are drawn manually over the first two tabs.
 *
 * The badges are portaled to `document.body`: rendering them inside the page
 * panel puts them in the panel's overflow/stacking context, where the tab bar
 * (with its backdrop-filter layer) can cover part of the number.
 */
export function TabBadge() {
  const authed = useAuthStore((state) => state.status === 'authenticated')
  const { data: inboxCount } = useUnreadCount()
  const { data: chatCount } = useChatUnreadCount()
  const [host, setHost] = useState<HTMLElement | null>(null)

  useEffect(() => {
    setHost(document.body)
  }, [])

  if (!authed || !host) {
    return null
  }

  return createPortal(
    <>
      {typeof inboxCount === 'number' && inboxCount > 0 && (
        <View className='tab-badge tab-badge--inbox'>
          <Text className='tab-badge__text'>
            {inboxCount > 99 ? '99+' : inboxCount}
          </Text>
        </View>
      )}
      {typeof chatCount === 'number' && chatCount > 0 && (
        <View className='tab-badge tab-badge--chat'>
          <Text className='tab-badge__text'>
            {chatCount > 99 ? '99+' : chatCount}
          </Text>
        </View>
      )}
    </>,
    host,
  )
}
