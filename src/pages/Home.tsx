import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  CheckCheck,
  ChevronRight,
  ClipboardCheck,
  CodeXml,
  Crosshair,
  FileCheck2,
  FileText,
  Flag,
  GitPullRequest,
  Inbox,
  ListChecks,
  Plus,
  SlidersHorizontal,
  TriangleAlert,
  Workflow,
} from 'lucide-react'
import { useState } from 'react'
import { last } from '../domain/engine'
import { agenda, counts } from '../domain/queries'
import type { ArtifactKind } from '../domain/types'
import { useApp } from '../state'
import { Badge, Button, Empty, Glyph, SectionHead, relativeDate } from '../ui'

export const artIcon = {
  PRD: FileText,
  业务流程图: Workflow,
  交互原型: CodeXml,
  验收清单: ListChecks,
  状态机图: GitPullRequest,
}
export const artTone: Record<ArtifactKind, string> = {
  PRD: 'blue',
  业务流程图: 'purp',
  交互原型: 'amber',
  验收清单: 'green',
  状态机图: 'teal',
}
const kindIcons = {
  方案评审: ClipboardCheck,
  需求变更: GitPullRequest,
  交付风险: TriangleAlert,
  上线复盘: Activity,
  信息提炼: Inbox,
}
const kindTones = {
  方案评审: 'blue',
  需求变更: 'purp',
  交付风险: 'amber',
  上线复盘: 'green',
  信息提炼: 'teal',
}

export function Home() {
  const { space, go, open, nav } = useApp()
  const work = agenda(space),
    nums = counts(space)
  const [all, setAll] = useState(false),
    [filters, setFilters] = useState(false)
  const filter = nav.filter || '全部'
  const filtered = work.filter(
    (i) =>
      filter === '全部' ||
      (filter === '待确认'
        ? i.group === 'confirm'
        : filter === '风险项'
          ? i.group === 'risk'
          : i.group === 'retro'),
  )
  const today = new Date()
  const focus = work[0]
  const recent = [...space.artifacts].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  const stats = [
    { label: '新信息', icon: Inbox, tone: 'teal', to: () => go('inbox', undefined, '待整理') },
    {
      label: '待确认',
      icon: ClipboardCheck,
      tone: 'amber',
      to: () => {
        setAll(true)
        go('home', undefined, '待确认')
      },
    },
    { label: '进行中', icon: Activity, tone: 'blue', to: () => go('delivery', undefined, '进行中') },
    {
      label: '风险项',
      icon: Flag,
      tone: 'rose',
      to: () => {
        setAll(true)
        go('home', undefined, '风险项')
      },
    },
  ]
  return (
    <div className="home page">
      <div className="home-heading">
        <div>
          <div className="date-line">
            <CalendarDays size={13} />
            {today.getFullYear()} 年 {today.getMonth() + 1} 月 {today.getDate()} 日<span />{' '}
            {today.toLocaleDateString('zh-CN', { weekday: 'long' })}
          </div>
          <h1>今日工作台</h1>
          <p>
            {work.length ? (
              <>
                有 <b>{nums[1]}</b> 项待确认事项，<b>{nums[3]}</b> 项风险需要关注。
              </>
            ) : (
              '从一条反馈开始，推进今天的产品工作。'
            )}
          </p>
        </div>
        <Button variant="primary" icon={Plus} onClick={() => open('capture')}>
          收集信息
        </Button>
      </div>
      <div className="focus-card">
        <div className="focus-content">
          <div className="focus-kicker">
            <Crosshair size={13} />
            当前焦点
          </div>
          <h2>{focus?.title || '建立你的产品上下文'}</h2>
          <p>
            {focus
              ? focus.kind + ' · ' + focus.caption
              : '补充产品目标与业务背景，开始积累第一份资产。'}
          </p>
          <button
            onClick={() =>
              focus
                ? go(
                    focus.page,
                    focus.id,
                    undefined,
                    focus.kind === '方案评审' ? '评审检查' : undefined,
                  )
                : go('product')
            }
          >
            {focus?.kind === '方案评审' ? '进入方案评审' : focus ? '查看工作事项' : '打开产品空间'}
            <ArrowRight size={15} />
          </button>
        </div>
      </div>
      <div className="stat-grid">
        {stats.map(({ label, icon, tone, to }, i) => (
          <button className="stat-card" key={label} onClick={to}>
            <div className="stat-top">
              <span>{label}</span>
              <Glyph small icon={icon} tone={tone} />
            </div>
            <strong>{nums[i]}</strong>
          </button>
        ))}
      </div>
      <section className="home-section">
        <SectionHead title="需要你处理" count={work.length}>
          <button
            aria-expanded={filters}
            className={'light-link ' + (filter !== '全部' ? 'active' : '')}
            onClick={() => setFilters(!filters)}
          >
            <SlidersHorizontal size={14} />
            {filter === '全部' ? '筛选' : filter}
          </button>
        </SectionHead>
        {(filters || filter !== '全部') && (
          <div className="pills">
            {['全部', '待确认', '风险项', '待复盘'].map((f) => (
              <button
                className={filter === f ? 'active' : ''}
                key={f}
                onClick={() => go('home', undefined, f)}
              >
                {f}
              </button>
            ))}
          </div>
        )}
        <div className="work-list panel">
          {(all ? filtered : filtered.slice(0, 4)).map((item) => (
            <button
              key={item.id}
              className="work-row"
              onClick={() =>
                go(item.page, item.id, undefined, item.kind === '方案评审' ? '评审检查' : undefined)
              }
            >
              <Glyph icon={kindIcons[item.kind]} tone={kindTones[item.kind]} />
              <span className="work-text">
                <strong>{item.title}</strong>
                <small>
                  {item.kind} <i /> {item.caption}
                </small>
              </span>
              <Badge
                tone={
                  item.group === 'risk'
                    ? 'rose'
                    : item.group === 'retro'
                      ? 'green'
                      : item.kind === '方案评审'
                        ? 'blue'
                        : 'amber'
                }
                dot
              >
                {item.label}
              </Badge>
              <ChevronRight size={15} className="row-chevron" />
            </button>
          ))}
          {!filtered.length && <Empty title="当前没有待处理事项" icon={CheckCheck} />}
          {filtered.length > 4 && (
            <button className="list-more" onClick={() => setAll(!all)}>
              {all ? '收起事项' : '查看全部 ' + filtered.length + ' 项'}
              <ChevronRight size={13} />
            </button>
          )}
        </div>
      </section>
      <section className="home-section">
        <SectionHead title="最近交付物">
          <button className="light-link" onClick={() => go('assets')}>
            查看全部
            <ArrowUpRight size={14} />
          </button>
        </SectionHead>
        {recent.length ? (
          <div className="recent-grid">
            {recent.slice(0, 3).map((a) => (
              <button className="recent-card" key={a.id} onClick={() => go('assets', a.id)}>
                <div>
                  <Glyph small icon={artIcon[a.kind]} tone={artTone[a.kind]} />
                  <small>v{last(a.versions).version}</small>
                </div>
                <strong>{a.title.replace(' · ' + a.kind, '')}</strong>
                <span>
                  {a.kind} <i /> {relativeDate(a.at)}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="panel">
            <Empty title="确认需求后即可生成交付物" icon={FileCheck2} />
          </div>
        )}
      </section>
    </div>
  )
}
