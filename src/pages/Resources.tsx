import { Choice } from '../Choice'
import { ConnectorHub } from '../connections/ConnectorHub'
import {
  Archive,
  BookCopy,
  ChevronRight,
  Database,
  Download,
  FileInput,
  FolderOpen,
  PanelTop,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
  Users,
} from 'lucide-react'
import { useState } from 'react'
import { generate, get, stamp, uid } from '../domain/engine'
import type { TopNavId } from '../domain/types'
import {
  defaultTopItems,
  destinations,
  setTopNav,
  topItems,
  topNavGroups,
  visibleTopNav,
} from '../navigation'
import { exportText, useApp } from '../state'
import { Badge, Button, Dialog, Empty, Field, Footer, Glyph, PageHead, SectionHead } from '../ui'

function NavigationSettings() {
  const { data, commit } = useApp()
  const visible = visibleTopNav(data.settings)
  const isDefault =
    visible.length === defaultTopItems.length && defaultTopItems.every((id) => visible.includes(id))

  function apply(ids: readonly TopNavId[]) {
    void commit(({ settings }) => setTopNav(settings, ids))
  }
  function toggle(id: TopNavId) {
    void commit(({ settings }) => {
      const current = visibleTopNav(settings)
      setTopNav(
        settings,
        current.includes(id) ? current.filter((other) => other !== id) : [...current, id],
      )
    })
  }

  return (
    <div className="page navigation-settings">
      <PageHead title="导航设置" subtitle="选择要固定在顶部的入口。所有产品空间共用此设置。">
        <Button icon={RotateCcw} disabled={isDefault} onClick={() => apply(defaultTopItems)}>
          恢复默认
        </Button>
      </PageHead>
      <div className="list-controls">
        <span aria-live="polite">
          已固定 {visible.length} / {topItems.length} 项
        </span>
        <div className="actions">
          <Button disabled={visible.length === topItems.length} onClick={() => apply(topItems)}>
            全部显示
          </Button>
          <Button disabled={visible.length === 0} onClick={() => apply([])}>
            全部隐藏
          </Button>
        </div>
      </div>
      {topNavGroups.map(({ title, ids }) => (
        <section key={title} className="nav-settings-group" aria-label={title}>
          <SectionHead title={title} />
          <div className="panel nav-options">
            {ids.map((id) => (
              <button
                type="button"
                key={id}
                className="record-row nav-preference"
                role="switch"
                aria-checked={visible.includes(id)}
                onClick={() => toggle(id)}
              >
                <Glyph icon={destinations[id].icon} small />
                <span className="record-copy">
                  <strong>{destinations[id].label}</strong>
                </span>
                <span className="nav-switch" aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

export function Resources() {
  const { space, nav, go, open, edit, data, notify } = useApp()
  const [template, setTemplate] = useState(''),
    [target, setTarget] = useState(space.schemas[0]?.reqId || ''),
    [body, setBody] = useState(''),
    [form, setForm] = useState(false)
  const [roles, setRoles] = useState(space.responsibilities || [])
  const tab = nav.tab
  if (tab === '导航设置') return <NavigationSettings />
  if (tab === '模板中心') {
    const names = ['产品需求文档', '方案评审提纲', '上线复盘提纲']
    const texts = [
      '从选定需求的 Product Schema 生成或打开关联 PRD。',
      '评审目标\\n\\n依据与范围\\n\\n风险和反馈\\n\\n评审决定\\n\\n负责人及下一步',
      '上线前基线\\n\\n目标与实测值\\n\\n数据来源\\n\\n差异原因\\n\\n下一轮迭代',
    ]
    return (
      <div className="page">
        <PageHead title="模板中心" subtitle="选择模板，在当前产品空间内生成可编辑的成果。" />
        <div className="panel">
          {names.map((n, i) => (
            <button
              className="record-row"
              key={n}
              onClick={() => {
                setTemplate(n)
                setBody(texts[i])
              }}
            >
              <Glyph icon={BookCopy} tone="purp" />
              <span className="record-copy">
                <strong>{n}</strong>
                <small>{i === 0 ? '产品方案 · 富文本与流程' : '可编辑工作提纲'}</small>
              </span>
              <ChevronRight size={15} />
            </button>
          ))}
        </div>
        {template && (
          <Dialog title={template} onClose={() => setTemplate('')}>
            <div className="form-body stack">
              <Field label="关联方案">
                <Choice
                  options={space.schemas.map((s) => ({ value: s.reqId, label: s.title }))}
                  value={target}
                  onValueChange={(next) => setTarget(next)}
                />
              </Field>
              {template === names[0] ? (
                <p>{texts[0]}</p>
              ) : (
                <Field label="模板正文">
                  <textarea rows={9} value={body} onChange={(e) => setBody(e.target.value)} />
                </Field>
              )}
            </div>
            <Footer>
              {!target ? (
                <Button
                  onClick={() => {
                    setTemplate('')
                    go('requirements')
                  }}
                >
                  先确认需求
                </Button>
              ) : (
                <Button
                  variant="primary"
                  onClick={async () => {
                    let id = ''
                    if (
                      await edit((s) => {
                        const r = get(s.requirements, target)
                        if (template === names[0]) {
                          generate(s, target, ['PRD'])
                          id = s.artifacts.find((a) => a.reqId === target && a.kind === 'PRD')!.id
                        } else {
                          id = uid('kb')
                          s.knowledge.unshift({
                            id,
                            title: r.title + ' · ' + template,
                            kind: '方法笔记',
                            at: stamp(),
                            body,
                            refIds: [target],
                          })
                        }
                      }, '模板已应用')
                    ) {
                      setTemplate('')
                      go(template === names[0] ? 'design' : 'knowledge', id)
                    }
                  }}
                >
                  应用模板
                </Button>
              )}
            </Footer>
          </Dialog>
        )}
      </div>
    )
  }
  if (tab === '经验案例') {
    const cases = space.knowledge.filter((k) => k.kind === '复盘记录' || k.title.includes('案例'))
    return (
      <div className="page">
        <PageHead title="经验案例" subtitle="查看已确认的复盘和历史案例，沿引用追溯原始资料。" />
        <div className="panel">
          {cases.map((k) => (
            <button className="record-row" key={k.id} onClick={() => go('knowledge', k.id)}>
              <Glyph icon={Archive} />
              <span className="record-copy">
                <strong>{k.title}</strong>
                <small>{k.body}</small>
              </span>
              <ChevronRight size={14} />
            </button>
          ))}
          {!cases.length && (
            <Empty title="该空间尚未沉淀案例">
              <Button onClick={() => go('metrics')}>打开数据复盘</Button>
            </Empty>
          )}
        </div>
      </div>
    )
  }
  if (tab === '连接器中心')
    return (
      <div className="page">
        <PageHead
          title="连接器中心"
          subtitle="管理当前产品空间的设计稿、原型、协作文档和项目工具。"
        />
        <ConnectorHub />
        <div className="panel">
          {[
            {
              name: '本地文件',
              desc: '将文本、Markdown、CSV 或 JSON 原件归档到信息收件箱。',
              icon: FileInput,
              action: () => open('capture'),
              button: '导入资料',
            },
            {
              name: '效果指标 CSV',
              desc: '将测量数据导入指定发布版本，保留来源和修订历史。',
              icon: Database,
              action: () => go('metrics'),
              button: '选择版本',
            },
            {
              name: '推理模型',
              desc: '检测本机模型，连接国内或自定义服务，配置推理强度。',
              icon: Settings2,
              action: () => go('settings'),
              button: '配置接口',
            },
          ].map((c) => (
            <div className="record-row" key={c.name}>
              <Glyph icon={c.icon} />
              <span className="record-copy">
                <strong>{c.name}</strong>
                <small>{c.desc}</small>
              </span>
              <Button onClick={c.action}>{c.button}</Button>
            </div>
          ))}
        </div>
      </div>
    )
  if (tab === '团队与权限')
    return (
      <div className="page">
        <PageHead
          title="团队与权限"
          subtitle="在本地记录项目分工和业务权限，作为需求与评审的参考。"
        >
          <Button
            icon={Pencil}
            onClick={() => {
              setRoles(structuredClone(space.responsibilities || []))
              setForm(true)
            }}
          >
            编辑分工
          </Button>
        </PageHead>
        <div className="panel pad">
          {space.responsibilities?.length ? (
            <table className="studio-table">
              <thead>
                <tr>
                  <th>业务角色</th>
                  <th>负责人</th>
                  <th>职责与权限</th>
                </tr>
              </thead>
              <tbody>
                {space.responsibilities.map((r) => (
                  <tr key={r.id}>
                    <td>{r.role}</td>
                    <td>{r.owner || '待指定'}</td>
                    <td>{r.authority}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty title="还没有本地角色记录" icon={Users} />
          )}
        </div>
        {form && (
          <Dialog wide title="团队职责与权限" onClose={() => setForm(false)}>
            <div className="form-body stack">
              {roles.map((r, i) => (
                <div className="role-draft" key={r.id}>
                  {(['role', 'owner', 'authority'] as const).map((k, j) => (
                    <Field key={k} label={['业务角色', '负责人', '职责与权限'][j]}>
                      <input
                        value={r[k]}
                        onChange={(e) =>
                          setRoles(
                            roles.map((row, n) =>
                              n === i ? { ...row, [k]: e.target.value } : row,
                            ),
                          )
                        }
                      />
                    </Field>
                  ))}
                  <Button
                    icon={Trash2}
                    onClick={() => setRoles(roles.filter((v) => v.id !== r.id))}
                  >
                    移除
                  </Button>
                </div>
              ))}
              <Button
                icon={Plus}
                onClick={() =>
                  setRoles([...roles, { id: uid('role'), role: '', owner: '', authority: '' }])
                }
              >
                添加角色
              </Button>
            </div>
            <Footer>
              <Button
                variant="primary"
                onClick={async () => {
                  if (roles.some((r) => !r.role.trim())) {
                    notify('请填写业务角色。', true)
                    return
                  }
                  if (
                    await edit((s) => {
                      s.responsibilities = roles
                    }, '团队分工已保存')
                  )
                    setForm(false)
                }}
              >
                保存分工
              </Button>
            </Footer>
          </Dialog>
        )}
      </div>
    )
  return (
    <div className="page">
      <PageHead title="本地工作区" subtitle="管理当前设备上的产品空间与数据。">
        <Button icon={PanelTop} onClick={() => go('settings', undefined, undefined, '导航设置')}>
          导航设置
        </Button>
        <Button icon={Plus} onClick={() => open('new-space')}>
          创建产品空间
        </Button>
      </PageHead>
      <div className="panel pad">
        <SectionHead title={space.title}>
          <Badge tone="blue">{space.demo ? '示例空间' : '本机空间'}</Badge>
        </SectionHead>
        <p>
          当前有 {data.spaces.length} 个产品空间。本空间保存了 {space.sources.length} 条原始资料、
          {space.requirements.length} 项需求和 {space.artifacts.length} 份交付物。
        </p>
        <div className="actions">
          <Button icon={FolderOpen} onClick={() => go('product')}>
            空间概览
          </Button>
          <Button
            icon={Download}
            onClick={async () => {
              try {
                if (
                  await exportText(space.title + '-业务记录.json', JSON.stringify(space, null, 2))
                )
                  notify('已导出当前空间的业务记录')
              } catch (e) {
                notify(String(e), true)
              }
            }}
          >
            导出本空间业务记录
          </Button>
        </div>
      </div>
    </div>
  )
}
