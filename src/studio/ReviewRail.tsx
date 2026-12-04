import { ModelPicker } from '../ModelPicker'
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  ClipboardList,
  Copy,
  FileText,
  History,
  PanelRightClose,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  WandSparkles,
  Workflow,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { entries } from '../../shared/search.mjs'
import { isWorkflowInstruction } from '../../shared/flow-catalog.mjs'
import { ChatPanel } from '../AgentPanel'
import { useFlowChat } from '../useFlowChat'
import { DraftDialog, resolveRunner } from '../Inference'
import { checks, get, last, propose, stamp, uid } from '../domain/engine'
import type { Artifact, FieldKey, Fields, Ref, Schema } from '../domain/types'
import { ChangeDialog } from '../pages/Changes'
import { useApp } from '../state'
import { Button, Dialog, Field, Footer, IconButton } from '../ui'
import { copy } from './text'

const remedies: Partial<Record<FieldKey, string>> = {
  exceptions: '记录失败批次与原因，向操作人显示失败提示。允许人工复核后重新执行，并保留重试记录。',
  permissions:
    '运营人员仅查看所属部门的数据。部门主管可查看本部门汇总结果，跨部门汇总与导出需单独授权。',
  metrics: '使用业务时区的自然月区间，含月初、不含次月月初。迟到数据单独标记并在复核后重新汇总。',
  flow: '提交请求\n校验配置\n处理业务数据\n核对结果',
  acceptance: '给定有效输入，输出应与已核实的业务数据一致。无权限或数据缺失时展示明确提示。',
  roles: '业务操作人\n业务负责人',
  states: '待处理 → 处理中 → 已完成',
}
export function ReviewRail({
  schema,
  artifact,
  locate,
  save,
  locked,
}: {
  schema: Schema
  artifact: Artifact
  locate: (q: string) => void
  save: () => Promise<boolean>
  locked: boolean
}) {
  const { space, data, edit, go, setAgent, notify } = useApp(),
    req = get(space.requirements, schema.reqId),
    sv = last(schema.versions)
  const check = checks(space, req.id)
  const reporting = /报表|对账/.test(req.title)
  const mapping: Record<string, [string, string, FieldKey, string]> = {
    异常处理: [
      reporting ? '报表生成失败处理机制未定义' : '异常处理机制未定义',
      '缺少失败重试、告警通知及人工处理流程。',
      'exceptions',
      '异常处理',
    ],
    用户角色与权限: [
      reporting ? '部门数据访问权限未明确' : '角色权限未明确',
      reporting ? '尚未定义各角色查看和下载报表的权限。' : '尚未定义各角色可访问的数据及操作范围。',
      'permissions',
      '权限规则',
    ],
    指标口径: [
      reporting ? '统计周期边界条件需确认' : '指标口径需确认',
      reporting
        ? '跨月归属和数据迟到时的处理方式待确认。'
        : '尚未明确衡量业务目标的指标和统计方式。',
      'metrics',
      '统计口径',
    ],
    核心流程与状态: [
      '核心流程与状态缺少定义',
      '补充操作步骤与允许的状态变化。',
      'flow',
      '整体流程',
    ],
    验收条件: ['验收条件需要补充', '应明确可观察的输出与预期结果。', 'acceptance', '验收标准'],
  }
  const issues = check
    .filter((c) => !c.ok)
    .map((c) => {
      const m = mapping[c.label]
      return {
        title: m?.[0] || c.label + '待核对',
        detail: m?.[1] || c.detail,
        field: m?.[2],
        section: m?.[3] || c.label,
        suggestion: c.detail,
      }
    })
    .sort((a, b) => Number(b.field === 'exceptions') - Number(a.field === 'exceptions'))
  const suggestions = [
    ...(!req.options.trim()
      ? [
          {
            title: '补充方案取舍依据',
            detail: '记录至少一条备选路径，以及选择当前方案的原因。',
            section: '范围约束',
          },
        ]
      : []),
    ...(!/边界|跨月|越权|重复/.test(sv.fields.acceptance)
      ? [
          {
            title: '扩展边界验收用例',
            detail: '在主流程之外加入边界或异常输入的验收条件。',
            section: '验收标准',
          },
        ]
      : []),
  ]
  const passed = check.filter((c) => c.ok),
    runner = resolveRunner(data.settings, true),
    all = useMemo(() => entries(space), [space])
  const related = space.knowledge.filter((k) => k.refIds.includes(req.id)).slice(-3)
  const [tab, setTab] = useState('问题与风险'),
    [chat, setChat] = useState(false),
    [expanded, setExpanded] = useState(''),
    [modal, setModal] = useState(''),
    [q, setQ] = useState(''),
    [question, setQuestion] = useState(''),
    [attachments, setAttachments] = useState<string[]>([])
  const conversation = useFlowChat(true, artifact.id, attachments)
  const [fix, setFix] = useState<Partial<Fields>>({}),
    [requestId, setRequestId] = useState(''),
    [list, setList] = useState('')
  const cr = space.changes.find((c) => c.id === requestId)
  function beginFix(fields: (FieldKey | undefined)[]) {
    const next: Partial<Fields> = {}
    const proposals = reporting
      ? remedies
      : {
          ...remedies,
          permissions: '按业务角色列出可查看和可修改的数据范围。操作前校验权限，越权时提示并记录。',
          metrics: '记录与业务目标对应的指标名称、单位、数据来源、观察窗口，以及缺失值处理方式。',
        }
    for (const k of fields) {
      if (k) {
        const current = sv.fields[k].trim()
        next[k] =
          current && !/^(待确认|待补充|待定)[。.]?$/.test(current) ? current : proposals[k] || ''
        if (k === 'flow' && !sv.fields.states.trim()) next.states = remedies.states
        if (k === 'permissions' && !sv.fields.roles.trim()) next.roles = remedies.roles
      }
    }
    if (!Object.keys(next).length) {
      go('design', schema.id, undefined, '方案模型')
      return
    }
    setFix(next)
    setModal('fix')
  }
  function questions() {
    setList(
      [
        req.title + ' · 评审提问清单',
        ...issues.map((v, i) => i + 1 + '. ' + v.title + '。' + v.suggestion),
        ...suggestions.map((v) => '补充讨论：' + v.detail),
      ].join('\n\n'),
    )
    setModal('questions')
  }
  const refs: Ref[] = [
    { id: artifact.id, title: artifact.title, page: 'design' },
    ...related.map((k) => ({ id: k.id, title: k.title, page: 'knowledge' as const })),
    ...attachments.flatMap((id) => {
      const x = all.find((r) => r.id === id)
      return x ? [{ id, title: x.title, page: x.page }] : []
    }),
  ]
  const context = refs.map((r) => ({
    id: r.id,
    title: r.title,
    content: all.find((v) => v.id === r.id)?.text.slice(0, 3500) || '',
  }))
  function send() {
    if (window.pmflow && isWorkflowInstruction(q)) {
      go('assets', req.id, q.replace(/^\s*\/(?:工作流|flow)\s*/i, ''), '新建工作流')
      return
    }
    if (conversation.send(q)) {
      setQ('')
      setChat(true)
    }
  }
  const fieldName: Partial<Record<FieldKey, string>> = {
    exceptions: '异常处理',
    permissions: '权限规则',
    metrics: '统计口径',
    flow: '业务流程',
    acceptance: '验收标准',
    roles: '用户角色',
    states: '状态流转',
  }
  return (
    <aside className="review-rail">
      {!chat && (
        <div className="review-top">
          <Sparkles size={21} />
          <strong>Flow 助手</strong>
          <ModelPicker review disabled={!!conversation.pending} />
          <IconButton icon={History} label="查看助手对话" onClick={() => setChat(!chat)} />
          <IconButton icon={PanelRightClose} label="收起助手" onClick={() => setAgent(false)} />
        </div>
      )}
      {chat ? (
        <div className="studio-chat">
          <button className="back" onClick={() => setChat(false)}>
            <ArrowLeft size={13} />
            返回方案检查
          </button>
          <ChatPanel chat={conversation} />
        </div>
      ) : (
        <>
          <div className="review-scroll">
            <div className="review-prompt">
              请检查当前 PRD 是否存在业务逻辑遗漏、边界条件缺失或风险点，并给出改进建议。
            </div>
            <div className="review-block">
              <div className="review-result">
                <CheckCircle2 size={22} />
                <div>
                  <strong title="依据当前方案模型、交付物版本和流程图执行本地结构检查">
                    方案检查完成
                  </strong>
                  <p>
                    共发现 {issues.length} 个需关注的问题，{suggestions.length} 个优化建议
                  </p>
                </div>
                {runner !== 'local' && (
                  <button
                    className="model-review"
                    onClick={() => {
                      setQuestion(
                        '请根据所附 PRD 和知识依据复核业务逻辑、边界条件和风险。逐项列出文档依据、影响及修订建议，标明需要人工确认的判断。',
                      )
                      setModal('ask')
                    }}
                  >
                    模型复核
                  </button>
                )}
              </div>
              <div className="review-switch">
                {[
                  ['问题与风险', issues.length],
                  ['优化建议', suggestions.length],
                  ['通过项', passed.length],
                ].map(([name, n]) => (
                  <button
                    key={name}
                    className={tab === name ? 'on' : ''}
                    onClick={() => {
                      setTab(String(name))
                      setExpanded('')
                    }}
                  >
                    {name}
                    <b>{n}</b>
                  </button>
                ))}
              </div>
              <div className="review-cards">
                {tab === '问题与风险' ? (
                  issues.length ? (
                    issues.map((v, i) => (
                      <div className="issue-card" key={v.title}>
                        <button onClick={() => setExpanded(expanded === v.title ? '' : v.title)}>
                          {i === 0 ? (
                            <CircleAlert className="danger" size={20} />
                          ) : (
                            <TriangleAlert className="warning" size={20} />
                          )}
                          <span>
                            <strong>{v.title}</strong>
                            <small>{v.detail}</small>
                            <small>建议：{v.suggestion}</small>
                          </span>
                          <ChevronRight size={13} />
                        </button>
                        {expanded === v.title && (
                          <div className="issue-actions">
                            <button onClick={() => locate(v.section)}>定位正文</button>
                            {!locked && (
                              <button onClick={() => beginFix([v.field])}>起草修订</button>
                            )}
                          </div>
                        )}
                      </div>
                    ))
                  ) : (
                    <p className="rail-empty">当前结构检查均已通过。</p>
                  )
                ) : tab === '优化建议' ? (
                  suggestions.map((v) => (
                    <div className="issue-card" key={v.title}>
                      <button onClick={() => locate(v.section)}>
                        <Sparkles size={16} />
                        <span>
                          <strong>{v.title}</strong>
                          <small>{v.detail}</small>
                        </span>
                        <ChevronRight size={13} />
                      </button>
                    </div>
                  ))
                ) : (
                  passed.map((v) => (
                    <div className="checked-row" key={v.label}>
                      <CheckCircle2 size={15} />
                      {v.label}
                      <small>通过</small>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="quick-section">
              <h3>快捷操作</h3>
              <div className="quick-grid">
                <button
                  disabled={locked || !issues.length}
                  onClick={() => beginFix(issues.map((v) => v.field))}
                >
                  <WandSparkles />
                  修复上述问题<span>（草案）</span>
                </button>
                <button onClick={questions}>
                  <ClipboardList />
                  生成评审提问清单
                </button>
                <button disabled={locked} onClick={() => beginFix(['exceptions'])}>
                  <Workflow />
                  补充异常处理流程
                </button>
                <button disabled={locked} onClick={() => beginFix(['permissions'])}>
                  <ShieldCheck />
                  完善权限设计
                </button>
              </div>
            </div>
            <div className="rail-knowledge">
              <h3>
                相关知识参考 <b>{related.length}</b>
              </h3>
              {related.length ? (
                related.map((k) => (
                  <button key={k.id} onClick={() => go('knowledge', k.id)}>
                    <FileText size={14} />
                    <span>{k.title}</span>
                    <ChevronRight size={13} />
                  </button>
                ))
              ) : (
                <small>当前需求尚未关联知识。</small>
              )}
            </div>
          </div>
          <div className="studio-composer">
            <button aria-label="附加上下文" title="附加上下文" onClick={() => setModal('attach')}>
              <Plus size={18} />
              {attachments.length > 0 && <sup>{attachments.length}</sup>}
            </button>
            <input
              aria-label="继续提问"
              value={q}
              onChange={(ev) => setQ(ev.target.value)}
              placeholder="问问这份方案，或继续聊…"
              onKeyDown={(ev) => {
                if (ev.key === 'Enter' && !ev.nativeEvent.isComposing) void send()
              }}
            />
            <button
              className="paper-send"
              aria-label="发送工作指令"
              disabled={!q.trim() || !!conversation.pending}
              onClick={send}
            >
              <Send size={15} />
            </button>
          </div>
        </>
      )}
      {modal === 'fix' && (
        <Dialog
          title="方案修订草案"
          subtitle="核对建议的业务规则，再预览对交付物的影响。"
          wide
          onClose={() => setModal('')}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (!(await save())) return
              let id = ''
              if (
                await edit((s) => {
                  const current = get(s.schemas, schema.id)
                  if (last(current.versions).version !== sv.version)
                    throw new Error('方案已更新，请重新检查。')
                  id = propose(
                    s,
                    schema.id,
                    { ...sv.fields, ...fix },
                    '根据方案自检修订：' +
                      Object.keys(fix)
                        .map((k) => fieldName[k as FieldKey] || k)
                        .join('、'),
                  ).id
                }, '修订草案已生成')
              ) {
                setRequestId(id)
                setModal('')
              }
            }}
          >
            <div className="form-body stack">
              {Object.entries(fix).map(([k, v]) => (
                <Field key={k} label={fieldName[k as FieldKey] || k}>
                  <textarea
                    rows={3}
                    required
                    value={v}
                    onChange={(e) => setFix({ ...fix, [k]: e.target.value })}
                  />
                </Field>
              ))}
            </div>
            <Footer>
              <Button onClick={() => setModal('')}>取消</Button>
              <Button variant="primary" type="submit">
                预览关联变更
              </Button>
            </Footer>
          </form>
        </Dialog>
      )}
      {cr && <ChangeDialog change={cr} close={() => setRequestId('')} />}
      {modal === 'questions' && (
        <Dialog title="评审提问清单" onClose={() => setModal('')}>
          <div className="form-body">
            <Field label="评审议题">
              <textarea rows={11} value={list} onChange={(e) => setList(e.target.value)} />
            </Field>
          </div>
          <Footer>
            <Button
              icon={Copy}
              onClick={async () => {
                try {
                  await copy(list)
                  notify('提问清单已复制')
                } catch (e) {
                  notify(String(e), true)
                }
              }}
            >
              复制
            </Button>
            <Button
              variant="primary"
              onClick={async () => {
                if (
                  await edit((s) => {
                    s.knowledge.unshift({
                      id: uid('kb'),
                      title: req.title + ' · 评审提问清单',
                      at: stamp(),
                      kind: '方法笔记',
                      body: list,
                      refIds: [req.id, artifact.id],
                    })
                  }, '清单已保存到知识库')
                )
                  setModal('')
              }}
            >
              保存到知识库
            </Button>
          </Footer>
        </Dialog>
      )}
      {modal === 'attach' && (
        <Dialog title="选择本次提问的上下文" onClose={() => setModal('')}>
          <div className="form-body stack">
            {all
              .filter((x) => x.page === 'inbox' || x.page === 'knowledge')
              .slice(0, 40)
              .map((x) => (
                <label key={x.id} className="check-choice">
                  <input
                    type="checkbox"
                    checked={attachments.includes(x.id)}
                    onChange={(e) =>
                      setAttachments(
                        e.target.checked
                          ? [...attachments, x.id].slice(-4)
                          : attachments.filter((v) => v !== x.id),
                      )
                    }
                  />
                  {x.title}
                </label>
              ))}
          </div>
          <Footer>
            <Button onClick={() => setModal('')} variant="primary">
              确定
            </Button>
          </Footer>
        </Dialog>
      )}
      {modal === 'ask' && (
        <DraftDialog
          review
          title="结合当前方案分析"
          instruction={question}
          context={context}
          refs={refs}
          onClose={() => setModal('')}
          onApply={async (_, runId) => {
            if (await conversation.continueFrom(runId)) {
              setModal('')
              setChat(true)
              setQ('')
            }
          }}
          applyLabel="查看执行记录"
        />
      )}
    </aside>
  )
}
