import { create } from 'zustand'
import type { TaskMessagePayload } from '@/api/types'

/** Keep the live transcript bounded; older streamed chunks are dropped. */
const MAX_RUN_MESSAGES = 200

interface ChatRunState {
  runs: Record<string, TaskMessagePayload[]>
  pushRunMessage: (taskId: string, payload: TaskMessagePayload) => void
  clearRun: (taskId: string) => void
  resetAll: () => void
}

export const useChatRunStore = create<ChatRunState>((set) => ({
  runs: {},

  pushRunMessage: (taskId, payload) => {
    set((state) => {
      const current = state.runs[taskId] ?? []
      if (current.some((message) => message.seq === payload.seq)) return state

      const next = [...current, payload]
      return {
        runs: {
          ...state.runs,
          [taskId]: next.length > MAX_RUN_MESSAGES ? next.slice(-MAX_RUN_MESSAGES) : next,
        },
      }
    })
  },

  clearRun: (taskId) => {
    set((state) => {
      if (!(taskId in state.runs)) return state
      const runs = { ...state.runs }
      delete runs[taskId]
      return { runs }
    })
  },

  resetAll: () => {
    set({ runs: {} })
  },
}))
