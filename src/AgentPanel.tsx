import {
  ArrowRight,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronRight,
  FileCheck2,
  FileText,
  History,
  Layers3,
  Link2,
  ListTodo,
  LoaderCircle,
  PanelRightClose,
  ScanLine,
  MessageSquarePlus,
  Sparkles,
  Square,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Workflow } from 'lucide-react'
import { isWorkflowInstruction } from '../shared/flow-catalog.mjs'
import { entries } from '../shared/search.mjs'
import { runnerName } from './Inference'
import { ModelPicker } from './ModelPicker'
import { resolveRunner, runSummary, tokens } from './domain/models'
import { pageLabel } from './navigation'
import { useFlowChat } from './useFlowChat'
import { useApp } from './state'
import { Badge, Button, Dialog, Footer, IconButton, relativeDate } from './ui'

const suggestions = [
  { title: '梳理今日待办', icon: ListTodo },
  { title: '检查方案风险', icon: ScanLine },
  { title: '起草本周周报', icon: FileText },
]
export function AgentPanel() {
  const chat = useFlowChat()
  return <ChatPanel chat={chat} />
}
export function ChatPanel({ chat }: { chat: ReturnType<typeof useFlowChat> }) {
  const { space, data, go, nav, notify, setAgent, request } = useApp()
  const { review, turns, pending } = chat
  const busy = !!pending
  const [input, setInput] = useState(''),
    [history, setHistory] = useState(false),
    [contextOpen, setContextOpen] = useState(true),
    [switching, setSwitching] = useState(false),
    [preview, setPreview] = useState<ReturnType<typeof chat.preview> | null>(null),
    [inspected, setInspected] = useState('')
  const box = useRef<HTMLTextAreaElement>(null),
    scroll = useRef<HTMLDivElement>(null),
    follow = useRef(true),
    lastRequest = useRef(0)
  const all = useMemo(() => entries(space), [space]),
    focused = all.find((r) => r.id === nav.id)
  const introRecords = [
    ...(focused ? [focused] : []),
    all.find((r) => r.id === space.id),
    all.find((r) => r.page === 'knowledge'),
    all.find((r) => r.page === 'design'),
  ]
    .filter((v, i, arr) => v && arr.findIndex((a) => a?.id === v.id) === i)
    .slice(0, 3)
  const run = space.runs.find((r) => r.id === inspected)
  function planFlow(text: string) {
    const req =
      space.requirements.find((r) => r.id === nav.id) ||
      space.requirements.find((r) =>
        [...space.artifacts, ...space.schemas, ...space.tasks].some(
          (a) => a.id === nav.id && a.reqId === r.id,
        ),
      )
    go('assets', req?.id, text, '新建工作流')
  }
  useEffect(() => {
    if (request && request.spaceId === space.id && request.id !== lastRequest.current) {
      lastRequest.current = request.id
      setInput(request.text)
      setHistory(false)
      box.current?.focus()
    }
  }, [request, space.id])
  useEffect(() => {
    if (!history && follow.current && scroll.current)
      scroll.current.scrollTop = scroll.current.scrollHeight
  }, [turns.length, pending?.text, busy, history, space.activeConversationId])
  function send(text: string) {
    if (window.pmflow && isWorkflowInstruction(text)) {
      planFlow(text.replace(/^\s*\/(?:工作流|flow)\s*/i, ''))
      return
    }
    if (!switching && chat.send(text)) {
      follow.current = true
      setHistory(false)
      setInput('')
      box.current?.focus()
    }
  }
  return (
    <aside className="agent-panel" aria-label="Flow 助手">
      <div className="agent-heading">
        <span className="agent-title-icon">
          <Sparkles size={17} />
        </span>
        <h2>Flow 助手</h2>
        <div className="spacer" />
        <IconButton
          icon={MessageSquarePlus}
          label="新对话"
          disabled={busy || !turns.length}
          onClick={async () => {
            if (await chat.newConversation()) {
              setHistory(false)
              setInput('')
              box.current?.focus()
            }
          }}
        />
        <IconButton icon={History} label="执行记录" onClick={() => setHistory(!history)} />
        <IconButton icon={PanelRightClose} label="收起助手" onClick={() => setAgent(false)} />
      </div>
      <div
        className="agent-scroll"
        ref={scroll}
        onScroll={(e) => {
          const el = e.currentTarget
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
        }}
      >
        {history ? (
          <div className="agent-history">
            <div className="rail-label">
              执行记录 <b>{space.runs.length}</b>
            </div>
            {space.runs.length ? (
              space.runs.map((r) => (
                <button key={r.id} onClick={() => setInspected(r.id)}>
                  <History size={14} />
                  <span>
                    <strong>{r.title}</strong>
                    <small>
                      {r.model || runnerName[r.runner]} · {r.status} · {relativeDate(r.at)}
                    </small>
                  </span>
                  <ChevronRight size={13} />
                </button>
              ))
            ) : (
              <p className="muted">该空间暂无执行记录。</p>
            )}
          </div>
        ) : !turns.length && !busy ? (
          <div className="agent-intro">
            <div className="assistant-art" aria-hidden="true">
              <div className="aura" />
              <svg viewBox="0 0 62 62">
                <g fill="var(--accent)">
                  <path d="M30 6c0 15-7 23-21 25 14 1 21 9 21 24 2-14 9-22 23-24C39 29 32 21 30 6Z" />
                </g>
                <path
                  d="M47 3c-.3 7-3.5 10.8-10.5 11.7C44 15.6 47 19.1 47 26c1.1-6.8 4.2-10 11.2-11.3C51.4 13.7 48 10 47 3Z"
                  fill="var(--accent-muted)"
                />
                <path
                  d="M11 39c0 5-2 8-7 9 5 1 7 3 7 8 1-5 3-7 8-8-5-1-7-4-8-9Z"
                  fill="var(--accent-line)"
                />
              </svg>
            </div>
            <h3>想聊点什么？</h3>
            <p>
              {resolveRunner(data.settings, review) === 'local'
                ? '本地规则可以查询项目、梳理待办和汇总进展。选择模型即可展开讨论。'
                : '可以从一个想法聊起，也可以结合「' + space.title + '」里的工作继续讨论。'}
            </p>
            <div className="rail-label">快捷任务</div>
            <div className="suggestions">
              {suggestions.map(({ title, icon: Icon }) => (
                <button key={title} onClick={() => send(title)}>
                  <Icon size={15} />
                  <span>{title}</span>
                  <ArrowRight size={13} />
                </button>
              ))}
            </div>
            <div className="context-box">
              <button
                className="context-heading"
                onClick={() => setContextOpen(!contextOpen)}
                aria-expanded={contextOpen}
              >
                <Link2 size={13} />
                <b>工作区上下文</b>
                <small>{introRecords.length}</small>
                <ChevronDown size={13} className={contextOpen ? '' : 'closed'} />
              </button>
              {contextOpen &&
                introRecords.map(
                  (r) =>
                    r && (
                      <button key={r.id} className="context-row" onClick={() => go(r.page, r.id)}>
                        {r.page === 'product' ? (
                          <Layers3 size={14} />
                        ) : r.page === 'knowledge' ? (
                          <BookOpen size={14} />
                        ) : (
                          <FileCheck2 size={14} />
                        )}
                        <span>{r.title}</span>
                        <ChevronRight size={12} />
                      </button>
                    ),
                )}
            </div>
          </div>
        ) : (
          <div className="messages">
            {[...turns]
              .slice(0, 24)
              .reverse()
              .map((r) => (
                <div className="exchange" key={r.id}>
                  <div className="user-message">{r.prompt}</div>
                  <div className="answer-label">
                    <Sparkles size={13} />
                    {r.model || runnerName[r.runner]}
                    {r.status === '失败' && <Badge tone="rose">失败</Badge>}
                    {r.status === '已停止' && <Badge>已停止</Badge>}
                  </div>
                  <div className="answer-text">{r.reply}</div>
                  {r.runner !== 'local' && <small className="run-meter">{runSummary(r)}</small>}
                  {r.refs.length > 0 && (
                    <details className="chat-sources">
                      <summary>参考资料 · {r.refs.length}</summary>
                      <div className="citations">
                        {r.refs.map((ref) => (
                          <button key={ref.id} onClick={() => go(ref.page, ref.id)}>
                            <Link2 size={11} />
                            {ref.title}
                          </button>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              ))}
            {pending && !turns.some((r) => r.id === pending.id) && (
              <div className="exchange">
                <div className="user-message">{pending.question}</div>
                <div className="answer-label" role="status">
                  <LoaderCircle size={13} className="spin" />
                  {pending.label}
                  {!pending.text && ' 正在回复…'}
                </div>
                {pending.text && <div className="answer-text">{pending.text}</div>}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="agent-bottom">
        <div className="composer">
          <textarea
            aria-label="助手任务"
            ref={box}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="给 Flow 助手发消息…"
            rows={2}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void send(input)
              }
            }}
          />
          <div>
            <ModelPicker review={review} disabled={busy} onSwitching={setSwitching} />
            {busy ? (
              <button className="send" title="停止执行" onClick={chat.stop}>
                <Square size={11} />
              </button>
            ) : (
              <button
                className="send"
                aria-label="发送任务"
                disabled={!input.trim() || switching}
                onClick={() => send(input)}
              >
                <ArrowUp size={17} />
              </button>
            )}
          </div>
        </div>
        <div className="chat-footer">
          <button
            className="chat-location"
            aria-label="查看对话上下文"
            title="查看本轮使用的项目资料和对话轮数"
            onClick={() => {
              try {
                setPreview(chat.preview(input))
              } catch (error) {
                notify(error instanceof Error ? error.message : String(error), true)
              }
            }}
          >
            <Link2 size={12} />
            <span>
              {space.title} · {pageLabel(nav)}
            </span>
          </button>
          <button
            className="chat-flow"
            title="把输入框中的指令拆成工作流"
            onClick={() => planFlow(input)}
          >
            <Workflow size={12} />
            工作流
          </button>
          <small className="composer-foot" title="Shift + Enter 换行">
            <kbd>Enter</kbd> 发送
          </small>
        </div>
      </div>
      {preview && (
        <Dialog
          title="对话上下文"
          subtitle={
            preview.location.项目 +
            ' · ' +
            preview.location.页面 +
            ' · 最近 ' +
            preview.historyCount +
            ' 轮对话'
          }
          onClose={() => setPreview(null)}
        >
          <div className="form-body stack">
            {preview.location.当前记录 && <p>{preview.location.当前记录}</p>}
            {preview.historyCount > 0 && (
              <details className="context-details">
                <summary>随本轮带入的对话</summary>
                {preview.messages.slice(1, -1).map((m, i) => (
                  <div key={i}>
                    <b>{m.role === 'user' ? '你' : 'Flow 助手'}</b>
                    <p className="pre">{m.content}</p>
                  </div>
                ))}
              </details>
            )}
            {preview.notes && <p className="pre">{preview.notes}</p>}
            {preview.context.map((c) => (
              <details className="context-details" key={c.id}>
                <summary>{c.title}</summary>
                <p className="pre">{c.content}</p>
              </details>
            ))}
          </div>
          <Footer>
            <Button onClick={() => setPreview(null)}>关闭</Button>
          </Footer>
        </Dialog>
      )}
      {run && (
        <Dialog
          title="执行记录"
          subtitle={runnerName[run.runner] + ' · ' + run.status + ' · ' + relativeDate(run.at)}
          wide
          onClose={() => setInspected('')}
        >
          <div className="form-body">
            <blockquote>{run.prompt}</blockquote>
            <small className="run-meter">{runSummary(run)}</small>
            {run.usage && (
              <p className="muted">
                输入 {tokens(run.usage.input)} · 输出 {tokens(run.usage.output)} · 缓存命中{' '}
                {tokens(run.usage.cached)} · 思考 {tokens(run.usage.reasoning)} Token
              </p>
            )}
            <p className="pre">{run.reply}</p>
          </div>
          <Footer>
            {run.status === '完成' && (
              <Button
                disabled={busy}
                onClick={async () => {
                  if (await chat.continueFrom(run.id)) {
                    setInspected('')
                    setHistory(false)
                    box.current?.focus()
                  }
                }}
              >
                继续这段对话
              </Button>
            )}
            <Button
              onClick={() => {
                setInput(run.prompt)
                setInspected('')
                setHistory(false)
                box.current?.focus()
              }}
            >
              复用指令
            </Button>
            <Button onClick={() => setInspected('')}>关闭</Button>
          </Footer>
        </Dialog>
      )}
    </aside>
  )
}
