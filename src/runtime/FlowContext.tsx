import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useApp } from '../state'
import { readableError, type FlowJob } from './types'
const empty: { jobs: FlowJob[]; error: string } = { jobs: [], error: '' }
const Context = createContext(empty)
export const useFlows = () => useContext(Context)
export function FlowProvider({ children }: { children: ReactNode }) {
  const { space } = useApp()
  const [state, setState] = useState({ ...empty, spaceId: '' })
  useEffect(() => {
    const api = window.pmflow
    if (!api) return
    let alive = true,
      seq = 0
    let timer: ReturnType<typeof setTimeout>
    async function load() {
      const ticket = ++seq
      try {
        const jobs = await api!.flowList(space.id)
        if (alive && ticket === seq) setState({ spaceId: space.id, jobs, error: '' })
      } catch (e) {
        if (alive && ticket === seq)
          setState({ spaceId: space.id, jobs: [], error: readableError(e) })
      }
    }
    const stop = api.onFlowChanged((id) => {
      if (id === space.id) {
        clearTimeout(timer)
        timer = setTimeout(load, 25)
      }
    })
    void load()
    return () => {
      alive = false
      clearTimeout(timer)
      stop()
    }
  }, [space])
  return (
    <Context.Provider value={state.spaceId === space.id ? state : empty}>
      {children}
    </Context.Provider>
  )
}
