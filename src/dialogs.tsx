import { Choice } from './Choice'
import { ArrowRight, FileText, FolderPlus, Plus, Search, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { entries, searchEntries } from '../shared/search.mjs'
import { capture, createSpace, newRequirement } from './domain/engine'
import { sourceKinds, type SearchHit, type SourceKind, type StoredFile } from './domain/types'
import { useApp } from './state'
import { Button, Dialog, Empty, Field, Footer, IconButton } from './ui'

export function CaptureDialog() {
  const { edit, open, notify, go } = useApp()
  const [title, setTitle] = useState(''),
    [body, setBody] = useState(''),
    [kind, setKind] = useState<SourceKind>('临时想法'),
    [file, setFile] = useState<StoredFile | null>(null),
    [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  function loaded(f: StoredFile) {
    setFile(f)
    setTitle((current) =>
      !current.trim() || current === file?.name.replace(/\.[^.]+$/, '')
        ? f.name.replace(/\.[^.]+$/, '')
        : current,
    )
    setBody(f.text)
    setKind(f.name.toLowerCase().endsWith('.csv') ? '运营数据' : '业务文档')
  }
  async function choose() {
    if (!window.pmflow) {
      input.current?.click()
      return
    }
    try {
      const f = await window.pmflow.importFile()
      if (f) loaded(f)
    } catch (e) {
      notify(String(e), true)
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    let id = ''
    const ok = await edit((s) => {
      id = capture(s, title, body, kind, file ? { key: file.key, name: file.name } : undefined).id
    }, '已保存到信息收件箱')
    setBusy(false)
    if (ok) go('inbox', id)
  }
  return (
    <Dialog title="收集信息" subtitle="保留原始内容，作为后续分析的来源。" onClose={() => open(null)}>
      <form onSubmit={submit}>
        <div className="form-body">
          <div className="file-zone">
            <span>
              <Upload size={19} />
              {file ? file.name : '导入本地资料'}
            </span>
            <Button onClick={choose}>{file ? '重新选择' : '选择文件'}</Button>
            <small>支持 UTF-8 编码的 TXT、Markdown、CSV 和 JSON，单份 3 MB 以内</small>
            <input
              ref={input}
              hidden
              type="file"
              accept=".txt,.md,.csv,.json"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                if (!f) return
                try {
                  if (f.size > 3 * 1024 * 1024) throw new Error('文件超过 3 MB。')
                  loaded({
                    name: f.name,
                    key: '',
                    text: new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer()),
                  })
                } catch (err) {
                  notify(String(err), true)
                }
              }}
            />
          </div>
          <Field label="标题">
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：运营例会中的月报诉求"
              required
              maxLength={160}
            />
          </Field>
          <Field label="信息来源">
            <Choice
              options={sourceKinds}
              value={kind}
              onValueChange={(next) => setKind(next as SourceKind)}
            />
          </Field>
          <Field label="原始内容">
            <textarea
              rows={6}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="粘贴反馈、会议记录，或写下一个想法…"
              required
              readOnly={!!file}
            />
          </Field>
        </div>
        <Footer>
          <Button onClick={() => open(null)}>取消</Button>
          <Button variant="primary" type="submit" icon={Plus} disabled={busy}>
            保存信息
          </Button>
        </Footer>
      </form>
    </Dialog>
  )
}
function NewSpace() {
  const { open, commit, go } = useApp()
  const [name, setName] = useState(''),
    [type, setType] = useState('企业软件'),
    [context, setContext] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    const ok = await commit((d) => {
      const s = createSpace(name, type, context)
      d.spaces.push(s)
      d.activeId = s.id
    }, '产品空间已创建')
    if (ok) go('home')
  }
  return (
    <Dialog
      title="创建产品空间"
      subtitle="每个空间独立保存原始资料、需求、方案与决策。"
      onClose={() => open(null)}
    >
      <form onSubmit={submit}>
        <div className="form-body">
          <Field label="产品名称">
            <input
              autoFocus
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="输入产品或团队名称"
            />
          </Field>
          <Field label="产品类型">
            <Choice
              options={['企业软件', '互联网产品', 'AI 产品', '硬件产品', '行业软件', '其他']}
              value={type}
              onValueChange={(next) => setType(next)}
            />
          </Field>
          <Field label="业务背景（选填）">
            <textarea
              rows={4}
              value={context}
              onChange={(e) => setContext(e.target.value)}
              placeholder="产品面向谁，当前要达成什么目标？"
            />
          </Field>
        </div>
        <Footer>
          <Button onClick={() => open(null)}>取消</Button>
          <Button type="submit" variant="primary" icon={FolderPlus}>
            创建空间
          </Button>
        </Footer>
      </form>
    </Dialog>
  )
}
function NewReq() {
  const { open, edit, go } = useApp()
  const [title, setTitle] = useState(''),
    [problem, setProblem] = useState(''),
    [goal, setGoal] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    let id = ''
    if (
      await edit((s) => {
        const r = newRequirement(title, problem, goal)
        s.requirements.unshift(r)
        id = r.id
      }, '已加入需求池')
    )
      go('requirements', id)
  }
  return (
    <Dialog title="新建需求" onClose={() => open(null)}>
      <form onSubmit={submit}>
        <div className="form-body">
          <Field label="需求标题">
            <input
              autoFocus
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={160}
            />
          </Field>
          <Field label="问题描述">
            <textarea
              required
              rows={4}
              value={problem}
              onChange={(e) => setProblem(e.target.value)}
              placeholder="描述真实场景及当前遇到的问题"
            />
          </Field>
          <Field label="业务目标（选填）">
            <input
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="希望观察到什么变化？"
            />
          </Field>
        </div>
        <Footer>
          <Button onClick={() => open(null)}>取消</Button>
          <Button variant="primary" type="submit">
            创建需求
          </Button>
        </Footer>
      </form>
    </Dialog>
  )
}
function SearchDialog() {
  const { space, open, go } = useApp()
  const [term, setTerm] = useState(''),
    [hits, setHits] = useState<SearchHit[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    setError('')
    if (!term.trim()) {
      setHits([])
      setBusy(false)
      return
    }
    setBusy(true)
    const timer = setTimeout(() => {
      const job = window.pmflow
        ? window.pmflow.search(space.id, term)
        : Promise.resolve(searchEntries(entries(space), term))
      job
        .then((rows) => {
          if (active) setHits(rows)
        })
        .catch((e) => {
          if (active) setError(String(e))
        })
        .finally(() => {
          if (active) setBusy(false)
        })
    }, 70)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [term, space])
  const records = entries(space)
  const initial = records
    .filter((x) => ['requirements', 'knowledge'].includes(x.page))
    .slice(0, 5)
    .map((x) => ({ ...x, snippet: x.text }))
  const list = term.trim() ? hits : initial
  return (
    <Dialog title="搜索工作空间" onClose={() => open(null)}>
      <div className="searchbox">
        <Search size={19} />
        <input
          autoFocus
          placeholder="搜索需求、资料、交付物或决策…"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        {term && <IconButton icon={X} label="清空搜索" onClick={() => setTerm('')} />}
      </div>
      <div className="search-meta">
        {error || (busy ? '检索中…' : term ? '找到 ' + hits.length + ' 条记录' : '当前空间的记录')}
      </div>
      <div className="search-results">
        {list.map((h) => (
          <button
            className="search-row"
            key={h.id}
            onClick={() => go(records.find((r) => r.id === h.id)?.page ?? h.page, h.id)}
          >
            <FileText size={17} />
            <span>
              <strong>{h.title}</strong>
              <small>{h.snippet}</small>
            </span>
            <ArrowRight size={14} />
          </button>
        ))}
        {!list.length && !busy && <Empty title="没有匹配的记录" icon={Search} />}
      </div>
    </Dialog>
  )
}
export function GlobalDialogs() {
  const { modal } = useApp()
  return modal === 'capture' ? (
    <CaptureDialog />
  ) : modal === 'new-space' ? (
    <NewSpace />
  ) : modal === 'new-requirement' ? (
    <NewReq />
  ) : modal === 'search' ? (
    <SearchDialog />
  ) : null
}
