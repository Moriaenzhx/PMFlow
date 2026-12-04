import { useEffect, useSyncExternalStore } from 'react'
import type { RuntimeInfo } from './domain/types'

let snapshot: { runtime: RuntimeInfo[]; busy: boolean; error: string } = {
  runtime: [],
  busy: false,
  error: '',
}
let last = 0
let pending: Promise<void> | undefined
const listeners = new Set<() => void>()
function update(next: typeof snapshot) {
  snapshot = next
  for (const fn of listeners) fn()
}
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function refreshModels(force = true) {
  if (!window.pmflow || pending || (!force && Date.now() - last < 60000)) return pending
  update({ ...snapshot, busy: true, error: '' })
  pending = window.pmflow
    .detect()
    .then(
      (runtime) => update({ runtime, busy: false, error: '' }),
      (error) => update({ ...snapshot, busy: false, error: String(error) }),
    )
    .finally(() => {
      last = Date.now()
      pending = undefined
    })
  return pending
}
export function useDiscovery() {
  const result = useSyncExternalStore(subscribe, () => snapshot)
  useEffect(() => {
    void refreshModels(false)
  }, [])
  return result
}
