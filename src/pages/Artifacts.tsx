import { ChevronRight, Download, FileText, History, Save, Sparkles, Workflow } from 'lucide-react'
import { useRef, useState } from 'react'
import { FlowPreview } from '../FlowPreview'
import { artifactPresentation, isDiagram, previewPolicy } from '../domain/artifacts'
import { editArtifact, get, last } from '../domain/engine'
import { type Artifact } from '../domain/types'
import { DraftDialog } from '../Inference'
import { exportText, useApp } from '../state'
import { Badge, Button, Empty, Field, Glyph, PageHead, Tabs, TextPreview, fullDate } from '../ui'
import { artIcon, artTone } from './Home'
import { JobDetail, JobList, OutputList } from '../runtime/FlowAssets'
import { useFlows } from '../runtime/FlowContext'
import { PlanDialog } from '../runtime/PlanDialog'

export function ProjectAssetsPage() {
  const { space, nav, go } = useApp()
  const { jobs, error } = useFlows()
  const tab = nav.tab === '工作流' || nav.tab === '工作流成果' ? nav.tab : '项目文档'
  const [jobId, stepId] = (nav.id || '').split('/')
  const job = jobs.find((j) => j.id === jobId)
  if (job) return <JobDetail key={job.id} job={job} initial={stepId || nav.filter} />
  const asset = space.artifacts.find((item) => item.id === nav.id)
  if (asset && !nav.tab) return <ArtifactDetail key={asset.id} artifact={asset} />
  return (
    <div className="page">
      <PageHead
        title="项目资产"
        subtitle={
          space.title +
          ' · ' +
          space.artifacts.length +
          ' 份项目文档 · ' +
          jobs.reduce((n, j) => n + j.steps.filter((s) => s.asset).length, 0) +
          ' 份工作流成果'
        }
      >
        <Button
          icon={Workflow}
          variant="primary"
          onClick={() => go('assets', undefined, undefined, '新建工作流')}
        >
          新建工作流
        </Button>
      </PageHead>
      <Tabs
        items={['项目文档', '工作流成果', '工作流']}
        value={tab}
        change={(v) => go('assets', undefined, undefined, v)}
      />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {tab === '工作流' ? (
        <JobList jobs={jobs} />
      ) : tab === '工作流成果' ? (
        <OutputList jobs={jobs} />
      ) : (
        <div className="panel">
          <ArtifactList items={space.artifacts} page="assets" />
        </div>
      )}
      {nav.tab === '新建工作流' &&
        (window.pmflow && space.requirements.length ? (
          <PlanDialog
            key={nav.id + '-' + nav.filter}
            reqId={nav.id}
            initial={nav.filter || ''}
            jobs={jobs}
            close={() => go('assets', undefined, undefined, '工作流')}
          />
        ) : (
          <Empty
            icon={Workflow}
            title={
              window.pmflow
                ? '先创建一条需求，即可关联工作流成果。'
                : '请在 PMFlow 桌面版运行工作流。'
            }
          >
            {window.pmflow && <Button onClick={() => go('requirements')}>打开需求池</Button>}
          </Empty>
        ))}
    </div>
  )
}

