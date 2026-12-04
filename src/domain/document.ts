import type { Fields, Requirement } from './types.ts'

export const htmlText = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  )
const items = (s: string) =>
  s
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean)
const value = (s: string) => htmlText(s.trim() || '待确认')
const ul = (s: string) =>
  '<ul>' +
  (items(s).length ? items(s) : ['待确认']).map((t) => '<li><p>' + htmlText(t) + '</p></li>').join('') +
  '</ul>'
const h2 = (s: string) => '<h2>' + s + '</h2>'
const h3 = (s: string) => '<h3>' + s + '</h3>'
const p = (s: string) => '<p>' + value(s) + '</p>'
export function dataRows(source: string) {
  return items(source).map((line) => {
    const parts = line.split('|').map((v) => v.trim())
    return [parts[0], parts[1] || '', parts[2] || '', parts.slice(3).join(' | ')]
  })
}
function table(headers: string[], rows: string[][]) {
  const cells = (r: string[], tag: string) =>
    '<tr>' + r.map((c) => '<' + tag + '><p>' + value(c) + '</p></' + tag + '>').join('') + '</tr>'
  return (
    '<table><tbody>' +
    cells(headers, 'th') +
    rows.map((r) => cells(r, 'td')).join('') +
    '</tbody></table>'
  )
}
export function makePrd(req: Requirement, f: Fields) {
  const steps = f.flow
    .split(/[\n→]|->/)
    .map((s) => s.trim())
    .filter(Boolean)
  const functions = items(f.modules)
  const callout = (tone: string, title: string, content: string) =>
    '<div data-callout="' +
    tone +
    '"><p><strong>' +
    htmlText(title) +
    '</strong></p>' +
    ul(content) +
    '</div>'
  return [
    h2('1. 需求概述'),
    h3('1.1 背景与目标'),
    p(req.problem),
    p(req.summary || req.goal.split('\n')[0] || '业务目标待确认。'),
    callout('goal', '业务目标', req.goal),
    h3('1.2 范围约束'),
    '<div data-scope-grid="true">' +
      callout('in', '本期范围' + (req.iteration ? '（' + req.iteration + '）' : ''), req.constraints) +
      callout('out', '不在本期范围', req.exclusions || '待确认') +
      '</div>',
    h2('2. 业务流程'),
    h3('2.1 整体流程'),
    '<div data-process="' + htmlText(JSON.stringify(steps)) + '"></div>',
    h3('2.2 流程说明'),
    table(
      ['序号', '步骤', '说明', '参与角色'],
      steps.map((s, i) => [String(i + 1), s, items(f.interactions)[i] || '', req.stepRoles?.[i] || '']),
    ),
    h2('3. 功能需求'),
    ...(functions.length ? functions : ['功能模块']).flatMap((m, i) => [
      h3('3.' + (i + 1) + ' ' + htmlText(m)),
      p(items(f.interactions)[i] || m),
    ]),
    h3('3.' + (Math.max(1, functions.length) + 1) + ' 异常处理'),
    p(f.exceptions),
    h2('4. 业务规则'),
    h3('4.1 数据来源'),
    p(f.objects),
    table(['字段', '类型', '含义', '约束'], dataRows(f.data)),
    h3('4.2 统计口径'),
    p(f.rules),
    p(f.metrics),
    h3('4.3 权限规则'),
    p(f.roles),
    p(f.permissions),
    h2('5. 非功能需求'),
    p(f.states),
    p(req.nonfunctional || ''),
    h2('6. 验收标准'),
    ul(f.acceptance),
  ].join('')
}
export function legacyDoc(body: string) {
  if (/^\s*<(h[1-6]|div|p|table|ul|ol|blockquote)\b/i.test(body)) return body
  return body
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const heading = /^(#{1,4})\s+(.+)$/.exec(line)
      return heading
        ? '<h' + heading[1].length + '>' + htmlText(heading[2]) + '</h' + heading[1].length + '>'
        : p(line)
    })
    .join('')
}
export function prdCode(req: Requirement) {
  return req.code || 'REQ-' + req.id.replace(/^req-/, '').slice(0, 5).toUpperCase()
}
