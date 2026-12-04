import { Activity, ChevronDown, ReceiptText } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Choice } from '../Choice'
import { costLabel, effortNames, providers, tokens } from '../domain/models'
import type { AgentRun } from '../domain/types'
import { useApp } from '../state'
import { Badge, Button, Empty, SectionHead, fullDate } from '../ui'

export function ModelUsage() {
  const { data, space } = useApp()
  const [workflowRuns, setWorkflowRuns] = useState<Record<string, AgentRun[]>>({})
  useEffect(() => {
    const api = window.pmflow
    if (!api) return
    let active = true
    const load = (id: string) =>
      api
        .flowUsage(id)
        .then((rows) => {
          if (active) setWorkflowRuns((prev) => ({ ...prev, [id]: rows }))
        })
        .catch(() => {})
    for (const s of data.spaces) void load(s.id)
    const off = api.onFlowChanged((id) => void load(id))
    return () => {
      active = false
      off()
    }
  }, [data.spaces])
  const [scope, setScope] = useState('当前空间'),
    [period, setPeriod] = useState('近 7 天'),
    [limit, setLimit] = useState(30)
  const since =
    period === '全部时间'
      ? 0
      : new Date().setHours(0, 0, 0, 0) - (period === '今天' ? 0 : 6 * 86400000)
  const runs = (scope === '当前空间' ? [space] : data.spaces)
    .flatMap((s) =>
      [...s.runs, ...(workflowRuns[s.id] || [])]
        .filter((r) => r.runner !== 'local' && Date.parse(r.at) >= since)
        .map((r) => ({ ...r, spaceName: s.title })),
    )
    .sort((a, b) => b.at.localeCompare(a.at))
  const tracked = runs.filter((r) => r.usage?.total !== undefined)
  const total = tracked.reduce((n, r) => n + r.usage!.total!, 0)
  const costs = new Map<string, NonNullable<AgentRun['cost']>>()
  for (const { cost } of runs)
    if (cost) {
      const key = cost.currency + (cost.estimated ? ' estimated' : ' reported')
      costs.set(key, { ...cost, amount: (costs.get(key)?.amount || 0) + cost.amount })
    }
  return (
    <div className="model-usage">
      <div className="actions usage-filters">
        <Choice
          aria-label="用量范围"
          options={['当前空间', '全部空间']}
          value={scope}
          onValueChange={(v) => {
            setScope(v)
            setLimit(30)
          }}
        />
        <Choice
          aria-label="用量时间"
          options={['今天', '近 7 天', '全部时间']}
          value={period}
          onValueChange={(v) => {
            setPeriod(v)
            setLimit(30)
          }}
        />
      </div>
      <div className="usage-metrics">
        <div className="panel">
          <small>模型调用</small>
          <strong>{tokens(runs.length)}</strong>
          <small>
            {runs.filter((r) => r.status === '完成').length} 次完成 ·{' '}
            {runs.filter((r) => r.status === '失败').length} 次失败
            {runs.some((r) => r.status === '已停止') &&
              ' · ' + runs.filter((r) => r.status === '已停止').length + ' 次停止'}
          </small>
        </div>
        <div className="panel">
          <small>已记录 Token</small>
          <strong>{tracked.length ? tokens(total) : '—'}</strong>
          <small>
            {tracked.length} / {runs.length} 次调用返回用量
          </small>
        </div>
        <div className="panel">
          <small>已记录费用</small>
          <strong>{costs.size ? [...costs.values()].map(costLabel).join(' + ') : '—'}</strong>
          <small>{runs.filter((r) => r.cost).length} 次有费用记录</small>
        </div>
      </div>
      <section className="panel pad">
        <SectionHead title="调用明细" count={runs.length}>
          <Activity size={16} />
        </SectionHead>
        {runs.length ? (
          <div className="usage-log">
            {runs.slice(0, limit).map((r) => (
              <details key={r.id}>
                <summary>
                  <div>
                    <strong>{r.model || providers[r.runner].name}</strong>
                    <small>
                      {providers[r.runner].name} · {r.spaceName} · {fullDate(r.at)}
                    </small>
                  </div>
                  <span>
                    {r.usage?.total === undefined ? '用量未返回' : tokens(r.usage.total) + ' Token'}
                  </span>
                  <Badge
                    tone={r.status === '失败' ? 'rose' : r.status === '已停止' ? 'gray' : 'green'}
                  >
                    {r.status}
                  </Badge>
                  <ChevronDown size={13} />
                </summary>
                <dl>
                  <dt>任务</dt>
                  <dd>{r.title}</dd>
                  <dt>推理强度</dt>
                  <dd>{r.effort ? effortNames[r.effort] : '未记录'}</dd>
                  <dt>输入 / 输出 Token</dt>
                  <dd>
                    {tokens(r.usage?.input)} / {tokens(r.usage?.output)}
                  </dd>
                  <dt>缓存命中 / 思考 Token</dt>
                  <dd>
                    {tokens(r.usage?.cached)} / {tokens(r.usage?.reasoning)}
                  </dd>
                  <dt>耗时</dt>
                  <dd>
                    {r.durationMs === undefined ? '—' : (r.durationMs / 1000).toFixed(1) + ' 秒'}
                  </dd>
                  <dt>{r.cost?.estimated ? '按配置单价估算' : '服务返回费用'}</dt>
                  <dd>{costLabel(r.cost)}</dd>
                </dl>
              </details>
            ))}
            {runs.length > limit && <Button onClick={() => setLimit(limit + 30)}>显示更多</Button>}
          </div>
        ) : (
          <Empty icon={ReceiptText} title="这段时间暂无模型调用">
            使用模型生成草案或与 Flow 助手对话后，可在这里查看消耗。本地规则不消耗模型 Token。
          </Empty>
        )}
      </section>
    </div>
  )
}
