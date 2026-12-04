import { Choice } from '../Choice'
import {
  Archive,
  BookOpen,
  Boxes,
  Check,
  ChevronRight,
  FileText,
  FolderPlus,
  Layers3,
  Pencil,
  Plus,
  Save,
} from 'lucide-react'
import { useState } from 'react'
import { entries } from '../../shared/search.mjs'
import { get, required, skills, stamp, uid } from '../domain/engine'
import type { Knowledge, KnowledgeKind } from '../domain/types'
import { useApp } from '../state'
import {
  Badge,
  Button,
  Dialog,
  Empty,
  Field,
  Footer,
  Glyph,
  PageHead,
  RefLink,
  SectionHead,
  Tabs,
  fullDate,
} from '../ui'

export function ProductPage() {
  const { space, open, edit, go } = useApp(),
    [editing, setEditing] = useState(false),
    [name, setName] = useState(space.title),
    [type, setType] = useState(space.type),
    [context, setContext] = useState(space.context)
  return (
    <div className="page">
      <PageHead title="产品空间" subtitle="维护产品背景和业务资产，作为每项工作的上下文。">
        <Button icon={FolderPlus} onClick={() => open('new-space')}>
          新建空间
        </Button>
      </PageHead>
      <section className="panel pad">
        <SectionHead title={space.title}>
          <Badge tone="blue">{space.demo ? '示例空间' : space.type}</Badge>
        </SectionHead>
        {editing ? (
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault()
              if (
                await edit((s) => {
                  s.title = required(name, '产品名称')
                  s.type = type
                  s.context = context
                }, '产品信息已保存')
              )
                setEditing(false)
            }}
          >
            <Field label="产品名称">
              <input value={name} required onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="产品类型">
              <Choice
                options={['企业软件', '互联网产品', 'AI 产品', '硬件产品', '行业软件', '其他']}
                value={type}
                onValueChange={(next) => setType(next)}
              />
            </Field>
            <Field label="业务背景">
              <textarea rows={5} value={context} onChange={(e) => setContext(e.target.value)} />
            </Field>
            <div className="actions end">
              <Button onClick={() => setEditing(false)}>取消</Button>
              <Button type="submit" variant="primary" icon={Save}>
                保存信息
              </Button>
            </div>
          </form>
        ) : (
          <>
            <p className="pre">{space.context || '业务背景待补充。'}</p>
            <div className="actions">
              <Button
                icon={Pencil}
                onClick={() => {
                  setName(space.title)
                  setContext(space.context)
                  setType(space.type)
                  setEditing(true)
                }}
              >
                编辑产品信息
              </Button>
              <Button icon={Plus} onClick={() => open('capture')}>
                导入产品资料
              </Button>
            </div>
          </>
        )}
      </section>
      <SectionHead title="空间资产" />
      <div className="asset-grid">
        {(
          [
            { label: '原始信息', page: 'inbox', num: space.sources.length, icon: FileText },
            { label: '产品需求', page: 'requirements', num: space.requirements.length, icon: Boxes },
            { label: '产品方案', page: 'design', num: space.schemas.length, icon: Layers3 },
            { label: '知识条目', page: 'knowledge', num: space.knowledge.length, icon: BookOpen },
          ] as const
        ).map((x) => (
          <button className="asset-tile" key={x.page} onClick={() => go(x.page)}>
            <Glyph icon={x.icon} />
            <span>{x.label}</span>
            <strong>{x.num}</strong>
            <ChevronRight size={15} />
          </button>
        ))}
      </div>
    </div>
  )
}
export function KnowledgePage() {
  const { space, nav, go } = useApp(),
    [form, setForm] = useState(false)
  const item = space.knowledge.find((k) => k.id === nav.id),
    decision = space.decisions.find((k) => k.id === nav.id),
    tab = nav.tab || '业务知识'
  const records = entries(space)
  if (item || decision)
    return (
      <div className="page">
        <PageHead
          title={(item || decision)!.title}
          back={() => go('knowledge', undefined, undefined, decision ? '决策记录' : '业务知识')}
          subtitle={(item?.kind || '决策记录') + ' · ' + fullDate((item || decision)!.at)}
        >
          {item && (
            <Button icon={Pencil} onClick={() => setForm(true)}>
              编辑知识
            </Button>
          )}
        </PageHead>
        <div className="panel pad">
          <p className="pre">{(item || decision)!.body}</p>
        </div>
        <SectionHead title="关联记录" />
        <div className="ref-wrap">
          {(item?.refIds || [decision!.targetId]).map((id) => (
            <RefLink key={id} id={id} label={records.find((r) => r.id === id)?.title || '查看来源'} />
          ))}
        </div>
        {form && item && <KnowledgeEditor item={item} close={() => setForm(false)} />}
      </div>
    )
  return (
    <div className="page">
      <PageHead title="知识库" subtitle="在后续工作中复用业务规则、决策依据和复盘结论。">
        <Button icon={Plus} variant="primary" onClick={() => setForm(true)}>
          添加知识
        </Button>
      </PageHead>
      <Tabs
        items={['业务知识', '决策记录', '分析 Skills']}
        value={tab}
        change={(t) => go('knowledge', undefined, undefined, t)}
      />
      {tab === '分析 Skills' ? (
        <div className="stack">
          {skills.map((s) => (
            <section className="panel pad" key={s.name}>
              <SectionHead title={s.name}>
                <Badge tone="blue">分析方法</Badge>
              </SectionHead>
              <b>{s.purpose}</b>
              <p>输入 · {s.input}</p>
              <ol>
                {s.steps.map((v) => (
                  <li key={v}>{v}</li>
                ))}
              </ol>
              <p>产出 · {s.output}</p>
              <small>{s.check}</small>
            </section>
          ))}
        </div>
      ) : (
        <div className="panel">
          {(tab === '决策记录' ? space.decisions : space.knowledge).map((k) => (
            <button className="record-row" key={k.id} onClick={() => go('knowledge', k.id)}>
              <Glyph
                icon={tab === '决策记录' ? Archive : BookOpen}
                tone={tab === '决策记录' ? 'purp' : 'green'}
              />
              <span className="record-copy">
                <strong>{k.title}</strong>
                <small>
                  {'kind' in k ? k.kind : '决策记录'} · {k.body}
                </small>
              </span>
              <ChevronRight size={15} />
            </button>
          ))}
          {!(tab === '决策记录' ? space.decisions : space.knowledge).length && (
            <Empty title="尚无已确认的记录" icon={BookOpen} />
          )}
        </div>
      )}
      {form && <KnowledgeEditor close={() => setForm(false)} />}
    </div>
  )
}
function KnowledgeEditor({ item, close }: { item?: Knowledge; close: () => void }) {
  const { edit, go } = useApp(),
    [title, setTitle] = useState(item?.title || ''),
    [kind, setKind] = useState<KnowledgeKind>(item?.kind || '业务规则'),
    [body, setBody] = useState(item?.body || '')
  return (
    <Dialog title={item ? '编辑知识' : '添加知识'} onClose={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          let id = ''
          if (
            await edit((s) => {
              const values = {
                title: required(title, '知识标题'),
                body: required(body, '知识内容'),
                kind,
                at: stamp(),
              }
              if (item) {
                Object.assign(get(s.knowledge, item.id), values)
                id = item.id
              } else {
                id = uid('kb')
                s.knowledge.unshift({ ...values, id, refIds: [] })
              }
            }, '知识已保存')
          ) {
            close()
            go('knowledge', id)
          }
        }}
      >
        <div className="form-body stack">
          <Field label="标题">
            <input autoFocus required value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="知识类别">
            <Choice
              options={item?.kind === '复盘记录' ? ['复盘记录'] : ['业务规则', '决策记录', '方法笔记']}
              disabled={item?.kind === '复盘记录'}
              value={kind}
              onValueChange={(next) => setKind(next as KnowledgeKind)}
            />
          </Field>
          <Field label="内容与依据">
            <textarea rows={6} required value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
        </div>
        <Footer>
          <Button onClick={close}>取消</Button>
          <Button variant="primary" icon={Check} type="submit">
            保存知识
          </Button>
        </Footer>
      </form>
    </Dialog>
  )
}
