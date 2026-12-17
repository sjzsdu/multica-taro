import { View, Text, ScrollView } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { Avatar, SubPageHeader } from '@/components/ui'
import { useAuthGuard } from '@/hooks/use-auth-guard'
import { MAX_REMEMBERED_ACCOUNTS, useAuthStore } from '@/stores/auth-store'
import './index.scss'

export default function AccountsPage() {
  useAuthGuard()
  const accounts = useAuthStore((state) => state.accounts)
  const activeUserId = useAuthStore((state) => state.activeUserId)
  const switchAccount = useAuthStore((state) => state.switchAccount)
  const removeAccount = useAuthStore((state) => state.removeAccount)
  const logoutAll = useAuthStore((state) => state.logoutAll)

  const goInboxLater = () => {
    setTimeout(() => void Taro.reLaunch({ url: '/pages/inbox/index' }), 300)
  }

  const handleSwitch = (userId: string) => {
    if (userId === activeUserId) {
      void Taro.navigateBack()
      return
    }
    if (!switchAccount(userId)) return
    Taro.showToast({ title: '已切换账号', icon: 'none' })
    goInboxLater()
  }

  const handleRemove = async (userId: string) => {
    const target = accounts.find((account) => account.userId === userId)
    const isActive = userId === activeUserId
    const result = await Taro.showModal({
      title: isActive ? '退出当前账号' : '移除账号',
      content: isActive
        ? accounts.length > 1
          ? '退出后会自动切换到其他已登录账号。'
          : '退出后需要重新用邮箱验证码登录。'
        : `将 ${target?.user.email ?? '该账号'} 的登录状态从本机移除？`,
      confirmText: isActive ? '退出' : '移除',
      confirmColor: '#D92D20',
    })
    if (!result.confirm) return

    await removeAccount(userId)
    if (useAuthStore.getState().status === 'guest') {
      void Taro.reLaunch({ url: '/pages/login/index' })
      return
    }
    if (isActive) {
      Taro.showToast({ title: '已切换账号', icon: 'none' })
      goInboxLater()
      return
    }
    Taro.showToast({ title: '已移除账号', icon: 'none' })
  }

  const handleAdd = () => {
    if (accounts.length >= MAX_REMEMBERED_ACCOUNTS) {
      Taro.showToast({ title: `最多保留 ${MAX_REMEMBERED_ACCOUNTS} 个账号`, icon: 'none' })
      return
    }
    void Taro.navigateTo({ url: '/pages/login/index?mode=add' })
  }

  const handleLogoutAll = async () => {
    const result = await Taro.showModal({
      title: '退出全部账号',
      content: '所有已登录账号都会从本机移除，之后需要重新用验证码登录。',
      confirmText: '全部退出',
      confirmColor: '#D92D20',
    })
    if (!result.confirm) return
    await logoutAll()
    void Taro.reLaunch({ url: '/pages/login/index' })
  }

  return (
    <View className='accounts'>
      <SubPageHeader title='切换账号' subtitle='本机已登录的邮箱账号' />
      <ScrollView className='accounts__scroll' scrollY>
        <Text className='accounts__intro'>
          点按账号即可切换，无需重新输入验证码。登录凭据仅保存在本机。
        </Text>

        <View className='accounts__list'>
          {accounts.map((account) => {
            const active = account.userId === activeUserId
            return (
              <View
                key={account.userId}
                className={`accounts__item ${active ? 'is-active' : ''}`}
                onClick={() => handleSwitch(account.userId)}
              >
                <Avatar
                  src={account.user.avatar_url}
                  name={account.user.name || account.user.email}
                  size='md'
                />
                <View className='accounts__info'>
                  <Text className='accounts__name'>{account.user.name || '未命名用户'}</Text>
                  <Text className='accounts__email'>{account.user.email}</Text>
                </View>
                <View className='accounts__right'>
                  {active ? <Text className='accounts__badge'>当前</Text> : null}
                  <Text
                    className={`accounts__action ${active ? 'is-danger' : ''}`}
                    onClick={(event) => {
                      event.stopPropagation()
                      void handleRemove(account.userId)
                    }}
                  >
                    {active ? '退出' : '移除'}
                  </Text>
                </View>
              </View>
            )
          })}
        </View>

        <View className='accounts__add' onClick={handleAdd}>
          <Text className='accounts__add-text'>+ 添加其他账号</Text>
        </View>

        {accounts.length > 1 ? (
          <View className='accounts__logout-all' onClick={() => void handleLogoutAll()}>
            <Text className='accounts__logout-all-text'>退出全部账号</Text>
          </View>
        ) : null}

        <Text className='accounts__footnote'>
          最多保留 {MAX_REMEMBERED_ACCOUNTS} 个账号，超出的会被最久未使用的替换。验证码登录的会话过期后，切回该账号时仍需重新验证。
        </Text>
        <View className='accounts__bottom-space' />
      </ScrollView>
    </View>
  )
}
