import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  ClipboardCheck,
  GitCompareArrows,
  GitPullRequest,
  Layers3,
  Pencil,
  Plus,
  Sparkles,
} from 'lucide-react'
import { useState } from 'react'
import { approveReview, checks, generate, get, last, propose, submitReview } from '../domain/engine'
import {
  artifactKinds,
  fieldLabels,
  type ArtifactKind,
  type FieldKey,
  type Schema,
} from '../domain/types'
import { DraftDialog } from '../Inference'
import { useApp } from '../state'
import {
  Badge,
  Button,
  Dialog,
  Empty,
  Field,
  Footer,
  Glyph,
  PageHead,
  RefLink,
  SectionHead,
  Tabs,
  fullDate,
} from '../ui'
import { ArtifactDetail, ArtifactList } from './Artifacts'
import { ChangeDialog, SchemaEditor, fieldKeys } from './Changes'
import { artIcon, artTone } from './Home'

const schemaTabs = ['方案模型', '交付物', '评审检查', '变更记录']
export function DesignPage() {
  const { space, nav, go } = useApp()
  const artifact = space.artifacts.find((a) => a.id === nav.id)
  if (artifact) return <ArtifactDetail key={artifact.id} artifact={artifact} />
  const review = space.reviews.find((a) => a.id === nav.id)
  const schema = space.schemas.find(
    (s) => s.id === nav.id || s.reqId === nav.id || s.reqId === review?.reqId,
  )
  if (schema)
    return <SchemaDetail key={schema.id} schema={schema} initialTab={review ? '评审检查' : nav.tab} />
  return (
    <div className="page">
      <PageHead title="方案设计" subtitle="从统一的 Product Schema 生成和维护交付物。">
        <Button icon={Plus} onClick={() => go('requirements')}>
          从需求开始
        </Button>
      </PageHead>
      <div className="panel">
        {space.schemas.length ? (
          space.schemas.map((s) => (
            <button key={s.id} className="record-row" onClick={() => go('design', s.id)}>
              <Glyph icon={Layers3} tone="teal" />
              <span className="record-copy">
                <strong>{s.title}</strong>
                <small>
                  Product Schema v{last(s.versions).version} ·{' '}
                  {space.artifacts.filter((a) => a.schemaId === s.id).length} 项交付物
                </small>
              </span>
              <Badge tone="blue">{space.requirements.find((r) => r.id === s.reqId)?.phase}</Badge>
              <ChevronRight size={15} />
            </button>
          ))
        ) : (
          <Empty title="确认需求后将建立方案模型" icon={Layers3}>
            <Button onClick={() => go('requirements')}>打开需求池</Button>
          </Empty>
        )}
      </div>
    </div>
  )
}
function SchemaDetail({ schema, initialTab }: { schema: Schema; initialTab?: string }) {
  const { space, go, edit } = useApp(),
    req = get(space.requirements, schema.reqId),
    version = last(schema.versions),
    arts = space.artifacts.filter((a) => a.schemaId === schema.id)
  const tab = schemaTabs.includes(initialTab || '') ? initialTab! : '方案模型'
  const [modal, setModal] = useState(''),
    [changeId, setChangeId] = useState(''),
    [note, setNote] = useState(''),
    [kindSelection, setKindSelection] = useState<ArtifactKind[]>([])
  const change = space.changes.find((c) => c.id === changeId)
  const report = checks(space, req.id),
    unresolved = report.filter((c) => !c.ok).length,
    locked = ['已上线', '已复盘'].includes(req.phase)
  const pending = space.changes.filter((c) => c.reqId === req.id && c.state === '待确认')
  const missing = artifactKinds.filter((k) => !arts.some((a) => a.kind === k))
  const refs = [
    { id: schema.id, title: schema.title, page: 'design' as const },
    { id: req.id, title: req.title, page: 'requirements' as const },
  ]
  const context = [
    { id: req.id, title: '已确认需求', content: [req.problem, req.goal, req.constraints].join('\n') },
    {
      id: schema.id,
      title: 'Product Schema v' + version.version,
      content: JSON.stringify(version.fields, null, 2),
    },
  ]
  async function proposeAi(raw: string) {
    const bare = raw
      .trim()
      .replace(/^```(?:json)?\s{0,}/i, '')
      .replace(/\s*```$/, '')
    let parsed
    try {
      parsed = JSON.parse(bare)
    } catch {
      throw new Error('草案需要是有效的 JSON 对象。')
    }
    if (
      !parsed ||
      Array.isArray(parsed) ||
      typeof parsed !== 'object' ||
      Object.keys(parsed).some(
        (k) => !fieldKeys.includes(k as FieldKey) || typeof parsed[k] !== 'string',
      )
    )
      throw new Error('草案包含未知字段或无效字段值。')
    let id = ''
    if (
      await edit((s) => {
        id = propose(
          s,
          schema.id,
          { ...version.fields, ...parsed },
          '根据需求与当前方案生成模型草案。',
        ).id
      }, '草案已进入变更确认')
    ) {
      setModal('')
      setChangeId(id)
    }
  }
  return (
    <div className="page">
      <PageHead
        back={() => go('design')}
        title={schema.title}
        subtitle={'Product Schema · v' + version.version + ' · ' + req.phase}
      >
        <RefLink id={req.id} label="关联需求" />
      </PageHead>
      <Tabs items={schemaTabs} value={tab} change={(v) => go('design', schema.id, undefined, v)} />
      {pending.length > 0 && (
        <button className="pending-banner" onClick={() => setChangeId(pending[0].id)}>
          <GitPullRequest size={16} />
          {pending.length} 条方案变更等待确认
          <ArrowRight size={14} />
        </button>
      )}
      {tab === '方案模型' && (
        <>
          <section className="panel pad">
            <SectionHead title="统一方案模型">
              <Badge tone="blue">v{version.version}</Badge>
            </SectionHead>
            <div className="schema-grid">
              {fieldKeys.map((k) => (
                <div key={k}>
                  <small>{fieldLabels[k]}</small>
                  <p className={!version.fields[k] ? 'unknown' : ''}>{version.fields[k] || '待确认'}</p>
                </div>
              ))}
            </div>
          </section>
          {!locked && (
            <div className="actions end">
              <Button icon={Sparkles} onClick={() => setModal('ai-schema')}>
                AI 方案草案
              </Button>
              <Button icon={Pencil} variant="primary" onClick={() => setModal('edit')}>
                编辑方案模型
              </Button>
            </div>
          )}
        </>
      )}
      {tab === '交付物' && (
        <>
          <SectionHead title="关联交付物" count={arts.length}>
            {!!missing.length && !locked && (
              <Button
                icon={Plus}
                variant="primary"
                onClick={() => {
                  setKindSelection(missing.includes('PRD') ? ['PRD'] : [missing[0]])
                  setModal('generate')
                }}
              >
                生成交付物
              </Button>
            )}
          </SectionHead>
          <div className="panel">
            <ArtifactList items={arts} />
          </div>
          {req.phase === '方案设计' && arts.length > 0 && (
            <div className="actions end">
              <Button
                icon={ClipboardCheck}
                onClick={async () => {
                  if (await edit((s) => submitReview(s, req.id), '已提交方案评审'))
                    go('design', schema.id, undefined, '评审检查')
                }}
              >
                提交评审
              </Button>
            </div>
          )}
        </>
      )}
      {tab === '评审检查' && (
        <>
          <section className="panel pad">
            <SectionHead title="方案自检">
              <Badge tone={unresolved ? 'amber' : 'green'}>
                {unresolved ? unresolved + ' 项待确认' : '检查通过'}
              </Badge>
            </SectionHead>
            <div className="checks">
              {report.map((c) => (
                <div key={c.label}>
                  {c.ok ? (
                    <CheckCircle2 className="ink-green" size={18} />
                  ) : (
                    <CircleAlert className="ink-amber" size={18} />
                  )}
                  <span>
                    <strong>{c.label}</strong>
                    <small>{c.detail}</small>
                  </span>
                  <Badge tone={c.ok ? 'green' : 'amber'}>{c.ok ? '通过' : '待确认'}</Badge>
                </div>
              ))}
            </div>
          </section>
          <div className="actions end">
            {!locked && (
              <Button icon={Pencil} onClick={() => setModal('edit')}>
                补充方案
              </Button>
            )}
            <Button icon={Sparkles} onClick={() => setModal('ai-review')}>
              语义评审
            </Button>
            {req.phase === '方案设计' && (
              <Button
                variant="primary"
                onClick={() => edit((s) => submitReview(s, req.id), '已提交评审')}
              >
                提交评审
              </Button>
            )}
            {req.phase === '方案评审' && (
              <Button variant="primary" icon={Check} onClick={() => setModal('approve')}>
                确认评审
              </Button>
            )}
          </div>
          {space.reviews
            .filter((r) => r.reqId === req.id)
            .map((r) => (
              <div className="panel pad" key={r.id}>
                <SectionHead title={'评审记录 · v' + r.schemaVersion}>
                  <Badge tone="green">已通过</Badge>
                </SectionHead>
                <p className="pre">{r.note || '结构检查已通过。'}</p>
                <small className="muted">{fullDate(r.at)}</small>
              </div>
            ))}
        </>
      )}
      {tab === '变更记录' && (
        <div className="panel">
          {space.changes
            .filter((c) => c.reqId === req.id)
            .map((c) => (
              <button key={c.id} className="record-row" onClick={() => setChangeId(c.id)}>
                <Glyph icon={GitCompareArrows} tone="purp" />
                <span className="record-copy">
                  <strong>{c.reason}</strong>
                  <small>
                    基线 v{c.base} · {fullDate(c.at)}
                  </small>
                </span>
                <Badge tone={c.state === '待确认' ? 'amber' : 'green'}>{c.state}</Badge>
                <ChevronRight size={14} />
              </button>
            ))}
          {!space.changes.some((c) => c.reqId === req.id) && <Empty title="当前没有方案变更" />}
        </div>
      )}
      {modal === 'edit' && (
        <SchemaEditor
          schema={schema}
          close={() => setModal('')}
          done={(id) => {
            setModal('')
            setChangeId(id)
          }}
        />
      )}
      {change && <ChangeDialog key={change.id} change={change} close={() => setChangeId('')} />}
      {modal === 'generate' && (
        <Dialog
          title="选择交付物"
          subtitle={'使用 ' + schema.title + ' · 方案 v' + version.version + ' 生成'}
          onClose={() => setModal('')}
        >
          <div className="form-body stack">
            {missing.map((k) => (
              <label className="check-choice" key={k}>
                <input
                  type="checkbox"
                  checked={kindSelection.includes(k)}
                  onChange={(e) =>
                    setKindSelection(
                      e.target.checked ? [...kindSelection, k] : kindSelection.filter((v) => v !== k),
                    )
                  }
                />
                <Glyph small icon={artIcon[k]} tone={artTone[k]} />
                {k}
              </label>
            ))}
          </div>
          <Footer>
            <Button onClick={() => setModal('')}>取消</Button>
            <Button
              variant="primary"
              disabled={!kindSelection.length}
              onClick={async () => {
                if (await edit((s) => generate(s, req.id, kindSelection), '交付物已生成')) setModal('')
              }}
            >
              确认生成
            </Button>
          </Footer>
        </Dialog>
      )}
      {modal === 'approve' && (
        <Dialog
          title="确认方案评审"
          subtitle={'确认后进入交付跟进 · 方案 v' + version.version}
          onClose={() => setModal('')}
        >
          <div className="form-body">
            <Field
              label={unresolved ? '未决项的处理决定' : '评审结论（选填）'}
              hint={
                unresolved
                  ? '仍有 ' + unresolved + ' 项待确认，请记录处置方式或返回补充方案。'
                  : undefined
              }
            >
              <textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
          <Footer>
            <Button onClick={() => setModal('')}>返回</Button>
            <Button
              variant="primary"
              onClick={async () => {
                if (await edit((s) => approveReview(s, req.id, note), '评审决定已记录')) {
                  setModal('')
                  go('delivery', req.id)
                }
              }}
            >
              确认通过并交付
            </Button>
          </Footer>
        </Dialog>
      )}
      {modal === 'ai-schema' && (
        <DraftDialog
          title="生成方案草案"
          instruction={
            '依据已确认需求补充 Product Schema，只返回 JSON 对象。允许字段为 ' +
            fieldKeys.join('、') +
            '，值为字符串，多步骤用换行。不确定的字段保留空值。'
          }
          context={context}
          refs={refs}
          onClose={() => setModal('')}
          onApply={proposeAi}
          applyLabel="预览关联变更"
        />
      )}
      {modal === 'ai-review' && (
        <DraftDialog
          review
          title="方案语义评审"
          instruction="评审业务合理性、遗漏和风险。按证据、问题、待确认事项组织意见。"
          context={context}
          refs={refs}
          onClose={() => setModal('')}
          onApply={(text) => {
            setNote(text)
            setModal(req.phase === '方案评审' ? 'approve' : '')
          }}
          applyLabel={req.phase === '方案评审' ? '带入评审结论' : '保存到执行记录'}
        />
      )}
    </div>
  )
}
