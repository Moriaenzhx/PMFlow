export function entries(space) {
  const rows = []
  function add(items, page, describe, selectId = (item) => item.id) {
    for (const item of items)
      rows.push({ id: selectId(item), title: item.title, page, text: describe(item) })
  }
  add([space], 'product', (s) => s.context)
  add(space.sources, 'inbox', (s) => s.kind + ' · ' + s.body)
  add(space.requirements, 'requirements', (r) =>
    [r.code, r.requester, r.iteration, r.phase, r.problem, r.goal, r.constraints, r.analysis].join(
      '\n',
    ),
  )
  add(space.schemas, 'design', (s) => Object.values(s.versions.at(-1).fields).join('\n'))
  add(space.artifacts, 'assets', (a) =>
    a.kind === '交互原型'
      ? a.kind
      : a.kind === 'PRD'
        ? a.versions
            .at(-1)
            .body.replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
        : a.versions.at(-1).body,
  )
  add(space.changes, 'delivery', (c) => c.state + ' · ' + c.reason)
  add(space.tasks, 'delivery', (t) => t.state + ' · ' + t.note)
  add(
    space.reviews,
    'design',
    (r) => r.note + '\n' + r.checks.map((c) => c.label + ' ' + c.detail).join('\n'),
  )
  add(space.releases, 'metrics', (r) => r.version + ' · ' + r.note)
  add(
    space.metrics,
    'metrics',
    (m) => m.title + ' ' + (m.actual ?? '未验证') + m.unit + ' ' + m.evidence,
  )
  add(space.knowledge, 'knowledge', (k) => k.kind + ' · ' + k.body)
  add(space.decisions, 'knowledge', (d) => d.body)
  return rows
}
export function searchEntries(rows, term, limit = 40) {
  const q = term.trim().toLowerCase()
  if (!q) return []
  return rows
    .map((r) => ({
      r,
      score: r.title.toLowerCase().includes(q) ? 2 : r.text.toLowerCase().includes(q) ? 1 : 0,
    }))
    .filter((x) => x.score)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ r }) => {
      const at = Math.max(0, r.text.toLowerCase().indexOf(q) - 16)
      return {
        id: r.id,
        title: r.title,
        page: r.page,
        snippet: r.text.slice(at, at + 96).replace(/\s+/g, ' '),
      }
    })
}
