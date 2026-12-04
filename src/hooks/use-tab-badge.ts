import { useEffect } from 'react'
import Taro from '@tarojs/taro'
import { useUnreadCount } from '@/hooks/use-api'
import { useChatUnreadCount } from '@/hooks/use-chat'
import { useAuthStore } from '@/stores/auth-store'

/**
 * Mirrors inbox and chat unread counts onto their respective tabs.
 *
 * `setTabBarBadge` is only valid while a tab page is mounted, so failures are
 * ignored: the effect re-runs on every count change and on login, which is
 * when the tab bar becomes available.
 */
export function useTabBadge(): void {
  const authed = useAuthStore((state) => state.status === 'authenticated')
  const { data: inboxCount } = useUnreadCount()
  const { data: chatCount } = useChatUnreadCount()

  useEffect(() => {
    if (!authed) return
    // H5 renders <TabBadge /> instead: its tab bar ignores the badge event.
    if (process.env.TARO_ENV === 'h5') return

    const sync = async () => {
      const badges = [
        { index: 0, count: inboxCount },
        { index: 1, count: chatCount },
      ]

      for (const { index, count } of badges) {
        try {
          if (count && count > 0) {
            await Taro.setTabBarBadge({
              index,
              text: count > 99 ? '99+' : String(count),
            })
          } else {
            await Taro.removeTabBarBadge({ index })
          }
        } catch {
          // Not on a tab page yet (e.g. login / detail route).
        }
      }
    }

    void sync()
  }, [authed, inboxCount, chatCount])
}
