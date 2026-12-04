// The runtime only dispatches registered capabilities. Model plans contain these IDs and data.
export const capabilities = [
  {
    id: 'figmaRead',
    title: '读取设计画板',
    adapter: 'Figma',
    transport: 'REST / MCP',
    ext: 'json',
    access: '读取所选设计',
    source: true,
  },
  {
    id: 'axure',
    title: '读取原型目录',
    adapter: 'Axure RP',
    transport: 'MCP',
    ext: 'json',
    access: '读取本机打开的原型',
    source: true,
  },
  {
    id: 'feishu',
    title: '读取飞书文档',
    adapter: '飞书',
    transport: 'API',
    ext: 'json',
    access: '读取指定文档',
    source: true,
  },
  {
    id: 'prd',
    title: '产品需求文档',
    adapter: 'Word',
    transport: 'Open XML',
    ext: 'docx',
    access: '生成项目文件',
  },
  {
    id: 'flow',
    title: '业务流程图',
    adapter: 'PMFlow',
    transport: 'Mermaid',
    ext: 'mmd',
    access: '生成项目文件',
  },
  {
    id: 'prototype',
    title: '交互原型',
    adapter: 'HTML',
    transport: '沙箱预览',
    ext: 'html',
    access: '生成项目文件',
  },
  {
    id: 'mindmap',
    title: '思维导图',
    adapter: 'XMind',
    transport: 'XMind 文件',
    ext: 'xmind',
    access: '生成项目文件',
  },
  {
    id: 'dictionary',
    title: '数据字典',
    adapter: 'Excel',
    transport: 'Open XML',
    ext: 'xlsx',
    access: '生成项目文件',
  },
  {
    id: 'acceptance',
    title: '验收用例',
    adapter: 'Excel',
    transport: 'Open XML',
    ext: 'xlsx',
    access: '生成项目文件',
  },
  {
    id: 'design',
    title: '可编辑设计稿',
    adapter: 'Figma',
    transport: 'Plugin API',
    ext: 'json',
    access: '经插件确认写入当前画布',
  },
  {
    id: 'review',
    title: '方案评审意见',
    adapter: 'Flow 助手',
    transport: 'Markdown',
    ext: 'md',
    access: '生成项目文件',
  },
  {
    id: 'slides',
    title: '评审演示文稿',
    adapter: 'PowerPoint',
    transport: 'Open XML',
    ext: 'pptx',
    access: '生成项目文件',
  },
]
export const byCapability = Object.fromEntries(capabilities.map((c) => [c.id, c]))
const intents = {
  figmaRead: /(?:读取|参考|分析|导入|查看).{0,12}figma|figma.{0,8}(?:已有|参考|画板链接)/i,
  axure: /axure|\.rp\b/i,
  feishu: /(?:读取|导入|参考|根据).{0,10}飞书|飞书.{0,5}(?:文档|纪要)/,
  prd: /\bprd\b|需求文档|产品方案|word|docx/i,
  flow: /流程图|业务流程|mermaid/i,
  prototype: /交互原型|高保真原型|html|网页原型/i,
  mindmap: /思维导图|脑图|xmind/i,
  dictionary: /数据字典|字段表|excel|工作簿|xlsx/i,
  acceptance: /验收|测试用例/,
  design:
    /(?:生成|绘制|创建|制作|写入).{0,14}figma|figma.{0,8}(?:设计稿|可编辑|原型)|可编辑设计稿/i,
  review: /评审意见|独立评审|复核|风险检查/,
  slides: /(?:ppt|powerpoint|幻灯|演示文稿|汇报材料|演示稿)/i,
}
export function suggestCapabilities(instruction) {
  return capabilities.filter((c) => intents[c.id].test(instruction)).map((c) => c.id)
}
export function isWorkflowInstruction(text) {
  return (
    /^\s*\/(?:工作流|flow)(?:\s|$)/i.test(text) ||
    (!/如何|怎样|怎么|为什么|能否|是否|可以吗|建议|(?:不要|不用|别|无需).{0,5}(?:生成|制作|导出|创建)|[？?]/.test(
      text,
    ) &&
      /生成|制作|导出|创建|完善|产出/.test(text) &&
      suggestCapabilities(text).length > 0)
  )
}
export function dependencies(id, selected) {
  if (byCapability[id].source) return []
  const needed = selected.filter((key) => byCapability[key].source)
  if (id !== 'prd') needed.push('prd')
  if (id === 'prototype' || id === 'design') needed.push('flow')
  if (id === 'review' || id === 'slides')
    needed.push('flow', 'prototype', 'dictionary', 'acceptance', 'mindmap')
  if (id === 'slides') needed.push('review')
  return [...new Set(needed)].filter((key) => selected.includes(key))
}
