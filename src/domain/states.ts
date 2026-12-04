export function stateGraph(value: string) {
  const rows = value
    .split(/\r?\n/)
    .map((row) => row.trim())
    .filter(Boolean)
  const chains = rows.some((row) => /→|->/.test(row))
    ? rows.map((row) =>
        row
          .split(/→|->/)
          .map((label) => label.trim())
          .filter(Boolean),
      )
    : [rows]
  const labels = [...new Set(chains.flat())]
  const edges: [number, number][] = []
  for (const chain of chains) {
    for (let i = 1; i < chain.length; i++) {
      const from = labels.indexOf(chain[i - 1]),
        to = labels.indexOf(chain[i])
      if (!edges.some(([a, b]) => a === from && b === to)) edges.push([from, to])
    }
  }
  return { labels, edges }
}
export function stateMermaid(value: string) {
  const { labels, edges } = stateGraph(value)
  const safe = (label: string) => label.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  return [
    'stateDiagram-v2',
    ...labels.map((name, i) => '  state "' + safe(name) + '" as S' + i),
    ...edges.map(([a, b]) => '  S' + a + ' --> S' + b),
  ].join('\n')
}
export function statePreview(value: string, escape: (s: string) => string) {
  const { labels, edges } = stateGraph(value)
  if (!labels.length) return ''
  const controls = labels
    .map(
      (label, i) =>
        '<input type="radio" name="state" id="s' +
        i +
        '" aria-label="' +
        escape(label) +
        '"' +
        (i ? '' : ' checked') +
        '>',
    )
    .join('')
  const views = labels
    .map((label, i) => {
      const next = edges
        .filter(([a]) => a === i)
        .map(([, b]) => '<label for="s' + b + '">' + escape(labels[b]) + ' →</label>')
      return (
        '<div class="sview sview' +
        i +
        '"><strong>' +
        escape(label) +
        '</strong><div class="actions">' +
        (next.join('') || '<small>终止状态</small>') +
        '</div></div>'
      )
    })
    .join('')
  return (
    '<style>.states{margin-top:18px;background:white;border:1px solid #e0e1ed;border-radius:10px;padding:14px}.sview{display:none;align-items:center;justify-content:space-between;gap:12px}.sview .actions{flex-wrap:wrap}.sview label{font-size:12px;padding:3px 8px}' +
    labels.map((_, i) => '#s' + i + ':checked~.sview' + i + '{display:flex}').join('') +
    '</style><aside class="states"><small>状态流转</small>' +
    controls +
    views +
    '</aside>'
  )
}