export function ArtifactList({
  items,
  page = 'design',
}: {
  items: Artifact[]
  page?: 'design' | 'assets'
}) {
  const { go } = useApp()
  return items.length ? (
    <>
      {items.map((a) => (
        <button className="record-row" key={a.id} onClick={() => go(page, a.id)}>
          <Glyph icon={artIcon[a.kind]} tone={artTone[a.kind]} />
          <span className="record-copy">
            <strong>{a.title}</strong>
            <small>
              {a.kind} · 方案 v{last(a.versions).schemaVersion}
            </small>
          </span>
          <Badge>v{last(a.versions).version}</Badge>
          <ChevronRight size={15} />
        </button>
      ))}
    </>
  ) : (
    <Empty title="尚未生成交付物" icon={FileText} />
  )
}
export function ArtifactDetail({ artifact: a }: { artifact: Artifact }) {
  const { space, nav, go, edit, notify } = useApp(),
    latest = last(a.versions),
    req = get(space.requirements, a.reqId),
    locked = ['已上线', '已复盘'].includes(req.phase)
  const [tab, setTab] = useState('预览'),
    [selected, setSelected] = useState(latest.version),
    [body, setBody] = useState(latest.body),
    [base, setBase] = useState(latest.version)
  const [ai, setAi] = useState<{ start: number; end: number; original: string } | null>(null),
    editor = useRef<HTMLTextAreaElement>(null)
  const version = a.versions.find((v) => v.version === selected) || latest
  const ext = a.kind === '交互原型' ? 'html' : isDiagram(a.kind) ? 'mmd' : 'md'
  function beginEdit() {
    setSelected(latest.version)
    setBase(latest.version)
    setBody(latest.body)
    setTab('编辑')
  }
  return (
    <div className="page">
      <PageHead
        back={() =>
          nav.page === 'assets' ? go('assets') : go('design', a.schemaId, undefined, '交付物')
        }
        title={a.title}
        subtitle={'交付物 v' + version.version + ' · 源方案 v' + version.schemaVersion}
      >
        <Button
          icon={Download}
          onClick={async () => {
            try {
              if (
                await exportText(
                  a.title + '-v' + version.version + '.' + ext,
                  artifactPresentation(a.kind, version),
                )
              )
                notify('交付物已导出')
            } catch (e) {
              notify(String(e), true)
            }
          }}
        >
          导出
        </Button>
      </PageHead>
      <Tabs
        items={locked ? ['预览', '版本历史'] : ['预览', '编辑', '版本历史']}
        value={tab}
        change={(t) => (t === '编辑' ? beginEdit() : setTab(t))}
      />
      {tab === '版本历史' ? (
        <div className="panel">
          {[...a.versions].reverse().map((v) => (
            <button
              className="record-row"
              key={v.version}
              onClick={() => {
                setSelected(v.version)
                setTab('预览')
              }}
            >
              <Glyph icon={History} />
              <span className="record-copy">
                <strong>版本 v{v.version}</strong>
                <small>
                  {fullDate(v.at)} · {v.manual ? '人工编辑' : '方案生成'} · 方案 v{v.schemaVersion}
                </small>
              </span>
              <ChevronRight size={15} />
            </button>
          ))}
        </div>
      ) : tab === '编辑' ? (
        <section className="panel pad stack">
          <Field
            label={
              isDiagram(a.kind)
                ? 'Mermaid 图表源码'
                : a.kind === '交互原型'
                  ? 'HTML 原型源码'
                  : '文档内容'
            }
          >
            <textarea
              className="code-editor"
              rows={18}
              ref={editor}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </Field>
          <div className="actions end">
            <Button
              icon={Sparkles}
              onClick={() => {
                const el = editor.current!
                if (el.selectionStart === el.selectionEnd) {
                  notify('请先在编辑框中选中要修改的片段。', true)
                  return
                }
                setAi({
                  start: el.selectionStart,
                  end: el.selectionEnd,
                  original: body.slice(el.selectionStart, el.selectionEnd),
                })
              }}
            >
              AI 局部修改
            </Button>
            <Button
              icon={Save}
              variant="primary"
              onClick={async () => {
                if (
                  await edit((s) => {
                    editArtifact(get(s.artifacts, a.id), body, base)
                    const r = get(s.requirements, a.reqId)
                    if (r.phase === '交付中' && body !== latest.body) r.phase = '方案评审'
                  }, '交付物版本已保存')
                ) {
                  setSelected(body === latest.body ? base : base + 1)
                  setTab('预览')
                }
              }}
            >
              保存版本
            </Button>
          </div>
        </section>
      ) : (
        <section className="panel pad">
          {version.version !== latest.version && (
            <div className="hint">正在查看历史版本 v{version.version}。</div>
          )}
          {a.kind === '交互原型' ? (
            <iframe
              className="prototype"
              title="交互原型预览"
              sandbox=""
              srcDoc={previewPolicy + artifactPresentation(a.kind, version)}
            />
          ) : isDiagram(a.kind) ? (
            <FlowPreview body={version.body} />
          ) : (
            <TextPreview body={version.body} />
          )}
        </section>
      )}
      {ai && (
        <DraftDialog
          title="AI 局部修改"
          instruction="修改所选片段，保持业务规则与方案一致。仅返回替换内容。"
          context={[
            { id: a.id, title: '所选片段', content: ai.original },
            {
              id: a.schemaId,
              title: '当前方案',
              content: JSON.stringify(last(get(space.schemas, a.schemaId).versions).fields),
            },
          ]}
          refs={[{ id: a.id, title: a.title, page: nav.page }]}
          onClose={() => setAi(null)}
          onApply={(value) => {
            setBody(body.slice(0, ai.start) + value + body.slice(ai.end))
            setAi(null)
          }}
          applyLabel="替换编辑器中的选区"
        />
      )}
    </div>
  )
}
