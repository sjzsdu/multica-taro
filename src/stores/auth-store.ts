import { create } from 'zustand'
import Taro from '@tarojs/taro'
import type { User, Workspace } from '@/api/types'
import * as authApi from '@/api/endpoints/auth'
import { resetApiClient, setUnauthorizedHandler } from '@/api'
import { MOCK_USER, USE_MOCK } from '@/api/mock'
import { queryClient } from '@/utils/query-client'
import { useWorkspaceStore } from '@/stores/workspace-store'

const TOKEN_KEY = 'auth_token'
const USER_KEY = 'auth_user'
const ACCOUNTS_KEY = 'auth_accounts'
const ACTIVE_ACCOUNT_KEY = 'auth_active_account'
const SLUG_KEY = 'workspace_slug'
const WORKSPACE_KEY = 'current_workspace'

/** Tokens live in local storage, so keep the remembered set small. */
export const MAX_REMEMBERED_ACCOUNTS = 5

export type AuthStatus = 'loading' | 'authenticated' | 'guest'
export type LogoutOutcome = 'switched' | 'signed-out'

/**
 * One sign-in remembered on this device. Tokens are still mirrored into the
 * legacy single-slot keys (`auth_token` / `auth_user`) for the active account,
 * so the API client and workspace store keep reading a single source.
 */
export interface AccountSession {
  userId: string
  user: User
  token: string
  workspaceSlug: string | null
  workspace: Workspace | null
  lastUsedAt: number
}

interface AuthState {
  user: User | null
  token: string | null
  status: AuthStatus
  accounts: AccountSession[]
  activeUserId: string | null
  login: (email: string, code: string) => Promise<void>
  sendCode: (email: string) => Promise<void>
  switchAccount: (userId: string) => boolean
  removeAccount: (userId: string) => Promise<void>
  logout: () => Promise<LogoutOutcome>
  logoutAll: () => Promise<void>
  expireActiveSession: () => boolean
  refreshUser: () => Promise<void>
  refreshUserRecord: (user: User) => void
  init: () => Promise<void>
  clearSession: () => void
}

function readStoredUser(): User | null {
  try {
    const value = Taro.getStorageSync(USER_KEY)
    if (!value) return null
    return typeof value === 'string' ? (JSON.parse(value) as User) : (value as User)
  } catch {
    return null
  }
}

function readAccounts(): AccountSession[] {
  try {
    const value = Taro.getStorageSync(ACCOUNTS_KEY)
    if (!value) return []
    const parsed = typeof value === 'string' ? JSON.parse(value) : value
    if (!Array.isArray(parsed)) return []
    return (parsed as AccountSession[]).filter(
      (entry) => entry && typeof entry.userId === 'string' && typeof entry.token === 'string',
    )
  } catch {
    return []
  }
}

function writeAccounts(accounts: AccountSession[]): void {
  Taro.setStorageSync(ACCOUNTS_KEY, accounts)
}

function readStoredWorkspace(): Workspace | null {
  try {
    const value = Taro.getStorageSync(WORKSPACE_KEY)
    if (!value) return null
    return typeof value === 'string' ? (JSON.parse(value) as Workspace) : (value as Workspace)
  } catch {
    return null
  }
}

function sortByRecent(accounts: AccountSession[]): AccountSession[] {
  return [...accounts].sort((a, b) => b.lastUsedAt - a.lastUsedAt)
}

function toAccount(user: User, token: string, lastUsedAt: number): AccountSession {
  return {
    userId: user.id,
    user,
    token,
    workspaceSlug: null,
    workspace: null,
    lastUsedAt,
  }
}

/** Points the single-slot mirrors at `account` and resets request-scoped state. */
function activate(account: AccountSession): void {
  Taro.setStorageSync(TOKEN_KEY, account.token)
  Taro.setStorageSync(USER_KEY, account.user)
  Taro.setStorageSync(ACTIVE_ACCOUNT_KEY, account.userId)

  if (account.workspaceSlug) Taro.setStorageSync(SLUG_KEY, account.workspaceSlug)
  else Taro.removeStorageSync(SLUG_KEY)
  if (account.workspace) Taro.setStorageSync(WORKSPACE_KEY, account.workspace)
  else Taro.removeStorageSync(WORKSPACE_KEY)

  resetApiClient()
  queryClient.clear()
  useWorkspaceStore.getState().init()
}

