import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useApp } from './state'

interface PendingTurn {
  id: string
  question: string
  label: string
  text: string
}
interface ChatRuntime {
  pending: ReadonlyMap<string, PendingTurn>
  busy: (spaceId: string) => boolean
  start: (
    spaceId: string,
    turn: PendingTurn,
    work: (partial: () => string) => Promise<unknown>,
  ) => boolean
  stop: (spaceId: string) => void
}
const Runtime = createContext<ChatRuntime | null>(null)

export function ChatProvider({ children }: { children: ReactNode }) {
  const { space, notify } = useApp()
  const jobs = useRef(new Map<string, PendingTurn>())
  const activeSpace = useRef(space.id)
  activeSpace.current = space.id
  const [pending, setPending] = useState<ReadonlyMap<string, PendingTurn>>(() => new Map())
  const publish = () => setPending(new Map(jobs.current))
  useEffect(() => {
    const stopListening = window.pmflow?.onReplyText?.((id, text) => {
      for (const [spaceId, turn] of jobs.current) {
        if (turn.id !== id) continue
        jobs.current.set(spaceId, { ...turn, text: turn.text + text })
        publish()
        break
      }
    })
    return () => {
      stopListening?.()
      for (const turn of jobs.current.values()) void window.pmflow?.cancel(turn.id)
      jobs.current.clear()
    }
  }, [])
  function start(
    spaceId: string,
    turn: PendingTurn,
    work: (partial: () => string) => Promise<unknown>,
  ) {
    if (jobs.current.has(spaceId)) return false
    jobs.current.set(spaceId, turn)
    publish()
    void work(() => jobs.current.get(spaceId)?.text || '')
      .catch((error) => {
        if (activeSpace.current === spaceId)
          notify(error instanceof Error ? error.message : String(error), true)
      })
      .finally(() => {
        if (jobs.current.get(spaceId)?.id === turn.id) {
          jobs.current.delete(spaceId)
          publish()
        }
      })
    return true
  }
  const stop = (spaceId: string) => {
    const turn = jobs.current.get(spaceId)
    if (turn) void window.pmflow?.cancel(turn.id)
  }
  return (
    <Runtime.Provider
      value={{ pending, busy: (spaceId) => jobs.current.has(spaceId), start, stop }}
    >
      {children}
    </Runtime.Provider>
  )
}

export function useChatRuntime() {
  const runtime = useContext(Runtime)
  if (!runtime) throw new Error('助手尚未加载。')
  return runtime
}
