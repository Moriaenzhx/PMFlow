import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { get } from './domain/engine'
import { initialWorkspace, upgradeStudio } from './domain/seed'
import { matchesShortcut } from './platform'
import type { Desktop, EditSpace, Nav, Navigate, ProductSpace, Workspace } from './domain/types'

const webDB = () =>
  new Promise<IDBDatabase>((ok, fail) => {
    const request = indexedDB.open('pmflow-local', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('workspace')
    }
    request.onsuccess = () => ok(request.result)
    request.onerror = () => fail(request.error)
  })
type Stored = Awaited<ReturnType<Desktop['load']>>
async function localDatabase(action?: { expected: number; data: Workspace }): Promise<Stored> {
  const db = await webDB()
  try {
    return await new Promise<Stored>((ok, fail) => {
      const tx = db.transaction('workspace', action ? 'readwrite' : 'readonly')
      const kv = tx.objectStore('workspace'),
        read = kv.get('current')
      let result: Stored = { revision: 0, data: null },
        reason = ''
      read.onsuccess = () => {
        result = read.result || result
        if (!action) return
        if (result.revision !== action.expected) {
          reason = '工作区已在其他窗口更新，请重新载入后再试。'
          tx.abort()
          return
        }
        result = { revision: result.revision + 1, data: action.data }
        kv.put(result, 'current')
      }
      tx.oncomplete = () => ok(result)
      tx.onabort = () => fail(new Error(reason || tx.error?.message || '本地保存失败。'))
      tx.onerror = () => fail(tx.error)
    })
  } finally {
    db.close()
  }
}
const loadData = () => (window.pmflow ? window.pmflow.load() : localDatabase())
const writeData = async (rev: number, data: Workspace) =>
  window.pmflow
    ? window.pmflow.save(rev, data)
    : (await localDatabase({ expected: rev, data })).revision
export async function exportText(name: string, body: string) {
  if (window.pmflow) return window.pmflow.exportFile(name, body)
  const url = URL.createObjectURL(new Blob([body], { type: 'application/octet-stream' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
  return true
}
export type GlobalModal = 'capture' | 'new-space' | 'search' | 'new-requirement' | null
interface Context {
  data: Workspace
  space: ProductSpace
  nav: Nav
  go: Navigate
  commit: (fn: (data: Workspace) => void, message?: string) => Promise<boolean>
  edit: EditSpace
  modal: GlobalModal
  open: (modal: GlobalModal) => void
  notice: { text: string; error: boolean } | null
  notify: (text: string, error?: boolean) => void
  agent: boolean
  setAgent: (open: boolean) => void
  request: { id: number; text: string; spaceId: string } | null
  ask: (text: string) => void
}
const Ctx = createContext<Context | null>(null)
export function useApp() {
  const c = useContext(Ctx)
  if (!c) throw new Error('工作区尚未加载')
  return c
}
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const cache = useRef<Stored>({ revision: 0, data: null })
  const queue = useRef(Promise.resolve())
  const [data, setData] = useState<Workspace | null>(null),
    [failed, setFailed] = useState('')
  const [nav, setNav] = useState<Nav>({ page: 'home' }),
    [modal, setModal] = useState<GlobalModal>(null)
  const [agent, setAgent] = useState(() => window.innerWidth >= 1000)
  const [request, setRequest] = useState<Context['request']>(null)
  const [notice, setNotice] = useState<Context['notice']>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const notify = useCallback((text: string, error = false) => {
    clearTimeout(timer.current)
    setNotice({ text, error })
    timer.current = setTimeout(() => setNotice(null), error ? 8500 : 3500)
  }, [])
  useEffect(() => {
    let mounted = true
    async function init() {
      let result = await loadData()
      if (!result.data) {
        const seed = initialWorkspace()
        try {
          result = { data: seed, revision: await writeData(result.revision, seed) }
        } catch (e) {
          result = await loadData()
          if (!result.data) throw e
        }
      }
      if (result.data?.format !== 1) throw new Error('此工作区需要兼容的数据版本。')
      if (!result.data.studioVersion) {
        const upgraded = upgradeStudio(result.data)
        try {
          result = { data: upgraded, revision: await writeData(result.revision, upgraded) }
        } catch (e) {
          result = await loadData()
          if (!result.data?.studioVersion) throw e
        }
      }
      if (mounted && result.data) {
        const active = get(result.data.spaces, result.data.activeId)
        const primary =
          active.requirements.find((r) => r.code === 'REQ-024') ||
          active.requirements.find((r) => r.phase === '方案评审')
        const prd = active.artifacts.find((a) => a.kind === 'PRD' && a.reqId === primary?.id)
        setNav(prd ? { page: 'design', id: prd.id } : { page: 'home' })
        cache.current = result
        setData(result.data)
      }
    }
    init().catch((e) => {
      if (mounted) setFailed(String(e.message || e))
    })
    return () => {
      mounted = false
      clearTimeout(timer.current)
    }
  }, [])
  const commit = useCallback<Context['commit']>(
    (fn, message) => {
      const pending = queue.current.then(async () => {
        try {
          if (!cache.current.data) return false
          const next = structuredClone(cache.current.data)
          fn(next)
          const revision = await writeData(cache.current.revision, next)
          cache.current = { revision, data: next }
          setData(next)
          if (message) notify(message)
          return true
        } catch (e) {
          const error =
            e instanceof Error
              ? e.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
              : String(e)
          if (error.includes('其他窗口')) {
            const current = await loadData()
            cache.current = current
            setData(current.data)
          }
          notify(error, true)
          return false
        }
      })
      queue.current = pending.then(
        () => {},
        () => {},
      )
      return pending
    },
    [notify],
  )
  const edit = useCallback<EditSpace>(
    (fn, message, id) => commit((d) => fn(get(d.spaces, id || d.activeId)), message),
    [commit],
  )
  const go = useCallback<Navigate>((page, id, filter, tab) => {
    if (window.matchMedia('(max-width: 949px)').matches) setAgent(false)
    setNav(
      page === 'design' && tab === '交付物' && !id ? { page: 'assets' } : { page, id, filter, tab },
    )
    setModal(null)
  }, [])
  const open = useCallback((m: GlobalModal) => {
    setNotice(null)
    setModal(m)
  }, [])
  const ask = useCallback((text: string) => {
    const spaceId = cache.current.data?.activeId
    if (!spaceId) return
    setAgent(true)
    setRequest({ id: Date.now(), text, spaceId })
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (matchesShortcut(e, 'K')) {
        e.preventDefault()
        open('search')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [open])
  if (!data)
    return (
      <div className="boot">
        <strong>PMFlow</strong>
        <p>{failed || '正在打开本地工作区…'}</p>
        {failed && <button onClick={() => location.reload()}>重新打开</button>}
      </div>
    )
  return (
    <Ctx.Provider
      value={{
        data,
        space: get(data.spaces, data.activeId),
        nav,
        go,
        commit,
        edit,
        modal,
        open,
        notice,
        notify,
        agent,
        setAgent,
        request,
        ask,
      }}
    >
      {children}
    </Ctx.Provider>
  )
}
