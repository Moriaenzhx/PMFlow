import type { MetricInput } from './engine.ts'
export const metricHeaders = ['指标', '单位', '方向', '基线', '目标', '实际', '来源']
export function parseMetricsCSV(text: string): MetricInput[] {
  const source = text.replace(/^\uFEFF/, '')
  const table: string[][] = []
  let row: string[] = [],
    cell = '',
    quoted = false,
    closed = false
  function finishCell() {
    row.push(cell.trim())
    cell = ''
    closed = false
  }
  function finishRow() {
    finishCell()
    if (row.some(Boolean)) table.push(row)
    row = []
  }
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (quoted) {
      if (c === '"') {
        if (source[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          quoted = false
          closed = true
        }
      } else cell += c
      continue
    }
    if (c === ',') finishCell()
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++
      finishRow()
    } else if (c === '"' && cell === '' && !closed) quoted = true
    else if (c === '"' || (closed && c.trim())) throw new Error('CSV 引号格式无效。')
    else cell += c
  }
  if (quoted) throw new Error('CSV 引号未闭合。')
  finishRow()
  const header = table.shift() || []
  if (metricHeaders.some((h) => !header.includes(h)) || new Set(header).size !== header.length)
    throw new Error('CSV 表头应包含：' + metricHeaders.join('、') + '。')
  if (!table.length) throw new Error('CSV 中没有指标记录。')
  return table.map((r, i) => {
    const value = (h: string) => r[header.indexOf(h)] || ''
    if (
      r.length !== header.length ||
      !value('指标') ||
      !['上升', '下降'].includes(value('方向')) ||
      !value('基线') ||
      !value('目标')
    )
      throw new Error('第 ' + (i + 2) + ' 行的字段缺失或方向无效。')
    const data = {
      title: value('指标'),
      unit: value('单位'),
      direction: value('方向') as MetricInput['direction'],
      baseline: Number(value('基线')),
      target: Number(value('目标')),
      actual: value('实际') ? Number(value('实际')) : null,
      evidence: value('来源'),
    }
    if (
      ![data.baseline, data.target, ...(data.actual === null ? [] : [data.actual])].every(
        Number.isFinite,
      ) ||
      (data.actual !== null && !data.evidence)
    )
      throw new Error('第 ' + (i + 2) + ' 行需要有效数值及实测来源。')
    return data
  })
}
