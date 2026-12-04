import { htmlText, legacyDoc } from '../domain/document'
import theme from '../theme.css?raw'
import proseStyle from './doc.css?raw'

export function readable(html: string, includeImages = false) {
  const tree = new DOMParser().parseFromString(legacyDoc(html), 'text/html')
  function read(el: Node): string {
    if (el.nodeType === Node.TEXT_NODE) return el.textContent || ''
    if (!(el instanceof HTMLElement)) return ''
    if (el.hasAttribute('data-process')) {
      try {
        return '\n' + JSON.parse(el.dataset.process || '[]').join(' → ') + '\n'
      } catch {
        return ''
      }
    }
    if (el.tagName === 'UL' || el.tagName === 'OL') {
      const start = Number(el.getAttribute('start') || 1)
      return (
        Array.from(el.children)
          .map(
            (item, i) =>
              (el.tagName === 'OL' ? start + i + '. ' : '- ') +
              read(item).trim().replace(/\n+/g, '\n  '),
          )
          .join('\n') + '\n\n'
      )
    }
    if (el.tagName === 'TABLE') {
      const rows = Array.from(el.querySelectorAll('tr')).map((row) =>
        Array.from(row.cells).map((c) =>
          read(c)
            .trim()
            .replace(/\|/g, '\\|')
            .replace(/\s*\n\s*/g, '<br>'),
        ),
      )
      if (!rows.length) return ''
      const width = Math.max(...rows.map((row) => row.length))
      const line = (row: string[]) =>
        '| ' + Array.from({ length: width }, (_, i) => row[i] || '').join(' | ') + ' |'
      return (
        [line(rows[0]), line(Array(width).fill('---')), ...rows.slice(1).map(line)].join('\n') + '\n\n'
      )
    }
    if (el.tagName === 'IMG') {
      const alt = el.getAttribute('alt') || '插图',
        src = el.getAttribute('src') || ''
      return includeImages && /^data:image\/(png|jpeg|webp|gif);base64,/i.test(src)
        ? '![' + alt + '](' + src + ')'
        : '[' + alt + ']'
    }
    const text = Array.from(el.childNodes).map(read).join('')
    if (/^H[1-6]$/.test(el.tagName))
      return '\n' + '#'.repeat(Number(el.tagName.slice(1))) + ' ' + text.trim() + '\n'
    if (el.tagName === 'A')
      return (
        '[' +
        text +
        '](' +
        String(el.getAttribute('href') || '').replace(
          /[()\s]/g,
          (c) => '%' + c.charCodeAt(0).toString(16),
        ) +
        ')'
      )
    if (el.tagName === 'BR') return '\n'
    if (el.tagName === 'STRONG') return '**' + text + '**'
    if (el.tagName === 'EM') return '*' + text + '*'
    if (el.tagName === 'S') return '~~' + text + '~~'
    if (el.tagName === 'CODE') return '`' + text + '`'
    if (el.tagName === 'PRE') return '\n```\n' + (el.textContent || '') + '\n```\n\n'
    if (el.tagName === 'BLOCKQUOTE')
      return (
        text
          .trim()
          .split('\n')
          .map((line) => '> ' + line)
          .join('\n') + '\n\n'
      )
    if (['P', 'DIV'].includes(el.tagName)) return text.trim() + '\n\n'
    return text
  }
  return Array.from(tree.body.childNodes)
    .map(read)
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
export function standalone(title: string, html: string) {
  const tree = new DOMParser().parseFromString(html, 'text/html')
  for (const block of tree.querySelectorAll<HTMLElement>('[data-process]:empty')) {
    let steps: unknown
    try {
      steps = JSON.parse(block.dataset.process || '[]')
    } catch {
      continue
    }
    if (!Array.isArray(steps)) continue
    const labels = ['开始', ...steps.filter((s): s is string => typeof s === 'string'), '结束']
    for (const [i, label] of labels.entries()) {
      if (i) {
        const arrow = tree.createElement('span')
        arrow.className = 'flow-arrow'
        arrow.textContent = '→'
        block.append(arrow)
      }
      const item = tree.createElement('span')
      item.className = i === 0 || i === labels.length - 1 ? 'flow-end' : 'flow-node'
      item.textContent = label
      block.append(item)
    }
  }
  for (const node of tree.querySelectorAll('script,iframe,object,embed,form,base,meta,link,style'))
    node.remove()
  for (const node of tree.body.querySelectorAll('*'))
    for (const a of Array.from(node.attributes))
      if (
        a.name.startsWith('on') ||
        a.name === 'srcset' ||
        (a.name === 'src' && !/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(a.value)) ||
        (a.name === 'href' && !/^(https?:|mailto:|#)/i.test(a.value))
      )
        node.removeAttribute(a.name)
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'"><title>' +
    htmlText(title) +
    '</title><style>body{font-family:system-ui,"Microsoft YaHei",sans-serif;color:var(--ink);max-width:920px;padding:26px;margin:auto}@page{size:A4;margin:14mm}' +
    theme +
    proseStyle +
    '</style></head><body><h1>' +
    htmlText(title) +
    '</h1><article class="prd-prose">' +
    tree.body.innerHTML +
    '</article></body></html>'
  )
}
export function changesBetween(before: string, after: string) {
  const a = before.split('\n').filter(Boolean),
    b = after.split('\n').filter(Boolean)
  let l = 0,
    r = 0
  while (l < a.length && l < b.length && a[l] === b[l]) l++
  while (r < a.length - l && r < b.length - l && a[a.length - r - 1] === b[b.length - r - 1]) r++
  return { old: a.slice(l, a.length - r).join('\n'), next: b.slice(l, b.length - r).join('\n') }
}
export async function copy(text: string) {
  if (window.pmflow) await window.pmflow.copyText(text)
  else await navigator.clipboard.writeText(text)
}
