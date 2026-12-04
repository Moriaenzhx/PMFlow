import { Node } from '@tiptap/core'
import Image from '@tiptap/extension-image'
import { TableKit } from '@tiptap/extension-table'
import TextAlign from '@tiptap/extension-text-align'
import { TextStyleKit } from '@tiptap/extension-text-style'
import type { DOMOutputSpec } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'

const callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  addAttributes() {
    return { tone: { default: 'goal', parseHTML: (el) => el.getAttribute('data-callout') } }
  },
  parseHTML() {
    return [{ tag: 'div[data-callout]' }]
  },
  renderHTML({ node }) {
    return ['div', { 'data-callout': node.attrs.tone }, 0]
  },
})
const scopes = Node.create({
  name: 'scopeGrid',
  group: 'block',
  content: 'callout+',
  parseHTML() {
    return [{ tag: 'div[data-scope-grid]' }]
  },
  renderHTML() {
    return ['div', { 'data-scope-grid': 'true' }, 0]
  },
})
const svgNamespace = 'http://www.w3.org/2000/svg '
const flowIcons: DOMOutputSpec[][] = [
  [
    ['path', { d: 'M9 3h6l1 3 3 1 2 4-2 2 1 3-3 3-3-1-3 2-4-2v-3l-3-2 1-4 3-1z' }],
    ['circle', { cx: 12, cy: 12, r: 3 }],
  ],
  [['path', { d: 'm6 3 14 9-14 9z' }]],
  [
    ['ellipse', { cx: 12, cy: 5, rx: 8, ry: 3 }],
    ['path', { d: 'M4 5v13c0 4 16 4 16 0V5M4 11c0 4 16 4 16 0' }],
  ],
  [['path', { d: 'M5 2h10l4 4v16H5zM14 2v5h5M8 11h8M8 15h6' }]],
  [['path', { d: 'M12 3v13m-5-5 5 5 5-5M3 16v5h18v-5' }]],
]
const process = Node.create({
  name: 'processDiagram',
  group: 'block',
  atom: true,
  addAttributes() {
    return { steps: { default: '[]', parseHTML: (el) => el.getAttribute('data-process') || '[]' } }
  },
  parseHTML() {
    return [{ tag: 'div[data-process]' }]
  },
  renderHTML({ node }) {
    let steps: string[] = []
    try {
      const value = JSON.parse(node.attrs.steps)
      if (Array.isArray(value)) steps = value.filter((s) => typeof s === 'string')
    } catch {}
    const children: DOMOutputSpec[] = [['span', { class: 'flow-end' }, '开始']]
    for (const [i, s] of steps.entries())
      children.push(
        ['span', { class: 'flow-arrow' }, '→'],
        [
          'span',
          { class: 'flow-node' },
          [
            svgNamespace + 'svg',
            {
              viewBox: '0 0 24 24',
              fill: 'none',
              stroke: 'currentColor',
              'stroke-width': '1.7',
              'stroke-linecap': 'round',
              'stroke-linejoin': 'round',
              'aria-hidden': 'true',
            },
            ...flowIcons[i % flowIcons.length],
          ],
          s,
        ],
      )
    children.push(['span', { class: 'flow-arrow' }, '→'], ['span', { class: 'flow-end' }, '结束'])
    return ['div', { 'data-process': JSON.stringify(steps), contenteditable: 'false' }, ...children]
  },
})
export const editorExtensions = [
  StarterKit.configure({
    link: { openOnClick: false, autolink: false, protocols: ['https', 'http', 'mailto'] },
  }),
  TextStyleKit,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  Image.configure({ allowBase64: true }),
  TableKit.configure({ table: { resizable: false } }),
  callout,
  scopes,
  process,
]
