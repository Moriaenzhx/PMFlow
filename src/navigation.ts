import {
  Activity,
  BookCopy,
  BookOpen,
  ChartNoAxesCombined,
  ClipboardList,
  FileBox,
  Files,
  Inbox,
  NotebookTabs,
  PencilRuler,
  Plug,
  Settings as SettingsIcon,
  UsersRound,
  Workflow,
  type LucideIcon,
} from 'lucide-react'
import type { Nav, Page, Settings, TopNavId } from './domain/types'

export const projectItems = ['requirements', 'design', 'delivery', 'metrics', 'assets'] as const
export const defaultTopItems = [...projectItems, 'knowledge'] as const
const workspaceItems = ['inbox', 'product'] as const
const knowledgeItems = ['methods', 'templates', 'cases'] as const
const toolItems = ['models', 'connectors', 'team'] as const
const optionalItems = [...workspaceItems, ...knowledgeItems, ...toolItems] as const
export const topItems = [...defaultTopItems, ...optionalItems] as const
export const topNavGroups = [
  { title: '默认入口', ids: defaultTopItems },
  { title: '工作空间', ids: workspaceItems },
  { title: '知识资产', ids: knowledgeItems },
  { title: '系统设置', ids: toolItems },
] as const

interface Destination {
  label: string
  icon: LucideIcon
  page: Page
  tab?: string
}
export const destinations: Record<TopNavId, Destination> = {
  requirements: { label: '需求池', icon: ClipboardList, page: 'requirements' },
  design: { label: '方案设计', icon: PencilRuler, page: 'design' },
  delivery: { label: '交付跟进', icon: Workflow, page: 'delivery' },
  metrics: { label: '数据复盘', icon: ChartNoAxesCombined, page: 'metrics' },
  assets: { label: '项目资产', icon: FileBox, page: 'assets' },
  knowledge: { label: '知识库', icon: BookOpen, page: 'knowledge' },
  inbox: { label: '信息收件箱', icon: Inbox, page: 'inbox' },
  product: { label: '产品概览', icon: Activity, page: 'product' },
  methods: { label: '方法论库', icon: NotebookTabs, page: 'knowledge', tab: '分析 Skills' },
  templates: { label: '模板中心', icon: BookCopy, page: 'knowledge', tab: '模板中心' },
  cases: { label: '经验案例', icon: Files, page: 'knowledge', tab: '经验案例' },
  models: { label: '模型与推理', icon: SettingsIcon, page: 'settings' },
  connectors: { label: '连接器中心', icon: Plug, page: 'settings', tab: '连接器中心' },
  team: { label: '团队与权限', icon: UsersRound, page: 'settings', tab: '团队与权限' },
}

export const resourceTabs = [
  '模板中心',
  '经验案例',
  '导航设置',
  '连接器中心',
  '团队与权限',
  '本地工作区',
]

export function isCurrentDestination(nav: Nav, page: Page, tab?: string) {
  if (nav.page !== page) return false
  if (tab) return nav.tab === tab
  return (
    !resourceTabs.includes(nav.tab || '') && !(page === 'knowledge' && nav.tab === '分析 Skills')
  )
}

export function pageLabel(nav: Nav) {
  const id = topItems.find((key) => {
    const { page, tab } = destinations[key]
    return isCurrentDestination(nav, page, tab)
  })
  if (!id) return nav.tab || (nav.page === 'home' ? '工作台' : '系统设置')
  const target = destinations[id]
  return nav.tab && !target.tab ? target.label + ' · ' + nav.tab : target.label
}

export function visibleTopNav(settings: Settings): TopNavId[] {
  return [
    ...defaultTopItems.filter((id) => !settings.hiddenTopNav?.includes(id)),
    ...optionalItems.filter((id) => settings.pinnedTopNav?.includes(id)),
  ]
}

export function setTopNav(settings: Settings, visible: readonly TopNavId[]) {
  settings.hiddenTopNav = defaultTopItems.filter((id) => !visible.includes(id))
  settings.pinnedTopNav = optionalItems.filter((id) => visible.includes(id))
}