/**
 * Loads remembered accounts, migrating a pre-multi-account install (only the
 * single-slot keys exist) into a one-account list.
 */
function readSessions(): { accounts: AccountSession[]; activeUserId: string | null } {
  let accounts = readAccounts()
  let activeUserId = (Taro.getStorageSync(ACTIVE_ACCOUNT_KEY) as string) || null

  if (accounts.length === 0) {
    const token = (Taro.getStorageSync(TOKEN_KEY) as string) || null
    const legacyUser = readStoredUser()
    if (token && legacyUser) {
      accounts = [
        {
          ...toAccount(legacyUser, token, Date.now()),
          workspaceSlug: (Taro.getStorageSync(SLUG_KEY) as string) || null,
          workspace: readStoredWorkspace(),
        },
      ]
      activeUserId = legacyUser.id
      writeAccounts(accounts)
      Taro.setStorageSync(ACTIVE_ACCOUNT_KEY, activeUserId)
    }
  }

  if (activeUserId && !accounts.some((account) => account.userId === activeUserId)) {
    activeUserId = sortByRecent(accounts)[0]?.userId ?? null
  }

  return { accounts, activeUserId }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: null,
  status: 'loading',
  accounts: [],
  activeUserId: null,

  init: async () => {
    // Development mode: skip the whole login flow and run against mock data.
    if (USE_MOCK) {
      const account = toAccount(MOCK_USER, 'mock-token', Date.now())
      set({
        accounts: [account],
        activeUserId: account.userId,
        token: account.token,
        user: MOCK_USER,
        status: 'authenticated',
      })
      return
    }

    const { accounts, activeUserId } = readSessions()
    const active =
      accounts.find((account) => account.userId === activeUserId) ??
      sortByRecent(accounts)[0] ??
      null

    if (!active) {
      set({ accounts, activeUserId: null, status: 'guest', token: null, user: null })
      return
    }

    // Repair a missing mirror (e.g. the single-slot keys were cleared while the
    // account list survived) so the API client still sees this token.
    if (!(Taro.getStorageSync(TOKEN_KEY) as string)) activate(active)

    // Trust the cached identity for the first paint, then verify in the
    // background. A rejected token lands in onUnauthorized.
    set({
      accounts,
      activeUserId: active.userId,
      token: active.token,
      user: active.user,
      status: 'authenticated',
    })

    try {
      const user = await authApi.getMe()
      get().refreshUserRecord(user)
    } catch {
      if (!get().token) return
      // Network failures should not eject a valid session; only a token the
      // server refused is worth clearing. 401 already fired onUnauthorized.
      set((state) => ({ status: state.user ? 'authenticated' : 'guest' }))
    }
  },

  sendCode: async (email: string) => {
    await authApi.sendCode(email)
  },

  login: async (email: string, code: string) => {
    const res = await authApi.verifyCode(email, code)
    const state = get()
    const { currentSlug, currentWorkspace } = useWorkspaceStore.getState()
    const now = Date.now()

    // Snapshot the outgoing account's workspace so switching back restores it,
    // then upsert the account that just signed in.
    const previous = state.accounts
      .filter((account) => account.userId !== res.user.id)
      .map((account) =>
        account.userId === state.activeUserId
          ? { ...account, workspaceSlug: currentSlug, workspace: currentWorkspace }
          : account,
      )
    const existing = state.accounts.find((account) => account.userId === res.user.id)
    // Re-signing into the active account should keep whatever workspace is on
    // screen; a brand-new account starts without one and bootstraps later.
    const reused = existing?.userId === state.activeUserId
    const account: AccountSession = {
      ...toAccount(res.user, res.token, now),
      workspaceSlug: existing ? (reused ? currentSlug : existing.workspaceSlug) : null,
      workspace: existing ? (reused ? currentWorkspace : existing.workspace) : null,
    }
    const accounts = sortByRecent([account, ...previous]).slice(0, MAX_REMEMBERED_ACCOUNTS)

    writeAccounts(accounts)
    activate(account)
    set({
      accounts,
      activeUserId: account.userId,
      token: account.token,
      user: res.user,
      status: 'authenticated',
    })
  },

  refreshUser: async () => {
    const user = await authApi.getMe()
    get().refreshUserRecord(user)
  },

  switchAccount: (userId: string) => {
    const state = get()
    if (userId === state.activeUserId) return false

    const target = state.accounts.find((account) => account.userId === userId)
    if (!target) return false

    const { currentSlug, currentWorkspace } = useWorkspaceStore.getState()
    const now = Date.now()
    const accounts = sortByRecent(
      state.accounts.map((account) => {
        if (account.userId === state.activeUserId) {
          return { ...account, workspaceSlug: currentSlug, workspace: currentWorkspace }
        }
        if (account.userId === userId) return { ...account, lastUsedAt: now }
        return account
      }),
    )
    const next = accounts.find((account) => account.userId === userId) as AccountSession

    writeAccounts(accounts)
    activate(next)
    set({
      accounts,
      activeUserId: next.userId,
      token: next.token,
      user: next.user,
      status: 'authenticated',
    })
    return true
  },

  removeAccount: async (userId: string) => {
    if (userId === get().activeUserId) {
      await get().logout()
      return
    }

    const accounts = get().accounts.filter((account) => account.userId !== userId)
    writeAccounts(accounts)
    set({ accounts })
  },

  logout: async () => {
    const state = get()
    if (!state.activeUserId) {
      get().clearSession()
      return 'signed-out'
    }

    try {
      await authApi.logout()
    } catch {
      // The local session is what matters; the server call is best effort.
    }

    const accounts = state.accounts.filter(
      (account) => account.userId !== state.activeUserId,
    )
    writeAccounts(accounts)

    const next = sortByRecent(accounts)[0]
    if (next) {
      activate(next)
      set({
        accounts,
        activeUserId: next.userId,
        token: next.token,
        user: next.user,
        status: 'authenticated',
      })
      return 'switched'
    }

    Taro.removeStorageSync(ACTIVE_ACCOUNT_KEY)
    useWorkspaceStore.getState().clear()
    get().clearSession()
    set({ accounts: [] })
    return 'signed-out'
  },

  logoutAll: async () => {
    try {
      await authApi.logout()
    } catch {
      // Same best-effort rule as `logout`.
    }
    writeAccounts([])
    Taro.removeStorageSync(ACCOUNTS_KEY)
    Taro.removeStorageSync(ACTIVE_ACCOUNT_KEY)
    useWorkspaceStore.getState().clear()
    get().clearSession()
    set({ accounts: [], activeUserId: null })
  },

  expireActiveSession: () => {
    const state = get()
    const accounts = state.accounts.filter(
      (account) => account.userId !== state.activeUserId,
    )
    writeAccounts(accounts)

    const next = sortByRecent(accounts)[0]
    if (next) {
      activate(next)
      set({
        accounts,
        activeUserId: next.userId,
        token: next.token,
        user: next.user,
        status: 'authenticated',
      })
      return true
    }

    Taro.removeStorageSync(ACTIVE_ACCOUNT_KEY)
    useWorkspaceStore.getState().clear()
    get().clearSession()
    set({ accounts: [], activeUserId: null })
    return false
  },

  clearSession: () => {
    Taro.removeStorageSync(TOKEN_KEY)
    Taro.removeStorageSync(USER_KEY)
    resetApiClient()
    queryClient.clear()
    set({ token: null, user: null, status: 'guest', activeUserId: null })
  },

  refreshUserRecord: (user: User) => {
    Taro.setStorageSync(USER_KEY, user)
    const accounts = get().accounts.map((account) =>
      account.userId === user.id ? { ...account, user } : account,
    )
    writeAccounts(accounts)
    set({ user, accounts, status: 'authenticated' })
  },
}))

/** Wire the API client's 401 path to the auth store (called once at boot). */
export function installAuthInterceptor(): void {
  setUnauthorizedHandler(() => {
    const state = useAuthStore.getState()
    if (!state.token) return

    // Drop the rejected token. If another account is remembered, fall back to
    // it instead of forcing a fresh verification-code login.
    const switched = state.expireActiveSession()
    if (switched) {
      Taro.reLaunch({ url: '/pages/inbox/index' })
      return
    }
    Taro.reLaunch({ url: '/pages/login/index' })
  })
}
