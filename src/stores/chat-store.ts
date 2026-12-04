import { create } from 'zustand'
import Taro from '@tarojs/taro'
import type { Attachment } from '@/api/types'
import { useChatRunStore } from '@/stores/chat-run-store'
import { useWorkspaceStore } from '@/stores/workspace-store'

/** Draft key used before a chat session has been created. */
export const NEW_SESSION_DRAFT_KEY = '__new__'

export interface ChatDraft {
  text: string
  attachments: Attachment[]
}

interface PersistedChatUi {
  drafts: Record<string, ChatDraft>
  selectedAgentId: string | null
}

interface ChatState {
  activeSessionId: string | null
  selectedAgentId: string | null
  drafts: Record<string, ChatDraft>
  setActiveSession: (sessionId: string | null) => void
  setSelectedAgent: (agentId: string | null) => void
  setDraft: (sessionId: string, draft: ChatDraft) => void
  clearDraft: (sessionId: string) => void
  pruneDrafts: (ids: string[]) => void
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function storageKeyFor(slug: string | null): string {
  return `chat_ui_v1:${slug ?? 'default'}`
}

function currentStorageKey(): string {
  return storageKeyFor(useWorkspaceStore.getState().currentSlug)
}

function normalizeDraft(value: unknown): ChatDraft | null {
  if (!isRecord(value)) return null
  return {
    text: typeof value.text === 'string' ? value.text : '',
    attachments: Array.isArray(value.attachments) ? (value.attachments as Attachment[]) : [],
  }
}

function readPersistedChatUi(key: string): PersistedChatUi {
  try {
    const raw = Taro.getStorageSync(key)
    if (!raw) return { drafts: {}, selectedAgentId: null }

    const value: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!isRecord(value)) return { drafts: {}, selectedAgentId: null }

    const drafts: Record<string, ChatDraft> = {}
    if (isRecord(value.drafts)) {
      for (const [sessionId, entry] of Object.entries(value.drafts)) {
        const draft = normalizeDraft(entry)
        if (draft) drafts[sessionId] = draft
      }
    }

    return {
      drafts,
      selectedAgentId: typeof value.selectedAgentId === 'string' ? value.selectedAgentId : null,
    }
  } catch {
    return { drafts: {}, selectedAgentId: null }
  }
}

/** Persist only the parts of the UI state that should survive a reload. */
function persistChatUi(drafts: Record<string, ChatDraft>, selectedAgentId: string | null): void {
  try {
    const payload: PersistedChatUi = { drafts, selectedAgentId }
    Taro.setStorageSync(currentStorageKey(), payload)
  } catch {
    // Storage is best effort; a failed write must not break composing a message.
  }
}

const initialUi = readPersistedChatUi(currentStorageKey())

export const useChatStore = create<ChatState>((set, get) => ({
  activeSessionId: null,
  selectedAgentId: initialUi.selectedAgentId,
  drafts: initialUi.drafts,

  setActiveSession: (sessionId) => {
    set({ activeSessionId: sessionId })
  },

  setSelectedAgent: (agentId) => {
    set({ selectedAgentId: agentId })
    persistChatUi(get().drafts, agentId)
  },

  setDraft: (sessionId, draft) => {
    const drafts = { ...get().drafts, [sessionId]: draft }
    set({ drafts })
    persistChatUi(drafts, get().selectedAgentId)
  },

  clearDraft: (sessionId) => {
    if (!(sessionId in get().drafts)) return
    const drafts = { ...get().drafts }
    delete drafts[sessionId]
    set({ drafts })
    persistChatUi(drafts, get().selectedAgentId)
  },

  pruneDrafts: (ids) => {
    const keep = new Set(ids)
    keep.add(NEW_SESSION_DRAFT_KEY)

    const current = get().drafts
    const entries = Object.entries(current).filter(([sessionId]) => keep.has(sessionId))
    if (entries.length === Object.keys(current).length) return

    const drafts = Object.fromEntries(entries) as Record<string, ChatDraft>
    set({ drafts })
    persistChatUi(drafts, get().selectedAgentId)
  },
}))

// Drafts are scoped by workspace. Reload them when the active slug changes so
// switching workspaces never carries a draft (or agent) across the boundary.
let loadedStorageKey = currentStorageKey()

useWorkspaceStore.subscribe((state) => {
  const key = storageKeyFor(state.currentSlug)
  if (key === loadedStorageKey) return
  loadedStorageKey = key

  // Run transcripts belong to the workspace that streamed them.
  useChatRunStore.getState().resetAll()

  const persisted = readPersistedChatUi(key)
  useChatStore.setState({
    activeSessionId: null,
    selectedAgentId: persisted.selectedAgentId,
    drafts: persisted.drafts,
  })
})
