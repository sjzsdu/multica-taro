import { create } from 'zustand'
import type { TaskMessagePayload } from '@/api/types'

/** Keep the live transcript bounded; older streamed chunks are dropped. */
const MAX_RUN_MESSAGES = 200

/**
 * How many not-yet-claimed runs to hold. Frames are buffered only while a send
 * is waiting for its response, so one entry is the norm; the cap keeps a failed
 * send from parking frames forever.
 */
const MAX_BUFFERED_RUNS = 4

interface ChatRunState {
  runs: Record<string, TaskMessagePayload[]>
  /**
   * Frames of a chat run whose task id is not registered on this client yet —
   * they arrive before the send response names the task. `claimBufferedRun`
   * moves them into `runs` so the first frames are not lost.
   */
  buffered: Record<string, TaskMessagePayload[]>
  pushRunMessage: (taskId: string, payload: TaskMessagePayload) => void
  bufferRunMessage: (taskId: string, payload: TaskMessagePayload) => void
  claimBufferedRun: (taskId: string) => void
  clearRun: (taskId: string) => void
  resetAll: () => void
}

function appendMessage(
  current: TaskMessagePayload[],
  payload: TaskMessagePayload,
): TaskMessagePayload[] {
  const next = [...current, payload]
  return next.length > MAX_RUN_MESSAGES ? next.slice(-MAX_RUN_MESSAGES) : next
}

export const useChatRunStore = create<ChatRunState>((set) => ({
  runs: {},
  buffered: {},

  pushRunMessage: (taskId, payload) => {
    set((state) => {
      const current = state.runs[taskId] ?? []
      if (current.some((message) => message.seq === payload.seq)) return state
      return {
        runs: { ...state.runs, [taskId]: appendMessage(current, payload) },
      }
    })
  },

  bufferRunMessage: (taskId, payload) => {
    set((state) => {
      const current = state.buffered[taskId] ?? []
      if (current.some((message) => message.seq === payload.seq)) return state

      const buffered = { ...state.buffered, [taskId]: appendMessage(current, payload) }
      const ids = Object.keys(buffered)
      // Insertion order: drop the oldest runs beyond the cap.
      for (const id of ids.slice(0, Math.max(0, ids.length - MAX_BUFFERED_RUNS))) {
        delete buffered[id]
      }
      return { buffered }
    })
  },

  claimBufferedRun: (taskId) => {
    set((state) => {
      const pending = state.buffered[taskId]
      if (!pending || pending.length === 0) return state

      const buffered = { ...state.buffered }
      delete buffered[taskId]

      const current = state.runs[taskId] ?? []
      const seen = new Set(current.map((message) => message.seq))
      let merged = current
      for (const message of pending) {
        if (seen.has(message.seq)) continue
        merged = appendMessage(merged, message)
      }
      return { runs: { ...state.runs, [taskId]: merged }, buffered }
    })
  },

  clearRun: (taskId) => {
    set((state) => {
      if (!(taskId in state.runs) && !(taskId in state.buffered)) return state
      const runs = { ...state.runs }
      delete runs[taskId]
      const buffered = { ...state.buffered }
      delete buffered[taskId]
      return { runs, buffered }
    })
  },

  resetAll: () => {
    set({ runs: {}, buffered: {} })
  },
}))
