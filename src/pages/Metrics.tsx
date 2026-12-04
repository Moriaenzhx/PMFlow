import { Choice } from '../Choice'
import {
  Activity,
  Archive,
  BarChart3,
  Check,
  ChevronRight,
  Download,
  Plus,
  Rocket,
  Upload,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { measure } from '../domain/artifacts'
import { metricHeaders, parseMetricsCSV } from '../domain/csv'
import { addMetrics, archiveRetro, get, retroText, type MetricInput } from '../domain/engine'
import type { Metric, Release } from '../domain/types'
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
  RefLink,
  SectionHead,
  fullDate,
} from '../ui'

export function MetricsPage() {
  const { space, nav, go } = useApp(),
    metric = space.metrics.find((m) => m.id === nav.id)
  const release = space.releases.find((r) => r.id === nav.id || r.id === metric?.releaseId)
  if (release) return <ReleaseDetail key={release.id} release={release} />
  return (
    <div className="page">
      <PageHead title="数据复盘" subtitle="以基线、目标和实测结果核对上线效果。" />
      <div className="panel">
        {space.releases.map((r) => (
          <button key={r.id} className="record-row" onClick={() => go('metrics', r.id)}>
            <Glyph icon={BarChart3} tone="teal" />
            <span className="record-copy">
              <strong>{r.title}</strong>
              <small>
                {r.version} · {fullDate(r.at)} ·{' '}
                {space.metrics.filter((m) => m.releaseId === r.id).length} 项指标
              </small>
            </span>
            <Badge tone="blue">{get(space.requirements, r.reqId).phase}</Badge>
            <ChevronRight size={15} />
          </button>
        ))}
        {!space.releases.length && (
          <Empty icon={Rocket} title="发布版本后即可记录效果">
            <Button onClick={() => go('delivery', undefined, undefined, '交付版本')}>
              查看交付版本
            </Button>
          </Empty>
        )}
      </div>
    </div>
  )
}
function ReleaseDetail({ release: r }: { release: Release }) {
  const { space, go, edit } = useApp(),
    [modal, setModal] = useState(''),
    [text, setText] = useState(''),
    [selected, setSelected] = useState<Metric>(),
    metrics = space.metrics.filter((m) => m.releaseId === r.id),
    archived = space.knowledge.find((k) => k.kind === '复盘记录' && k.refIds.includes(r.id))
  return (
    <div className="page">
      <PageHead
        title={r.title}
        back={() => go('metrics')}
        subtitle={'上线版本 ' + r.version + ' · ' + fullDate(r.at)}
      >
        <RefLink id={r.reqId} label="原始需求" />
      </PageHead>
      <SectionHead title="效果验证" count={metrics.length}>
        {!archived && (
          <div className="actions">
            <Button icon={Upload} onClick={() => setModal('csv')}>
              导入 CSV
            </Button>
            <Button
              variant="primary"
              icon={Plus}
              onClick={() => {
                setSelected(undefined)
                setModal('manual')
              }}
            >
              录入指标
            </Button>
          </div>
        )}
      </SectionHead>
      {metrics.map((m) => (
        <MetricCard
          metric={m}
          key={m.id}
          update={
            archived
              ? undefined
              : () => {
                  setSelected(m)
                  setModal('manual')
                }
          }
        />
      ))}
      {!metrics.length && (
        <div className="panel">
          <Empty title="效果未验证" icon={Activity}>
            <p>录入基线、目标以及有来源的实测数据。</p>
          </Empty>
        </div>
      )}
      <div className="actions end">
        {archived ? (
          <Button variant="primary" icon={Archive} onClick={() => go('knowledge', archived.id)}>
            查看复盘知识
          </Button>
        ) : (
          <Button
            icon={Archive}
            onClick={() => {
              setText(retroText(space, r.id))
              setModal('retro')
            }}
          >
            生成复盘草稿
          </Button>
        )}
      </div>
      {(modal === 'manual' || modal === 'csv') && (
        <MetricDialog
          release={r}
          initial={modal === 'manual' ? selected : undefined}
          csv={modal === 'csv'}
          close={() => setModal('')}
        />
      )}
      {modal === 'retro' && (
        <Dialog
          wide
          title="确认复盘并沉淀知识"
          subtitle={r.title + ' · ' + r.version}
          onClose={() => setModal('')}
        >
          <div className="form-body">
            <Field label="复盘结论">
              <textarea rows={13} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          </div>
          <Footer>
            <Button onClick={() => setModal('')}>继续跟踪</Button>
            <Button
              icon={Check}
              variant="primary"
              onClick={async () => {
                let id = ''
                if (
                  await edit((s) => {
                    archiveRetro(s, r.id, text)
                    id = s.knowledge[0].id
                  }, '复盘已归档至知识库')
                ) {
                  setModal('')
                  go('knowledge', id)
                }
              }}
            >
              确认并归档
            </Button>
          </Footer>
        </Dialog>
      )}
    </div>
  )
}
function MetricCard({ metric: m, update }: { metric: Metric; update?: () => void }) {
  const { space } = useApp(),
    result = measure(m.baseline, m.target, m.actual, m.direction === '下降')
  const series = [
    ['上线前', m.baseline],
    ['目标值', m.target],
    ['上线后', m.actual],
  ] as const
  const max = Math.max(...series.map(([, v]) => Math.abs(v ?? 0)), 1)
  return (
    <section className="panel pad">
      <SectionHead title={m.title}>
        <Badge tone={result.status === '已达标' ? 'green' : 'amber'}>{result.status}</Badge>
      </SectionHead>
      <div className="metric-chart">
        {series.map(([label, n], i) => (
          <div key={label}>
            <span>{label}</span>
            <div className="bar-track">
              <div className={'bar b' + i} style={{ width: (Math.abs(n ?? 0) / max) * 100 + '%' }} />
            </div>
            <strong>{n === null ? '未录入' : n + ' ' + m.unit}</strong>
          </div>
        ))}
      </div>
      <div className="metric-foot">
        <small>
          {space.demo ? '示例空间 · ' : ''}
          {m.evidence || '等待实测数据'}
        </small>
        {result.improvement !== null && (
          <b>
            较基线{m.actual! < m.baseline ? '下降' : m.actual! > m.baseline ? '上升' : '变化'}{' '}
            {Math.abs(Number(result.improvement.toFixed(2)))}%
          </b>
        )}
        {update && <Button onClick={update}>{m.actual === null ? '补录实测' : '更新指标'}</Button>}
      </div>
      {!!m.history?.length && (
        <details className="context-details">
          <summary>历史记录 · {m.history.length}</summary>
          {m.history.map((h, i) => (
            <p key={i}>
              {fullDate(h.at)} · 基线 {h.baseline}
              {h.unit} · 目标 {h.target}
              {h.unit} · 实际 {h.actual === null ? '未验证' : h.actual + h.unit} · {h.evidence}
            </p>
          ))}
        </details>
      )}
    </section>
  )
}
function MetricDialog({
  release,
  csv,
  close,
  initial,
}: {
  release: Release
  csv: boolean
  close: () => void
  initial?: Metric
}) {
  const { edit, notify } = useApp(),
    [title, setTitle] = useState(initial?.title || ''),
    [unit, setUnit] = useState(initial?.unit || ''),
    [direction, setDirection] = useState<MetricInput['direction']>(initial?.direction || '下降'),
    [baseline, setBaseline] = useState(String(initial?.baseline ?? '')),
    [target, setTarget] = useState(String(initial?.target ?? '')),
    [actual, setActual] = useState(String(initial?.actual ?? '')),
    [source, setSource] = useState(initial?.evidence || ''),
    [raw, setRaw] = useState(''),
    [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  return (
    <Dialog
      title={csv ? '导入效果指标' : '录入效果指标'}
      subtitle={release.title + ' · ' + release.version}
      onClose={close}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          setError('')
          try {
            const rows = csv
              ? parseMetricsCSV(raw)
              : [
                  {
                    title,
                    unit,
                    direction,
                    baseline: Number(baseline),
                    target: Number(target),
                    actual: actual === '' ? null : Number(actual),
                    evidence: source,
                  },
                ]
            if (await edit((s) => addMetrics(s, release.id, rows), '已保存 ' + rows.length + ' 项指标'))
              close()
          } catch (err) {
            setError(String(err))
          }
        }}
      >
        <div className="form-body stack">
          {csv ? (
            <>
              <div className="actions">
                <Button icon={Upload} onClick={() => input.current?.click()}>
                  选择 CSV 文件
                </Button>
                <Button
                  icon={Download}
                  onClick={async () => {
                    try {
                      await exportText(
                        'PMFlow-指标模板.csv',
                        '\uFEFF' + metricHeaders.join(',') + '\r\n',
                      )
                    } catch (e) {
                      notify(String(e), true)
                    }
                  }}
                >
                  下载表头模板
                </Button>
                <input
                  type="file"
                  hidden
                  accept=".csv"
                  ref={input}
                  onChange={async (e) => {
                    const f = e.target.files?.[0]
                    if (!f) return
                    try {
                      if (f.size > 3 * 1024 * 1024) throw new Error('文件超过 3 MB。')
                      setRaw(await f.text())
                    } catch (err) {
                      setError(String(err))
                    }
                  }}
                />
              </div>
              <Field
                label="CSV 内容"
                hint={
                  '表头：' +
                  metricHeaders.join('、') +
                  '。方向填写上升或下降，未知的实际值留空。同名指标将更新，并保留原记录。'
                }
              >
                <textarea value={raw} rows={7} onChange={(e) => setRaw(e.target.value)} required />
              </Field>
            </>
          ) : (
            <>
              <Field label="指标名称">
                <input
                  autoFocus
                  readOnly={!!initial}
                  value={title}
                  required
                  onChange={(e) => setTitle(e.target.value)}
                />
              </Field>
              <div className="form-grid">
                <Field label="单位">
                  <input
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    placeholder="如 小时、次、%"
                  />
                </Field>
                <Field label="期望方向">
                  <Choice
                    options={['下降', '上升']}
                    value={direction}
                    onValueChange={(next) => setDirection(next as MetricInput['direction'])}
                  />
                </Field>
              </div>
              <div className="form-grid">
                <Field label="上线前基线">
                  <input
                    type="number"
                    step="any"
                    value={baseline}
                    required
                    onChange={(e) => setBaseline(e.target.value)}
                  />
                </Field>
                <Field label="目标值">
                  <input
                    type="number"
                    step="any"
                    value={target}
                    required
                    onChange={(e) => setTarget(e.target.value)}
                  />
                </Field>
              </div>
              <Field label="实际值（待验证可留空）">
                <input
                  type="number"
                  step="any"
                  value={actual}
                  onChange={(e) => setActual(e.target.value)}
                />
              </Field>
              <Field label="数据来源">
                <input
                  required={actual !== ''}
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  placeholder="例如：12 月运营报表第 3 行"
                />
              </Field>
            </>
          )}
          {error && <p className="form-error">{error}</p>}
        </div>
        <Footer>
          <Button onClick={close}>取消</Button>
          <Button variant="primary" icon={Check} type="submit">
            {csv ? '确认导入' : '保存指标'}
          </Button>
        </Footer>
      </form>
    </Dialog>
  )
}
