import { useFigmaRefresh } from './connections/DesignLinks'
import {
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Folder,
  FolderClosed,
  FolderKanban,
  HardDrive,
  Home as House,
  Menu,
  PanelTop,
  Search,
  Sparkles,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { AgentPanel } from './AgentPanel'
import { ChatProvider } from './ChatRuntime'
import { FlowProvider } from './runtime/FlowContext'
import { Choice } from './Choice'
import { GlobalDialogs } from './dialogs'
import { agenda } from './domain/queries'
import type { Page, TopNavId } from './domain/types'
import {
  destinations,
  isCurrentDestination,
  projectItems,
  resourceTabs,
  visibleTopNav,
} from './navigation'
import { TopNavigation } from './TopNavigation'
import { ProjectAssetsPage } from './pages/Artifacts'
import { DeliveryPage } from './pages/Delivery'
import { DesignPage } from './pages/Design'
import { Home } from './pages/Home'
import { InboxPage, RequirementsPage } from './pages/Intake'
import { MetricsPage } from './pages/Metrics'
import { Resources } from './pages/Resources'
import { KnowledgePage, ProductPage } from './pages/Workspace'
import { SettingsPage } from './pages/Models'
import { shortcutLabel } from './platform'
import { WorkspaceProvider, useApp } from './state'
import { Studio, studioFor } from './studio/Studio'
import { Dialog, Logo } from './ui'

const views: Record<Page, () => React.JSX.Element> = {
  home: Home,
  inbox: InboxPage,
  requirements: RequirementsPage,
  design: DesignPage,
  assets: ProjectAssetsPage,
  delivery: DeliveryPage,
  metrics: MetricsPage,
  knowledge: KnowledgePage,
  product: ProductPage,
  settings: SettingsPage,
}
function Shell() {
  useFigmaRefresh()
  const { space, data, nav, go, commit, open, agent, setAgent, notice } = useApp()
  const [menu, setMenu] = useState(false),
    [spacesOpen, setSpacesOpen] = useState(true),
    [folded, setFolded] = useState(false),
    [alerts, setAlerts] = useState(false),
    [disk, setDisk] = useState({ used: 0, total: 0 })
  const middle = useRef<HTMLElement>(null)
  const visibleTopItems = visibleTopNav(data.settings)
  const work = agenda(space),
    prd = studioFor(space, nav),
    View = nav.tab && resourceTabs.includes(nav.tab) ? Resources : views[nav.page]
  useEffect(() => {
    setMenu(false)
    middle.current?.scrollTo(0, 0)
    if (nav.page === 'product' || projectItems.some((page) => page === nav.page)) {
      setSpacesOpen(true)
      setFolded(false)
    }
  }, [nav, space.id])
  useEffect(() => {
    ;(async () => {
      try {
        if (window.pmflow) {
          setDisk(await window.pmflow.storageInfo())
        } else {
          const v = await navigator.storage.estimate()
          setDisk({ used: v.usage || 0, total: v.quota || 0 })
        }
      } catch {}
    })()
  }, [])
  async function switchSpace(id: string) {
    if (id === space.id) {
      setFolded(!folded)
      return
    }
    if (
      await commit((d) => {
        d.activeId = id
      })
    ) {
      setFolded(false)
      go(
        data.spaces.find((s) => s.id === id)?.artifacts.some((a) => a.kind === 'PRD')
          ? 'design'
          : 'home',
      )
    }
  }
  function row(page: Page, title: string, Icon: LucideIcon, tab?: string, count?: number) {
    const on = isCurrentDestination(nav, page, tab)
    return (
      <button
        key={title}
        className={'tree-row' + (on ? ' active' : '')}
        aria-current={on ? 'page' : undefined}
        onClick={() => go(page, undefined, undefined, tab)}
      >
        <Icon size={15} />
        <span>{title}</span>
        {count !== undefined && <b>{count}</b>}
      </button>
    )
  }
  function shortcutRow(id: TopNavId, title?: string, count?: number) {
    const { page, label, icon, tab } = destinations[id]
    return row(page, title ?? label, icon, tab, count)
  }
  const gb = (n: number) =>
    n >= 1e9
      ? (n / 1024 ** 3).toFixed(0) + ' GB'
      : n >= 1048576
        ? (n / 1048576).toFixed(1) + ' MB'
        : Math.round(n / 1024) + ' KB'
  return (
    <div className={'app-shell' + (agent ? ' with-agent' : '')}>
      {menu && (
        <button className="sidebar-scrim" aria-label="关闭导航" onClick={() => setMenu(false)} />
      )}
      <aside className={'sidebar project-sidebar' + (menu ? ' visible' : '')}>
        <div className="product-brand">
          <Logo />
          <div>
            <strong>PMFlow</strong>
            <small>AI 产品经理工作台</small>
          </div>
        </div>
        <nav className="project-tree" aria-label="侧边导航">
          <div className="tree-group">
            <div className="tree-label">工作空间</div>
            {row('home', '今日工作台', House, undefined, work.length)}
            {shortcutRow(
              'inbox',
              undefined,
              space.sources.filter((s) => s.state === '待整理').length,
            )}
          </div>
          <div className="space-tree">
            <button className="tree-row root-folder" onClick={() => setSpacesOpen(!spacesOpen)}>
              <FolderKanban size={15} />
              <span>产品空间</span>
              {spacesOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
            {spacesOpen &&
              [space, ...data.spaces.filter((s) => s.id !== space.id)].map((s) => (
                <div key={s.id}>
                  <button
                    className={'tree-row space-node ' + (s.id === space.id ? 'current' : '')}
                    title={s.title}
                    onClick={() => switchSpace(s.id)}
                  >
                    <FolderClosed size={15} />
                    <span>{s.title}</span>
                    {s.id === space.id && !folded ? (
                      <ChevronDown size={12} />
                    ) : (
                      <ChevronRight size={12} />
                    )}
                  </button>
                  {s.id === space.id && !folded && (
                    <div className="branch">
                      {shortcutRow('product', '概览')}
                      {projectItems.map((page) =>
                        shortcutRow(
                          page,
                          undefined,
                          page === 'requirements' ? space.requirements.length : undefined,
                        ),
                      )}
                    </div>
                  )}
                </div>
              ))}
          </div>
          <div className="tree-group divided">
            <div className="tree-label">知识资产</div>
            {shortcutRow('methods')}
            {shortcutRow('templates')}
            {shortcutRow('cases')}
            {shortcutRow('knowledge', '团队知识库')}
          </div>
          <div className="tree-group divided">
            <div className="tree-label">系统设置</div>
            {row('settings', '导航设置', PanelTop, '导航设置')}
            {shortcutRow('models')}
            {shortcutRow('connectors')}
            {shortcutRow('team')}
          </div>
        </nav>
        <button
          className="local-tile"
          onClick={() => go('settings', undefined, undefined, '本地工作区')}
        >
          <span>
            <HardDrive size={17} />
          </span>
          <div>
            <small>本地工作区</small>
            <i>
              <b
                style={{
                  width: Math.max(2, Math.round((100 * disk.used) / (disk.total || 1))) + '%',
                }}
              />
            </i>
          </div>
          <em title={window.pmflow ? '所在磁盘已用 / 总容量' : '浏览器存储已用 / 配额'}>
            {disk.total ? gb(disk.used) + ' / ' + gb(disk.total) : '本机存储'}
          </em>
        </button>
      </aside>
      <div className="main-shell">
        <header className="studio-topbar">
          <button
            className="mobile-menu icon-button"
            aria-label="打开导航"
            onClick={() => setMenu(true)}
          >
            <Menu size={17} />
          </button>
          <button
            className={'top-nav-item home-top ' + (nav.page === 'home' ? 'on' : '')}
            aria-label="工作台"
            title="工作台"
            aria-current={nav.page === 'home' ? 'page' : undefined}
            onClick={() => go('home')}
          >
            <House size={16} />
            <span>工作台</span>
          </button>
          <div className="top-picker">
            <Choice
              className="space-trigger"
              icon={Folder}
              aria-label="产品空间"
              value={space.id}
              options={[
                ...data.spaces.map((s) => ({ value: s.id, label: s.title })),
                { value: 'new-space', label: '创建产品空间' },
              ]}
              onValueChange={(id) => {
                if (id === 'new-space') open('new-space')
                else if (id !== space.id) void switchSpace(id)
              }}
            />
          </div>
          {visibleTopItems.length > 0 && <TopNavigation items={visibleTopItems} />}
          <div className="top-right">
            <button
              className="global-search"
              aria-label="全局搜索"
              title={'全局搜索（' + shortcutLabel('K') + '）'}
              onClick={() => open('search')}
            >
              <Search size={15} />
              <span>搜索需求、文档、知识…</span>
              <kbd>{shortcutLabel('K')}</kbd>
            </button>
            <button className="bell" aria-label="工作提醒" onClick={() => setAlerts(true)}>
              <Bell size={18} />
              {work.length > 0 && <i />}
            </button>
            <button
              className="local-profile"
              aria-label="本地工作区设置"
              title="本地工作区设置"
              onClick={() => go('settings', undefined, undefined, '本地工作区')}
            >
              <HardDrive size={16} />
            </button>
          </div>
        </header>
        <div className={'content-shell studio-shell ' + (prd ? 'has-document' : '')}>
          {prd ? (
            <Studio key={space.id + prd.id} artifact={prd} />
          ) : (
            <>
              <main className="workspace-main generic-main" ref={middle}>
                <View
                  key={[
                    space.id,
                    nav.page,
                    resourceTabs.includes(nav.tab || '') ? nav.tab : '',
                  ].join(':')}
                />
              </main>
              {agent ? (
                <AgentPanel key={space.id} />
              ) : (
                <button className="reopen-float" onClick={() => setAgent(true)}>
                  <Sparkles size={15} />
                  Flow 助手
                </button>
              )}
            </>
          )}
        </div>
      </div>
      <GlobalDialogs />
      {alerts && (
        <Dialog title="工作提醒" onClose={() => setAlerts(false)}>
          <div className="form-body">
            {work.length ? (
              work.map((w) => (
                <button
                  className="search-row"
                  key={w.id}
                  onClick={() => {
                    setAlerts(false)
                    go(w.page, w.id)
                  }}
                >
                  <Bell size={14} />
                  <span>
                    <strong>{w.title}</strong>
                    <small>{w.caption}</small>
                  </span>
                  <ChevronRight size={13} />
                </button>
              ))
            ) : (
              <p>当前没有待处理事项。</p>
            )}
          </div>
        </Dialog>
      )}
      {notice && (
        <div className={'toast' + (notice.error ? ' error' : '')} role="status">
          {notice.error ? <CircleAlert size={15} /> : <CheckCircle2 size={15} />} {notice.text}
        </div>
      )}
    </div>
  )
}
export default function App() {
  return (
    <WorkspaceProvider>
      <FlowProvider>
        <ChatProvider>
          <Shell />
        </ChatProvider>
      </FlowProvider>
    </WorkspaceProvider>
  )
}
