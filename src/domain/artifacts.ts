import { type ArtifactKind, type ArtifactVersion, type Fields, type Requirement } from './types.ts'

import { stateGraph, stateMermaid, statePreview } from './states.ts'

import { makePrd } from './document.ts'

export const isDiagram = (kind: ArtifactKind) => kind === '业务流程图' || kind === '状态机图'
export const lines = (value: string) =>
  value
    .split(/\r?\n/)
    .map((v) => v.trim())
    .filter(Boolean)
export const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  )
const known = (value: string) => value.trim() || '待确认'

export function flowSteps(value: string) {
  return value
    .split(/[\n→]|->/)
    .map((s) => s.trim())
    .filter(Boolean)
}
export function flowMermaid(value: string) {
  const steps = flowSteps(value)
  return [
    'flowchart TD',
    ...steps.map(
      (s, i) =>
        '  N' +
        i +
        '["' +
        s
          .replace(/&/g, '&amp;')
          .replace(/"/g, '&quot;')
          .replace(/\]/g, '&#93;')
          .replace(/\[/g, '&#91;') +
        '"]',
    ),
    ...steps.slice(1).map((_, i) => '  N' + i + ' --> N' + (i + 1)),
  ].join('\n')
}
export function readFlow(body: string) {
  const nodes: { id: string; label: string }[] = []
  const edges: [string, string][] = []
  const rows = lines(body),
    state = rows[0] === 'stateDiagram-v2'
  if (!state && !/^flowchart (TD|LR)$/.test(rows[0] || ''))
    throw new Error('图表需要有效的 Mermaid 声明。')
  for (const row of rows.slice(1)) {
    const node = /^([A-Za-z]\w*)\["(.+)"\]$/.exec(row)
    const edge = /^([A-Za-z]\w*)\s*-->\s*([A-Za-z]\w*)$/.exec(row)
    const stateNode = state && /^state "(.+)" as ([A-Za-z]\w*)$/.exec(row)
    if (stateNode)
      nodes.push({
        id: stateNode[2],
        label: stateNode[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'),
      })
    else if (!state && node)
      nodes.push({
        id: node[1],
        label: node[2]
          .replace(/&quot;/g, '"')
          .replace(/&#93;/g, ']')
          .replace(/&#91;/g, '[')
          .replace(/&amp;/g, '&')
          .replace(/(?<!&)#(\d{1,7});/g, (entity, digits) =>
            Number(digits) <= 0x10ffff ? String.fromCodePoint(Number(digits)) : entity,
          ),
      })
    else if (edge) edges.push([edge[1], edge[2]])
    else throw new Error('流程行格式无效。节点使用 N0["名称"]，连线使用 N0 --> N1。')
  }
  if (new Set(nodes.map((n) => n.id)).size !== nodes.length) throw new Error('流程节点 ID 重复。')
  if (edges.some((edge) => edge.some((id) => !nodes.some((n) => n.id === id))))
    throw new Error('连线引用了不存在的节点。')
  return { nodes, edges }
}
const prototypeStyle = `/* PMFlow prototype */
body { margin: 0; padding: 24px; background: #f8f8fd; color: #1c2138; font: 15px/1.6 system-ui, "Microsoft YaHei", sans-serif; }
main { max-width: 640px; margin: auto; }
header { font-weight: 650; margin-bottom: 20px; }
small { color: #686d84; }
.step { display: none; background: white; border: 1px solid #e0e1ed; border-radius: 8px; padding: 24px; }
.actions { display: flex; gap: 8px; }
label { cursor: pointer; padding: 7px 16px; border: 1px solid #d3d5e6; border-radius: 6px; }
label:hover { background: #f2f0fc; }
.primary { background: linear-gradient(135deg, #7563f8, #624cf0); color: white; border-color: #6350ed; }
.primary:hover { background: #503dce; }
input { position: absolute; opacity: 0; }
input:focus-visible ~ section { outline: 2px solid #9382f4; }
`

// Generated versions store the base style followed by the per-step visibility rules.
const generatedStyle =
  /<style>(?:\/\* PMFlow prototype \*\/|body\{margin:0;background:#f3f7f2;|body \{ margin: 0; padding: 24px; background: #f8faff;)[^<]*?(?=#step-\d+:checked|<\/style>)/

export function artifactPresentation(
  kind: ArtifactKind,
  version: Pick<ArtifactVersion, 'body' | 'manual'>,
) {
  if (kind !== '交互原型' || version.manual || !generatedStyle.test(version.body))
    return version.body
  return version.body
    .replace(generatedStyle, '<style>' + prototypeStyle)
    .replace(
      /\.states\{margin-top:18px;background:white;border:1px solid #(?:dbe8dc|e1e7f1);/,
      '.states{margin-top:18px;background:white;border:1px solid #e0e1ed;',
    )
}

function prototype(req: Requirement, fields: Fields) {
  const steps = flowSteps(fields.flow)
  const e = escapeHtml
  const pages = steps
    .map((step, i) => {
      const details = [lines(fields.interactions)[i], lines(fields.rules)[i]].filter(Boolean)
      return (
        '<section class="step step-' +
        i +
        '"><small>步骤 ' +
        (i + 1) +
        ' / ' +
        steps.length +
        '</small><h2>' +
        e(step) +
        '</h2><p>' +
        e(details.join(' · ') || '此步骤的交互细节待确认。') +
        '</p><div class="actions">' +
        (i ? '<label for="step-' + (i - 1) + '">上一步</label>' : '') +
        '<label class="primary" for="step-' +
        ((i + 1) % steps.length) +
        '">' +
        (i === steps.length - 1 ? '重新体验' : '继续') +
        '</label></div></section>'
      )
    })
    .join('')
  const style =
    prototypeStyle +
    steps.map((_, i) => '#step-' + i + ':checked~.step-' + i + '{display:block}').join('')
  return (
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    e(req.title) +
    '</title><style>' +
    style +
    '</style><main><header>' +
    e(req.title) +
    '</header>' +
    (steps.length
      ? steps
          .map(
            (_, i) =>
              '<input type="radio" name="step" id="step-' +
              i +
              '"' +
              (i === 0 ? ' checked' : '') +
              '>',
          )
          .join('') + pages
      : '<p>请在方案中补充业务流程。</p>') +
    statePreview(fields.states, e) +
    '</main></html>'
  )
}
export function buildArtifact(kind: ArtifactKind, req: Requirement, fields: Fields) {
  if (kind === '状态机图') return stateMermaid(fields.states)
  if (kind === '业务流程图') return flowMermaid(fields.flow)
  if (kind === '交互原型') return prototype(req, fields)
  if (kind === '验收清单')
    return (
      '# ' +
      req.title +
      ' · 验收清单\n\n' +
      (lines(fields.acceptance)
        .map((v) => '- [ ] ' + v)
        .join('\n') || '验收标准待确认。') +
      '\n\n## 异常场景\n' +
      known(fields.exceptions) +
      '\n\n## 权限验证\n' +
      known(fields.permissions) +
      '\n\n## 状态流转验证\n' +
      stateCriteria(fields.states)
    )
  return makePrd(req, fields)
}
function stateCriteria(value: string) {
  const { labels, edges } = stateGraph(value)
  return edges.length
    ? edges.map(([a, b]) => '- [ ] 验证 ' + labels[a] + ' → ' + labels[b] + ' 的流转。').join('\n')
    : '待确认'
}
export const previewPolicy =
  "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none';\">"
export function measure(baseline: number, target: number, actual: number | null, down: boolean) {
  if (actual === null) return { status: '未验证', improvement: null }
  return {
    status: (down ? actual <= target : actual >= target) ? '已达标' : '未达标',
    improvement:
      baseline === 0 ? null : ((actual - baseline) * (down ? -100 : 100)) / Math.abs(baseline),
  }
}
