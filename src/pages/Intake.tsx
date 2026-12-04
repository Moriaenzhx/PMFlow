import { Choice } from '../Choice'
import { bridge, ErrorLine, useOperation } from '../connections/common'
import { importDocument } from '../domain/connections'
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  Download,
  FileText,
  Inbox,
  Lightbulb,
  Plus,
  Save,
  ScanText,
  Sparkles,
  Target,
} from 'lucide-react'
import { useState } from 'react'
import {
  analysisDraft,
  confirmRequirement,
  extract,
  get,
  routeInsight,
  skills,
} from '../domain/engine'
import {
  insightKinds,
  phases,
  type InsightKind,
  type Requirement,
  type Source,
} from '../domain/types'
import { exportText, useApp } from '../state'
import {
  Badge,
  Button,
  Dialog,
  Empty,
  Field,
  Footer,
  Glyph,
  PageHead,
  PriorityBadge,
  RefLink,
  SectionHead,
  Tabs,
  fullDate,
  shortDate,
} from '../ui'

export function InboxPage() {
  const { space, nav, go, open } = useApp()
  const source = space.sources.find((x) => x.id === nav.id)
  if (source) return <SourceDetail key={source.id} source={source} />
  const filter = nav.filter || '全部',
    list = space.sources.filter((s) => filter === '全部' || s.state === filter)
  return (
    <div className="page">
      <PageHead title="信息收件箱" subtitle="收集原始资料，提炼诉求并确认去向。">
        <Button variant="primary" icon={Plus} onClick={() => open('capture')}>
          收集信息
        </Button>
      </PageHead>
      <Tabs
        items={['全部', '待整理', '待确认', '已归档']}
        value={filter}
        change={(f) => go('inbox', undefined, f)}
      />
      <div className="panel record-list">
        {list.map((s) => (
          <button className="record-row" key={s.id} onClick={() => go('inbox', s.id)}>
            <Glyph
              icon={s.kind === '临时想法' ? Lightbulb : FileText}
              tone={s.kind === '会议纪要' ? 'purp' : 'teal'}
            />
            <span className="record-copy">
              <strong>{s.title}</strong>
              <small>
                {s.kind} · {shortDate(s.at)} · {s.body}
              </small>
            </span>
            <Badge tone={s.state === '待确认' ? 'amber' : s.state === '已归档' ? 'green' : 'gray'}>
              {s.state}
            </Badge>
            <ChevronRight size={15} />
          </button>
        ))}
        {!list.length && (
          <Empty title="这里还没有信息" icon={Inbox}>
            <Button icon={Plus} onClick={() => open('capture')}>
              收集信息
            </Button>
          </Empty>
        )}
      </div>
    </div>
  )
}
function SourceDetail({ source }: { source: Source }) {
  const remote = useOperation()
  const { space, go, edit, notify, ask } = useApp(),
    insight = space.insights.find((i) => i.sourceId === source.id)
  const [title, setTitle] = useState(insight?.title || source.title),
    [kind, setKind] = useState<InsightKind>(insight?.kind || '新需求'),
    [note, setNote] = useState(insight?.question || '')
  const req = space.requirements.find((r) => r.sourceId === source.id),
    kb = space.knowledge.find((k) => k.refIds.includes(source.id)),
    task = space.tasks.find((t) => t.sourceId === source.id)
  const destination = ['业务规则', '已确认决策'].includes(kind)
    ? '知识库'
    : ['风险事项', '待办事项', '待确认问题'].includes(kind)
      ? '交付跟进'
      : '需求池'
  async function organize() {
    await edit((s) => {
      const i = extract(s, source.id)
      setKind(i.kind)
      setNote(i.question)
    }, '已提炼，等待人工确认')
  }
  return (
    <div className="page">
      <PageHead
        back={() => go('inbox')}
        title={source.title}
        subtitle={source.kind + ' · ' + fullDate(source.at)}
      >
        <Badge tone={source.state === '已归档' ? 'green' : 'blue'}>{source.state}</Badge>
      </PageHead>
      <section className="panel pad">
        <SectionHead title="原始内容">
          <FileText size={17} />
        </SectionHead>
        <p className="pre">{source.body}</p>
        {source.feishu && (
          <>
            <div className="actions">
              <Button
                disabled={remote.busy}
                onClick={() =>
                  void remote.run(async () => {
                    const link = source.feishu!.link,
                      doc = await bridge().connectorDocument(space.id, link)
                    await edit(
                      (s) => {
                        importDocument(s, doc, link)
                      },
                      '已重新读取飞书文档',
                      space.id,
                    )
                  })
                }
              >
                从飞书刷新
              </Button>
              <small>飞书文档版本 {source.feishu.revision}</small>
            </div>
            {!!source.feishu.history?.length && (
              <details>
                <summary>以前读取的版本（{source.feishu.history.length}）</summary>
                {source.feishu.history.map((v, i) => (
                  <details key={v.revision + '-' + i}>
                    <summary>
                      版本 {v.revision} · {v.title}
                    </summary>
                    <p className="pre">{v.body}</p>
                  </details>
                ))}
              </details>
            )}
            <ErrorLine text={remote.error} />
          </>
        )}
        {source.file && (
          <Button
            icon={Download}
            onClick={async () => {
              try {
                if (window.pmflow && source.file!.key)
                  await window.pmflow.exportOriginal(source.file!.key, source.file!.name)
                else await exportText(source.file!.name, source.body)
              } catch (e) {
                notify(String(e), true)
              }
            }}
          >
            {source.file.name}
          </Button>
        )}
      </section>
      <section className="panel pad">
        <SectionHead title="信息提炼">
          <Glyph icon={ScanText} small />
        </SectionHead>
        {!insight ? (
          <>
            <p className="muted">从原文提取可核对的内容，然后选择处理方式。</p>
            <Button variant="primary" icon={ScanText} onClick={organize}>
              提炼信息
            </Button>
          </>
        ) : (
          <>
            <blockquote>{insight.evidence}</blockquote>
            {source.state !== '已归档' ? (
              <form
                className="stack"
                onSubmit={async (e) => {
                  e.preventDefault()
                  await edit(
                    (s) => routeInsight(s, source.id, title, kind, note),
                    '已确认并进入' + destination,
                  )
                }}
              >
                <div className="form-grid">
                  <Field label="提炼标题">
                    <input value={title} required onChange={(e) => setTitle(e.target.value)} />
                  </Field>
                  <Field label="信息性质">
                    <Choice
                      options={insightKinds}
                      value={kind}
                      onValueChange={(next) => setKind(next as InsightKind)}
                    />
                  </Field>
                </div>
                <Field label="待确认问题">
                  <textarea value={note} rows={2} onChange={(e) => setNote(e.target.value)} />
                </Field>
                <div className="actions">
                  <Button type="submit" icon={Check} variant="primary">
                    确认并进入{destination}
                  </Button>
                  <Button onClick={() => ask('结合当前信息分析待确认的问题')}>请助手分析</Button>
                </div>
              </form>
            ) : (
              <div className="actions">
                <Badge tone="blue">{insight.kind}</Badge>
                {req && <RefLink id={req.id} label={req.title} />}{' '}
                {task && <RefLink id={task.id} label={task.title} />}{' '}
                {kb && <RefLink id={kb.id} label={kb.title} />}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}
export function RequirementsPage() {
  const { space, nav, go, open } = useApp(),
    req = space.requirements.find((x) => x.id === nav.id)
  if (req) return <ReqDetail key={req.id} req={req} />
  const filter = nav.filter || '全部',
    list = space.requirements.filter((r) => filter === '全部' || r.phase === filter)
  return (
    <div className="page">
      <PageHead title="需求池" subtitle="整理问题与目标，确认值得推进的需求。">
        <Button variant="primary" icon={Plus} onClick={() => open('new-requirement')}>
          新建需求
        </Button>
      </PageHead>
      <div className="list-controls">
        <span>{space.requirements.length} 条需求</span>
        <Choice
          options={['全部', ...phases]}
          aria-label="需求阶段"
          value={filter}
          onValueChange={(next) => go('requirements', undefined, next)}
        />
      </div>
      <div className="panel">
        {list.map((r) => (
          <button className="record-row" key={r.id} onClick={() => go('requirements', r.id)}>
            <Glyph icon={Target} tone="blue" />
            <span className="record-copy">
              <strong>{r.title}</strong>
              <small>{r.goal || r.problem}</small>
            </span>
            <PriorityBadge value={r.priority} />
            <Badge tone="blue">{r.phase}</Badge>
            <ChevronRight size={15} />
          </button>
        ))}
        {!list.length && (
          <Empty title="当前阶段还没有需求">
            <Button onClick={() => open('new-requirement')}>创建需求</Button>
          </Empty>
        )}
      </div>
    </div>
  )
}
function ReqDetail({ req }: { req: Requirement }) {
  const { space, go, edit, ask } = useApp()
  const [draft, setDraft] = useState({ ...req }),
    [confirm, setConfirm] = useState(false)
  const locked = req.phase !== '需求分析'
  function change(key: keyof Requirement, value: string) {
    setDraft((prev) => ({ ...prev, [key]: value }))
  }
  const skill = skills.find((m) => m.name === draft.method) || skills[0]
  async function save(advance: boolean) {
    const ok = await edit(
      (s) => {
        const r = get(s.requirements, req.id)
        if (r.phase !== '需求分析') throw new Error('需求阶段已经变化。')
        if (!draft.title.trim() || !draft.problem.trim()) throw new Error('请填写标题和问题描述。')
        Object.assign(r, {
          title: draft.title.trim(),
          goal: draft.goal.trim(),
          problem: draft.problem.trim(),
          constraints: draft.constraints,
          options: draft.options,
          priority: draft.priority,
          method: draft.method,
          analysis: draft.analysis,
        })
        if (advance) confirmRequirement(s, r.id)
      },
      advance ? '需求已确认，已建立统一方案' : '分析已保存',
    )
    if (ok && advance) {
      setConfirm(false)
      go('design', req.id)
    }
  }
  return (
    <div className="page">
      <PageHead
        back={() => go('requirements')}
        title={req.title}
        subtitle={'需求分析 · ' + fullDate(req.at)}
      >
        <Button onClick={() => go('assets', req.id, undefined, '新建工作流')}>新建工作流</Button>
        <Badge tone="blue">{req.phase}</Badge>
      </PageHead>
      <div className="phase-strip">
        {phases.map((p, i) => (
          <span className={i <= phases.indexOf(req.phase) ? 'done' : ''} key={p}>
            <i />
            {p}
          </span>
        ))}
      </div>
      <section className="panel pad">
        <SectionHead title="需求信息">
          {req.sourceId && <RefLink id={req.sourceId} label="查看原始信息" />}
        </SectionHead>
        <div className="stack">
          <Field label="需求标题">
            <input
              readOnly={locked}
              value={draft.title}
              onChange={(e) => change('title', e.target.value)}
            />
          </Field>
          <div className="form-grid">
            <Field label="业务问题">
              <textarea
                readOnly={locked}
                rows={3}
                value={draft.problem}
                onChange={(e) => change('problem', e.target.value)}
              />
            </Field>
            <Field label="业务目标">
              <textarea
                readOnly={locked}
                rows={3}
                value={draft.goal}
                placeholder="希望达成的可观察结果"
                onChange={(e) => change('goal', e.target.value)}
              />
            </Field>
          </div>
          <div className="form-grid">
            <Field label="范围与约束">
              <textarea
                readOnly={locked}
                rows={2}
                value={draft.constraints}
                onChange={(e) => change('constraints', e.target.value)}
              />
            </Field>
            <Field label="备选方案">
              <textarea
                readOnly={locked}
                rows={2}
                value={draft.options}
                onChange={(e) => change('options', e.target.value)}
              />
            </Field>
          </div>
          <Field label="优先级">
            <Choice
              options={['P0', 'P1', 'P2', 'P3']}
              disabled={locked}
              value={draft.priority}
              onValueChange={(next) => change('priority', next)}
            />
          </Field>
        </div>
      </section>
      <section className="panel pad">
        <SectionHead title="需求分析 Skill">
          <BookOpen size={17} />
        </SectionHead>
        <div className="stack">
          <Field label="分析方法">
            <Choice
              options={skills.map((m) => m.name)}
              disabled={locked}
              value={draft.method}
              onValueChange={(next) => change('method', next)}
            />
          </Field>
          <div className="hint">
            <b>{skill.purpose}</b>
            <p>输入 · {skill.input}</p>
            <p>产出 · {skill.output}</p>
          </div>
          <Field label="分析记录">
            <textarea
              readOnly={locked}
              rows={5}
              value={draft.analysis}
              onChange={(e) => change('analysis', e.target.value)}
            />
          </Field>
          {!locked && (
            <div className="actions">
              <Button
                icon={ScanText}
                onClick={() =>
                  change(
                    'analysis',
                    [draft.analysis, analysisDraft(draft, draft.method)]
                      .filter(Boolean)
                      .join('\n\n'),
                  )
                }
              >
                插入分析提纲
              </Button>
              <Button
                icon={Sparkles}
                onClick={() =>
                  ask('用 ' + draft.method + ' 分析这条需求，列出事实依据与待验证假设。')
                }
              >
                请助手分析
              </Button>
            </div>
          )}
        </div>
      </section>
      <div className="actions end">
        {locked ? (
          <Button icon={ArrowRight} variant="primary" onClick={() => go('design', req.id)}>
            打开对应方案
          </Button>
        ) : (
          <>
            <Button icon={Save} onClick={() => save(false)}>
              保存分析
            </Button>
            <Button variant="primary" icon={Check} onClick={() => setConfirm(true)}>
              确认需求
            </Button>
          </>
        )}
      </div>
      {confirm && (
        <Dialog
          title="确认需求并开始方案设计"
          subtitle={req.title}
          onClose={() => setConfirm(false)}
        >
          <div className="form-body">
            <p>将保存当前分析和决策依据，并为该需求建立 Product Schema。</p>
            <blockquote>{draft.goal || '请先填写业务目标。'}</blockquote>
          </div>
          <Footer>
            <Button onClick={() => setConfirm(false)}>继续分析</Button>
            <Button variant="primary" onClick={() => save(true)} disabled={!draft.goal.trim()}>
              确认并进入方案
            </Button>
          </Footer>
        </Dialog>
      )}
    </div>
  )
}
