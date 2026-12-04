import { useEffect, useState } from 'react'
import {
  ArrowRight,
  CheckCheck,
  ChevronRight,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  GitBranch,
  Link2,
  Pause,
  Play,
  Workflow,
  X,
} from 'lucide-react'
import { byCapability, type CapabilityId } from '../../shared/flow-catalog.mjs'
import { costLabel, providers, tokens } from '../domain/models'
import { Choice } from '../Choice'
import { FlowPreview as FlowDiagram } from '../FlowPreview'
import { useApp } from '../state'
import { Badge, Button, Dialog, Empty, Footer, Glyph, PageHead, SectionHead, fullDate } from '../ui'
import {
  readableError,
  states,
  type Approval,
  type FlowJob,
  type FlowPreview,
  type FlowStep,
} from './types'
import './flow.css'

export function JobList({ jobs }: { jobs: FlowJob[] }) {
  const { go } = useApp()
  return (
    <div className="panel">
      {jobs.length ? (
        jobs.map((j) => (
          <button
            className="record-row"
            key={j.id}
            onClick={() => go('assets', j.id, undefined, '工作流')}
          >
            <Glyph icon={Workflow} />
            <span className="record-copy">
              <strong>{j.instruction}</strong>
              <small>
                {j.reqTitle} · {fullDate(j.at)} · {j.steps.filter((s) => s.state === 'done').length}
                /{j.steps.length} 步
              </small>
            </span>
            <Badge tone={j.state === 'done' ? 'green' : 'blue'}>{states[j.state]}</Badge>
            <ChevronRight size={15} />
          </button>
        ))
      ) : (
        <Empty icon={Workflow} title="当前项目还没有工作流" />
      )}
    </div>
  )
}
export function OutputList({ jobs }: { jobs: FlowJob[] }) {
  const { go } = useApp()
  const outputs = jobs.flatMap((j) => j.steps.filter((s) => s.asset).map((s) => ({ j, s })))
  return (
    <div className="panel">
      {outputs.length ? (
        outputs.map(({ j, s }) => (
          <button
            className="record-row"
            key={j.id + s.id}
            onClick={() => go('assets', j.id, s.id, '工作流')}
          >
            <Glyph icon={s.id === 'design' ? GitBranch : FileCheck2} />
            <span className="record-copy">
              <strong>{s.asset!.name}</strong>
              <small>
                {j.reqTitle} · {byCapability[s.id].adapter} · {s.asset!.review}
              </small>
            </span>
            {j.outdated && <Badge tone="amber">输入已更新</Badge>}
            <ChevronRight size={15} />
          </button>
        ))
      ) : (
        <Empty icon={FileText} title="工作流生成的文件将归档在这里" />
      )}
    </div>
  )
}
export function JobDetail({ job, initial }: { job: FlowJob; initial?: string }) {
  const { go, notify } = useApp(),
    api = window.pmflow!
  const [preview, setPreview] = useState<{ step: CapabilityId; value: FlowPreview } | null>(null)
  const [pair, setPair] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const request = async (fn: () => Promise<unknown>) => {
    setError('')
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      setError(readableError(e))
    } finally {
      setBusy(false)
    }
  }
  const show = async (id: CapabilityId) =>
    setPreview({ step: id, value: await api.flowPreview(job.spaceId, job.id, id) })
  useEffect(() => {
    let alive = true
    const s = job.steps.find((s) => s.id === initial && s.asset)
    if (s)
      void api
        .flowPreview(job.spaceId, job.id, s.id)
        .then((v) => {
          if (alive) setPreview({ step: s.id, value: v })
        })
        .catch((e) => {
          if (alive) setError(readableError(e))
        })
    return () => {
      alive = false
    }
  }, [job.id, initial])
  const control = (action: 'pause' | 'resume' | 'cancel') =>
    request(() => api.flowControl(job.spaceId, job.id, action))
  const exportStep = (s: FlowStep, open = false) =>
    request(async () => {
      if (await api.flowExport(job.spaceId, job.id, s.id, open)) notify('成果已导出')
    })
  const detailStep = preview && job.steps.find((s) => s.id === preview.step)
  return (
    <div className="page flow-work">
      <PageHead
        back={() => go('assets', undefined, undefined, '工作流')}
        title="工作流详情"
        subtitle={job.code + ' ' + job.reqTitle + ' · ' + fullDate(job.at)}
      >
        <Badge tone={job.state === 'done' ? 'green' : job.state === 'failed' ? 'rose' : 'blue'}>
          {states[job.state]}
        </Badge>
        {['running', 'waiting'].includes(job.state) && (
          <Button icon={Pause} disabled={busy} onClick={() => void control('pause')}>
            暂停
          </Button>
        )}
        {['paused', 'failed'].includes(job.state) && (
          <Button
            variant="primary"
            icon={Play}
            disabled={busy}
            onClick={() => void control('resume')}
          >
            {job.state === 'failed' ? '重试未完成步骤' : '继续执行'}
          </Button>
        )}
        {!['done', 'canceled'].includes(job.state) && (
          <Button icon={X} disabled={busy} onClick={() => void control('cancel')}>
            取消工作流
          </Button>
        )}
      </PageHead>
      <section className="panel pad flow-brief">
        <h2>{job.instruction}</h2>
        <div className="actions">
          <button className="ref-link" onClick={() => go('requirements', job.reqId)}>
            <Link2 size={13} />
            {job.reqTitle}
          </button>
          <Badge>
            方案 v{job.schemaVersion} · PRD v{job.prdVersion}
          </Badge>
          {job.source && <Badge>{job.source}</Badge>}
          {job.outdated && <Badge tone="amber">输入已更新</Badge>}
          {job.prior && <Badge>{job.prior}</Badge>}
        </div>
      </section>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <section className="panel pad flow-steps">
        <SectionHead title="执行步骤" count={job.steps.length} />
        {job.steps.map((s, i) => (
          <div className="flow-step" key={s.id}>
            <span className={'flow-index ' + s.state}>
              {s.state === 'done' ? <CheckCheck size={16} /> : i + 1}
            </span>
            <div className="flow-step-body">
              <div className="flow-step-title">
                <strong>{byCapability[s.id].title}</strong>
                <Badge tone={s.state === 'done' ? 'green' : s.state === 'failed' ? 'rose' : 'blue'}>
                  {states[s.state]}
                </Badge>
              </div>
              <small>
                {byCapability[s.id].adapter} · {byCapability[s.id].transport}
                {s.runner !== 'local' ? ' · ' + (s.model || providers[s.runner].name) : ''}
                {s.report?.usage?.total !== undefined
                  ? ' · ' + tokens(s.report.usage.total) + ' Token'
                  : ''}
                {s.report?.cost ? ' · ' + costLabel(s.report.cost) : ''}
              </small>
              {s.error && <p className="form-error">{s.error}</p>}
              {s.asset && (
                <div className="flow-file">
                  <FileText size={14} />
                  <span>{s.asset.name}</span>
                  <Badge>{s.asset.review}</Badge>
                </div>
              )}
              {s.receipt && (
                <p>
                  画布已写入「{s.receipt.fileName}」，节点 {s.receipt.nodeId}。
                  {s.receipt.link && (
                    <Button onClick={() => void request(() => api.copyText(s.receipt!.link))}>
                      复制设计链接
                    </Button>
                  )}
                </p>
              )}
              <div className="actions">
                {s.asset && (
                  <>
                    <Button disabled={busy} onClick={() => void request(() => show(s.id))}>
                      查看成果
                    </Button>
                    <Button icon={Download} disabled={busy} onClick={() => void exportStep(s)}>
                      导出
                    </Button>
                  </>
                )}
                {s.id === 'design' &&
                  s.state === 'waiting' &&
                  ['running', 'waiting', 'failed'].includes(job.state) && (
                    <Button
                      variant="primary"
                      icon={ExternalLink}
                      disabled={busy}
                      onClick={() =>
                        void request(async () =>
                          setPair(await api.flowPairFigma(job.spaceId, job.id)),
                        )
                      }
                    >
                      连接 Figma 画布
                    </Button>
                  )}
              </div>
            </div>
          </div>
        ))}
      </section>
      <details className="panel pad flow-log">
        <summary>执行日志 · {job.events.length} 条</summary>
        {job.events.map((e, i) => (
          <p key={i}>
            <time>{fullDate(e.at)}</time>
            {e.text}
          </p>
        ))}
      </details>
      {pair && (
        <Dialog title="连接 Figma 画布" onClose={() => setPair('')}>
          <div className="form-body stack">
            <p>
              在 Figma 桌面端的「Plugins → Development → Import plugin from manifest」选择 PMFlow
              插件目录里的 manifest.json。首次导入后可直接运行「PMFlow 项目设计」。
            </p>
            <Button icon={ExternalLink} onClick={() => void request(() => api.flowPluginFolder())}>
              打开插件目录
            </Button>
            <details>
              <summary>使用 Figma 分配的插件 ID</summary>
              <p>
                如果 Figma 要求开发者 ID，在「Development → New plugin」创建插件，再选择它的
                manifest.json。PMFlow 会用该 ID 生成可导入的插件副本。
              </p>
              <Button onClick={() => void request(() => api.flowPluginFolder(true))}>
                选择 Figma 插件清单
              </Button>
            </details>
            <p>
              在目标设计文件中运行插件，输入配对码并确认写入。插件会将实际创建的画布节点发回此工作流。
            </p>
            <div className="actions">
              <code>{pair}</code>
              <Button onClick={() => void request(() => api.copyText(pair))}>复制配对码</Button>
            </div>
            <small>配对码 15 分钟内有效。</small>
            {job.steps.find((s) => s.id === 'design')?.receipt && (
              <Badge tone="green">已收到画布节点</Badge>
            )}
            {error && <p className="form-error">{error}</p>}
          </div>
          <Footer>
            <Button onClick={() => setPair('')}>关闭</Button>
          </Footer>
        </Dialog>
      )}
      {preview && detailStep && (
        <Dialog
          wide
          title={detailStep.asset!.name}
          subtitle={
            job.reqTitle + ' · ' + detailStep.asset!.origin + ' · ' + detailStep.asset!.access
          }
          onClose={() => setPreview(null)}
        >
          <div className="form-body stack">
            <div className="actions">
              <Badge>{byCapability[detailStep.id].ext.toUpperCase()}</Badge>
              <span>
                {Math.ceil(detailStep.asset!.bytes / 1024)} KB · {fullDate(detailStep.asset!.at)}
              </span>
              {detailStep.state === 'done' && (
                <Choice
                  aria-label="成果审核状态"
                  value={detailStep.asset!.review}
                  options={['待审核', '已通过', '需修改']}
                  onValueChange={(v) =>
                    void request(() =>
                      api.flowReview(job.spaceId, job.id, detailStep.id, v as Approval),
                    )
                  }
                />
              )}
            </div>
            {preview.value.html ? (
              <iframe
                className="flow-proto"
                title="工作流交互原型"
                sandbox=""
                srcDoc={preview.value.html}
              />
            ) : preview.value.diagram ? (
              <FlowDiagram body={preview.value.diagram} />
            ) : (
              <div className="flow-content">
                {preview.value.sections.map((s, i) => (
                  <section key={i}>
                    <h3>{s.title}</h3>
                    {s.lines.map((v, k) => (
                      <p key={k}>{v}</p>
                    ))}
                  </section>
                ))}
              </div>
            )}
            {error && <p className="form-error">{error}</p>}
          </div>
          <Footer>
            <Button onClick={() => setPreview(null)}>关闭</Button>
            {['docx', 'xlsx', 'pptx', 'xmind'].includes(byCapability[detailStep.id].ext) && (
              <Button icon={ArrowRight} onClick={() => void exportStep(detailStep, true)}>
                导出并打开
              </Button>
            )}
            {api.platform === 'win32' &&
              ['docx', 'xlsx', 'pptx'].includes(byCapability[detailStep.id].ext) && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    void request(async () => {
                      if (await api.flowOfficePDF(job.spaceId, job.id, detailStep.id))
                        notify('Office 已导出 PDF')
                    })
                  }
                >
                  用 Office 导出 PDF
                </Button>
              )}
            <Button variant="primary" icon={Download} onClick={() => void exportStep(detailStep)}>
              导出文件
            </Button>
          </Footer>
        </Dialog>
      )}
    </div>
  )
}
