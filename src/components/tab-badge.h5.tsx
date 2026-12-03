import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { View, Text } from '@tarojs/components'
import { useUnreadCount } from '@/hooks/use-api'
import { useAuthStore } from '@/stores/auth-store'
import './tab-badge.scss'

/**
 * H5 does not implement `Taro.setTabBarBadge` (the H5 tab bar never listens
 * for the event), so the unread count is drawn manually over the first tab.
 *
 * The badge is portaled to `document.body`: rendering it inside the page panel
 * puts it in the panel's overflow/stacking context, where the tab bar (with its
 * backdrop-filter layer) can cover part of the number.
 */
export function TabBadge() {
  const authed = useAuthStore((state) => state.status === 'authenticated')
  const { data: count } = useUnreadCount()
  const [host, setHost] = useState<HTMLElement | null>(null)

  useEffect(() => {
    setHost(document.body)
  }, [])

  if (!authed || !count || count <= 0 || !host) {
    return null
  }

  return createPortal(
    <View className='tab-badge'>
      <Text className='tab-badge__text'>{count > 99 ? '99+' : count}</Text>
    </View>,
    host,
  )
}
