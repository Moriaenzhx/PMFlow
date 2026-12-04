import { entries } from '../../shared/search.mjs'
import { checks, last } from './engine.ts'
import type { Nav, ProductSpace, Ref } from './types.ts'

export interface WorkItem extends Ref {
  kind: '方案评审' | '需求变更' | '交付风险' | '上线复盘' | '信息提炼'
  caption: string
  label: string
  group: 'confirm' | 'risk' | 'retro'
}
export function agenda(s: ProductSpace): WorkItem[] {
  const review: WorkItem[] = s.requirements
    .filter((r) => r.phase === '方案评审')
    .map((r) => {
      const n = checks(s, r.id).filter((c) => !c.ok).length
      return {
        id: r.id,
        title: r.title,
        page: 'design',
        kind: '方案评审',
        caption: n ? '还有 ' + n + ' 项检查需要确认' : '结构检查已通过，等待评审确认',
        label: '待评审',
        group: 'confirm',
      }
    })
  const changes: WorkItem[] = s.changes
    .filter((c) => c.state === '待确认')
    .map((c) => ({
      id: c.id,
      title: c.title,
      page: 'delivery',
      kind: '需求变更',
      caption: c.reason,
      label: '待确认',
      group: 'confirm',
    }))
  const risks: WorkItem[] = s.tasks
    .filter((t) => t.state === '受阻')
    .map((t) => ({
      id: t.id,
      title: t.title,
      page: 'delivery',
      kind: '交付风险',
      caption: t.note || '任务目前受阻',
      label: '有风险',
      group: 'risk',
    }))
  const retros: WorkItem[] = s.releases
    .filter((r) => !s.knowledge.some((k) => k.kind === '复盘记录' && k.refIds.includes(r.id)))
    .map((r) => ({
      id: r.id,
      title: r.title,
      page: 'metrics',
      kind: '上线复盘',
      caption: r.version + ' 已上线，可录入效果并复盘',
      label: '待复盘',
      group: 'retro',
    }))
  const intake: WorkItem[] = s.sources
    .filter((src) => src.state === '待确认')
    .map((src) => ({
      id: src.id,
      title: src.title,
      page: 'inbox',
      kind: '信息提炼',
      caption: '提炼结果等待确认与分流',
      label: '待确认',
      group: 'confirm',
    }))
  return [...review, ...changes, ...risks.slice(0, 1), ...retros, ...intake, ...risks.slice(1)]
}
export function counts(s: ProductSpace) {
  const work = agenda(s)
  return [
    s.sources.filter((i) => i.state === '待整理').length,
    work.filter((i) => i.group === 'confirm').length,
    s.tasks.filter((t) => t.state === '进行中').length,
    work.filter((i) => i.group === 'risk').length,
  ]
}
export function workBrief(s: ProductSpace) {
  const done = s.tasks.filter((t) => t.state === '已完成')
  const risks = s.tasks.filter((t) => t.state === '受阻')
  const since = Date.now() - 7 * 86400000
  const recent = (r: { at: string }) => Date.parse(r.at) >= since
  const bullet = (texts: string[]) =>
    texts.length ? texts.map((t) => '• ' + t).join('\n') : '暂无记录。'
  return [
    s.title + ' · 近七日周报',
    '已完成\n' + bullet(done.filter(recent).map((t) => t.title)),
    '评审与发布\n' +
      bullet([
        ...s.reviews.filter(recent).map((r) => r.title),
        ...s.releases.filter(recent).map((r) => r.title + ' ' + r.version),
      ]),
    '当前风险\n' + bullet(risks.map((t) => t.title + (t.note ? '：' + t.note : ''))),
    '接下来\n' +
      bullet(
        agenda(s)
          .filter((i) => i.group !== 'risk')
          .slice(0, 5)
          .map((i) => i.title + ' · ' + i.label),
      ),
  ].join('\n\n')
}
export function locate(s: ProductSpace, id: string): Nav | undefined {
  const row = entries(s).find((r) => r.id === id)
  return row ? { page: row.page, id } : undefined
}
export function prepareAnswer(s: ProductSpace, question: string, focus?: Nav) {
  const all = entries(s)
  const ref = (id: string) => {
    const r = all.find((x) => x.id === id)
    return r && { id: r.id, title: r.title, page: r.page }
  }
  let refs: Ref[] = []
  let reply: string
  const items = agenda(s)
  const focused = focus?.id ? ref(focus.id) : undefined
  if (/周报|本周进展/.test(question)) {
    reply = workBrief(s)
    refs = [...s.tasks, ...s.releases]
      .slice(0, 6)
      .map((x) => ref(x.id)!)
      .filter(Boolean)
  } else if (/风险|自检|检查方案/.test(question)) {
    const schema =
      s.schemas.find(
        (x) =>
          x.id === focus?.id ||
          x.reqId === focus?.id ||
          s.artifacts.some((a) => a.id === focus?.id && a.schemaId === x.id),
      ) || s.schemas.find((x) => s.requirements.some((r) => r.id === x.reqId && r.phase === '方案评审'))
    const problems = schema ? checks(s, schema.reqId).filter((c) => !c.ok) : []
    reply = [
      schema
        ? schema.title + ' · v' + last(schema.versions).version + ' 结构检查'
        : '当前空间的交付风险',
      ...problems.map((p) => '• ' + p.label + '：' + p.detail),
      ...items.filter((x) => x.group === 'risk').map((x) => '• ' + x.title + '：' + x.caption),
    ].join('\n')
    if (!problems.length && !items.some((x) => x.group === 'risk')) reply += '\n暂无已记录的待处理项。'
    refs = [schema && ref(schema.id), ...items.filter((x) => x.group === 'risk')].filter(
      Boolean,
    ) as Ref[]
  } else if (/待办|今日|待处理|工作重点/.test(question)) {
    reply = items.length
      ? '当前有 ' +
        items.length +
        ' 项工作需要处理。\n\n' +
        items
          .slice(0, 8)
          .map((v, i) => i + 1 + '. ' + v.title + ' · ' + v.caption)
          .join('\n')
      : '当前没有待处理事项。可以从信息收件箱收集第一条反馈。'
    refs = items.slice(0, 5)
  } else {
    const q = question.toLowerCase()
    const terms = [
      ...new Set(
        (q.match(/[a-z\d]+|[\u3400-\u9fff]{2,}/gi) || []).flatMap((w) =>
          /^[\u3400-\u9fff]/.test(w) ? [...w].slice(1).map((_, i) => w.slice(i, i + 2)) : [w],
        ),
      ),
    ]
    const matches = all
      .map((r) => ({
        r,
        score: terms.reduce(
          (n, t) =>
            n +
            (r.title.toLowerCase().includes(t) ? 4 : 0) +
            (r.text.toLowerCase().includes(t) ? 1 : 0),
          r.id === focused?.id ? 2 : 0,
        ),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4)
    refs = matches.map(({ r }) => ({ id: r.id, title: r.title, page: r.page }))
    reply = matches.length
      ? '从当前空间检索到以下记录：\n\n' +
        matches.map(({ r }) => '• ' + r.title + '\n' + r.text.slice(0, 170).trim()).join('\n\n')
      : '当前空间缺少与这个问题匹配的资料。可以先导入原始信息，或在模型设置中选择推理运行器。'
  }
  if (focused && !refs.some((r) => r.id === focused.id)) refs.unshift(focused)
  const linked =
    s.artifacts.find((a) => a.id === focus?.id) ||
    s.schemas.find((a) => a.id === focus?.id) ||
    s.tasks.find((t) => t.id === focus?.id) ||
    s.releases.find((r) => r.id === focus?.id)
  const req = s.requirements.find((r) => r.id === (linked?.reqId || focus?.id))
  const related = [
    req?.sourceId,
    req?.id,
    s.knowledge.find((k) => req && k.refIds.includes(req.id))?.id,
    s.id,
  ]
  for (const id of related) {
    const r = id && ref(id)
    if (r && !refs.some((v) => v.id === r.id)) refs.push(r)
  }
  const context = refs.slice(0, 7).map((r) => ({
    id: r.id,
    title: r.title,
    content: all.find((v) => v.id === r.id)?.text.slice(0, 1800) || '',
  }))
  return { reply, refs: refs.slice(0, 7), context }
}
