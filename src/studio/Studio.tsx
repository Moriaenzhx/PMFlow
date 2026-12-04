import { Choice } from '../Choice'
import { DesignLinks } from '../connections/DesignLinks'
import { PublishDialog } from '../connections/FeishuForms'
import { generateJSON } from '@tiptap/core'
import {
  Check,
  Clock3,
  Copy,
  Download,
  Eye,
  FileText,
  History,
  Home,
  Layers3,
  ListChecks,
  PenLine,
  Plus,
  Send,
  Share2,
  Sparkles,
  Trash2,
  UserRound,
} from 'lucide-react'
import { useState } from 'react'
import { artifactPresentation, previewPolicy } from '../domain/artifacts'
import { dataRows, legacyDoc, prdCode } from '../domain/document'
import { approveReview, checks, generate, get, last, propose, submitReview } from '../domain/engine'
import type { Artifact, ArtifactKind, Nav, ProductSpace } from '../domain/types'
import { FlowPreview } from '../FlowPreview'
import { ChangeDialog } from '../pages/Changes'
import { exportText, useApp } from '../state'
import { Button, Dialog, Empty, Field, Footer, IconButton, PriorityBadge, fullDate } from '../ui'
import { RichDocument, usePrd } from './Editor'
import { editorExtensions } from './extensions'
import { ReviewRail } from './ReviewRail'
import { changesBetween, copy, readable, standalone } from './text'

const tabKinds: Record<string, ArtifactKind | undefined> = {
  'PRD 文档': 'PRD',
  交互原型: '交互原型',
  业务流程: '业务流程图',
  验收标准: '验收清单',
}
const tabs = ['PRD 文档', '交互原型', '业务流程', '数据字典', '验收标准', '评审记录']
export function studioFor(s: ProductSpace, nav: Nav) {
  if (nav.page !== 'design' && nav.page !== 'assets') return
  if (nav.tab && !tabs.includes(nav.tab)) return
  const selected = s.artifacts.find((a) => a.id === nav.id)
  if (nav.page === 'assets' && !selected) return
  const reqId =
    selected?.reqId ||
    s.schemas.find((sc) => sc.id === nav.id)?.reqId ||
    s.requirements.find((r) => r.id === nav.id)?.id
  if (nav.id && !reqId) return
  const preferred = reqId || s.requirements.find((r) => r.code === 'REQ-024')?.id
  return (
    s.artifacts.find((a) => a.kind === 'PRD' && a.reqId === preferred) ||
    (!nav.id ? s.artifacts.find((a) => a.kind === 'PRD') : undefined)
  )
}
export function Studio({ artifact }: { artifact: Artifact }) {
  const { space, nav, go, edit, notify, agent, setAgent } = useApp()
  const req = get(space.requirements, artifact.reqId),
    schema = get(space.schemas, artifact.schemaId),
    v = last(schema.versions),
    av = last(artifact.versions)
  const locked = ['已上线', '已复盘'].includes(req.phase),
    session = usePrd(artifact, locked)
  const chosen = space.artifacts.find((a) => a.id === nav.id)
  const tab =
    nav.tab ||
    Object.keys(tabKinds).find((t) => tabKinds[t] === chosen?.kind) ||
    (chosen?.kind === '状态机图' ? '业务流程' : 'PRD 文档')
  const [modal, setModal] = useState(''),
    [version, setVersion] = useState(av.version),
    [format, setFormat] = useState('HTML'),
    [note, setNote] = useState(''),
    [asState, setAsState] = useState(chosen?.kind === '状态机图'),
    [fieldRows, setFieldRows] = useState<string[][]>([]),
    [crId, setCrId] = useState('')
  const [meta, setMeta] = useState({
    requester: req.requester || '',
    iteration: req.iteration || '',
    priority: req.priority,
  })
  const activeKind = tab === '业务流程' && asState ? '状态机图' : tabKinds[tab]
  const activeArt = space.artifacts.find((a) => a.schemaId === schema.id && a.kind === activeKind)
  const allChecks = checks(space, req.id),
    openChecks = allChecks.filter((c) => !c.ok),
    reviews = space.reviews.filter((r) => r.reqId === req.id)
  const cr = space.changes.find((c) => c.id === crId)
  const title = prdCode(req) + ' ' + req.title,
    html = () => session.editor?.getHTML() || legacyDoc(av.body)
  const part = artifact.versions.find((ver) => ver.version === version) || av
  const diff =
    modal === 'history'
      ? changesBetween(readable(part.body), readable(html()))
      : { old: '', next: '' }
  const styleChanged =
    modal === 'history' &&
    !diff.old &&
    !diff.next &&
    session.editor &&
    !session.editor.schema
      .nodeFromJSON(generateJSON(legacyDoc(part.body), editorExtensions))
      .eq(session.editor.state.doc)
  const accepted = space.acceptance?.[schema.id + ':' + v.version] || []
  function selectTab(t: string) {
    go(nav.page, artifact.id, undefined, t)
  }
  async function saveMeta() {
    if (locked || !(await session.save())) return
    const ok = await edit((s) => {
      const current = get(s.requirements, req.id)
      if (['已上线', '已复盘'].includes(current.phase)) throw new Error('该方案已经归档。')
      const previousIteration = current.iteration
      Object.assign(current, {
        ...meta,
        requester: meta.requester.trim(),
        iteration: meta.iteration.trim(),
      })
      if (previousIteration === current.iteration) return
      const a = get(s.artifacts, artifact.id),
        previous = last(a.versions)
      const tree = new DOMParser().parseFromString(legacyDoc(previous.body), 'text/html')
      const label = tree.querySelector('[data-callout="in"] > p:first-child strong')
      const caption = (iteration?: string) =>
        '本期范围' + (iteration ? '（' + iteration + '）' : '')
      if (label?.textContent !== caption(previousIteration)) return
      label.textContent = caption(current.iteration)
      a.at = new Date().toISOString()
      a.versions.push({
        ...previous,
        version: previous.version + 1,
        at: a.at,
        body: tree.body.innerHTML,
      })
    }, '需求属性已保存')
    if (ok) setModal('')
  }
  async function exportDoc(mode: string) {
    try {
      const doc = standalone(title + ' · PRD', html())
      let ok = false
      if (mode === 'PDF' && window.pmflow) ok = await window.pmflow.exportPDF(title + '.pdf', doc)
      else if (mode === 'Markdown')
        ok = await exportText(title + '.md', '# ' + title + '\n\n' + readable(html(), true))
      else ok = await exportText(title + '.html', doc)
      if (ok) {
        notify('文档已导出')
        setModal('')
      }
    } catch (e) {
      notify(String(e), true)
    }
  }
  async function review() {
    if (!(await session.save())) return
    if (req.phase === '方案设计') {
      if (await edit((s) => submitReview(s, req.id), '已提交评审')) {
        setModal('')
        selectTab('评审记录')
      }
    } else if (req.phase === '方案评审') {
      if (await edit((s) => approveReview(s, req.id, note), '评审通过，已进入交付跟进')) {
        setModal('')
        go('delivery', req.id)
      }
    } else {
      setModal('')
      selectTab('评审记录')
    }
  }
  const jump = (heading: string) => {
    selectTab('PRD 文档')
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = [
          ...document.querySelectorAll<HTMLElement>('.document-scroll h2,.document-scroll h3'),
        ].find((h) => h.textContent?.includes(heading))
        el?.scrollIntoView({ block: 'start' })
      }),
    )
  }
  const gen = async (k: ArtifactKind) => {
    await edit((s) => generate(s, req.id, [k]), '交付物已生成')
  }
  return (
    <>
      <main className="studio-main">
        <header className="studio-dochead">
          <div className="doc-crumb">
            <Home size={13} />
            <button onClick={() => go('product')}>{space.title}</button>
            <span>/</span>
            {nav.page === 'assets' ? (
              <button onClick={() => go('assets')}>项目资产</button>
            ) : (
              <button onClick={() => go('design', undefined, undefined, '方案列表')}>
                方案设计
              </button>
            )}
            <span>/</span>
            <b>{prdCode(req)}</b>
          </div>
          <div className="doc-titlebar">
            <span className="doc-type">
              <FileText size={21} />
            </span>
            <h1>{title} · PRD</h1>
            <div className="doc-actions">
              <Button title="分享" icon={Share2} onClick={() => setModal('share')}>
                分享
              </Button>
              <Button title="预览" icon={Eye} onClick={() => setModal('preview')}>
                预览
              </Button>
              <Button title="导出" icon={Download} onClick={() => setModal('export')}>
                导出
              </Button>
              <Button
                title="版本历史"
                icon={History}
                onClick={() => {
                  setVersion(
                    artifact.versions.length > 1
                      ? artifact.versions[artifact.versions.length - 2].version
                      : av.version,
                  )
                  setModal('history')
                }}
              >
                版本历史
              </Button>
              <Button
                variant="primary"
                icon={Send}
                onClick={() => {
                  if (locked || req.phase === '交付中') {
                    selectTab('评审记录')
                    return
                  }
                  setModal('review')
                }}
              >
                {req.phase === '方案设计'
                  ? '提交评审'
                  : req.phase === '方案评审'
                    ? '确认评审'
                    : '评审记录'}
              </Button>
            </div>
          </div>
          <div className="doc-meta">
            <button disabled={locked} onClick={() => setModal('meta')}>
              <UserRound size={13} />
              需求方：{req.requester || '待填写'}
            </button>
            <button disabled={locked} onClick={() => setModal('meta')}>
              优先级：
              <PriorityBadge value={req.priority} />
            </button>
            <button disabled={locked} onClick={() => setModal('meta')}>
              <Clock3 size={12} />
              所属迭代：{req.iteration || '待填写'}
            </button>
            <span>更新时间：{fullDate(av.at)}</span>
            {!agent && (
              <button className="rail-reopen" onClick={() => setAgent(true)}>
                <Sparkles size={14} />
                Flow 助手
              </button>
            )}
          </div>
          <nav className="doc-tabs">
            {tabs.map((t) => (
              <button key={t} className={tab === t ? 'selected' : ''} onClick={() => selectTab(t)}>
                {t}
              </button>
            ))}
          </nav>
        </header>
        {tab === 'PRD 文档' ? (
          <RichDocument artifact={artifact} session={session} locked={locked} />
        ) : (
          <div className="studio-subview">
            {tab === '交互原型' && <DesignLinks scope={req.id} />}
            <div className="sub-head">
              <h2>{tab}</h2>
              <div className="actions">
                {tab === '业务流程' && (
                  <Choice
                    options={['业务流程图', '状态机图']}
                    aria-label="图表类型"
                    value={asState ? '状态机图' : '业务流程图'}
                    onValueChange={(next) => setAsState(next === '状态机图')}
                  />
                )}
                {tab === '数据字典' && !locked && (
                  <Button
                    icon={PenLine}
                    onClick={() => {
                      setFieldRows(dataRows(v.fields.data))
                      setModal('data')
                    }}
                  >
                    编辑字段
                  </Button>
                )}
                {activeArt && activeKind !== 'PRD' && (
                  <>
                    <Button
                      icon={PenLine}
                      onClick={() => go(nav.page, activeArt.id, undefined, '源码')}
                    >
                      编辑与版本
                    </Button>
                    <Button
                      icon={Download}
                      onClick={async () => {
                        try {
                          await exportText(
                            activeArt.title +
                              (activeKind === '交互原型'
                                ? '.html'
                                : activeKind === '验收清单'
                                  ? '.md'
                                  : '.mmd'),
                            artifactPresentation(activeArt.kind, last(activeArt.versions)),
                          )
                        } catch (e) {
                          notify(String(e), true)
                        }
                      }}
                    >
                      导出
                    </Button>
                  </>
                )}
                <Button
                  icon={Layers3}
                  onClick={() => go('design', schema.id, undefined, '方案模型')}
                >
                  方案模型
                </Button>
              </div>
            </div>
            {tab === '数据字典' ? (
              <table className="studio-table">
                <thead>
                  <tr>
                    {['字段', '类型', '含义', '约束'].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {dataRows(v.fields.data).map((row, i) => (
                    <tr key={i}>
                      {row.map((x, j) => (
                        <td key={j}>{x || '待确认'}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : tab === '评审记录' ? (
              <>
                <div className="review-summary">
                  <ListChecks size={21} />
                  <div>
                    <strong>
                      {req.phase} · 方案 v{v.version}
                    </strong>
                    <p>
                      {allChecks.length - openChecks.length} 项通过，{openChecks.length} 项待确认
                    </p>
                  </div>
                </div>
                {reviews.map((r) => (
                  <div key={r.id} className="journal-row">
                    <Check size={15} />
                    <div>
                      <b>
                        {r.title} · v{r.schemaVersion}
                      </b>
                      <p>{r.note || '结构检查通过，已确认交付。'}</p>
                      <small>{fullDate(r.at)}</small>
                    </div>
                  </div>
                ))}
                {space.decisions
                  .filter((d) => d.targetId === req.id)
                  .map((d) => (
                    <div key={d.id} className="journal-row">
                      <Clock3 size={14} />
                      <div>
                        <b>{d.title}</b>
                        <p>{d.body}</p>
                        <small>{fullDate(d.at)}</small>
                      </div>
                    </div>
                  ))}
              </>
            ) : !activeArt ? (
              <Empty title="当前方案尚未生成此交付物">
                {activeKind && !locked && (
                  <Button variant="primary" onClick={() => gen(activeKind)}>
                    从方案生成
                  </Button>
                )}
              </Empty>
            ) : tab === '交互原型' ? (
              <iframe
                className="prototype studio-prototype"
                title="交互原型预览"
                sandbox=""
                srcDoc={
                  previewPolicy + artifactPresentation(activeArt.kind, last(activeArt.versions))
                }
              />
            ) : tab === '业务流程' ? (
              <FlowPreview body={last(activeArt.versions).body} />
            ) : (
              <div className="accept-list">
                {last(activeArt.versions)
                  .body.split('\n')
                  .filter((l) => l.startsWith('- [ ] '))
                  .map((line, i) => (
                    <label key={i}>
                      <input
                        type="checkbox"
                        disabled={locked}
                        checked={accepted.includes(line)}
                        onChange={(e) => {
                          const checked = e.target.checked
                          void edit((s) => {
                            const key = schema.id + ':' + v.version
                            s.acceptance ??= {}
                            const rows = s.acceptance[key] || []
                            s.acceptance[key] = checked
                              ? [...new Set([...rows, line])]
                              : rows.filter((x) => x !== line)
                          })
                        }}
                      />
                      {line.slice(6)}
                    </label>
                  ))}
                <small>核对结果关联方案 v{v.version}。</small>
              </div>
            )}
          </div>
        )}
        {modal === 'meta' && (
          <Dialog title="需求属性" onClose={() => setModal('')}>
            <form
              onSubmit={async (e) => {
                e.preventDefault()
                await saveMeta()
              }}
            >
              <div className="form-body stack">
                <Field label="需求方">
                  <input
                    value={meta.requester}
                    onChange={(e) => setMeta({ ...meta, requester: e.target.value })}
                  />
                </Field>
                <Field label="所属迭代">
                  <input
                    value={meta.iteration}
                    onChange={(e) => setMeta({ ...meta, iteration: e.target.value })}
                  />
                </Field>
                <Field label="优先级">
                  <Choice
                    options={['P0', 'P1', 'P2', 'P3']}
                    value={meta.priority}
                    onValueChange={(next) =>
                      setMeta({ ...meta, priority: next as typeof req.priority })
                    }
                  />
                </Field>
              </div>
              <Footer>
                <Button variant="primary" type="submit">
                  保存属性
                </Button>
              </Footer>
            </form>
          </Dialog>
        )}
        {modal === 'share' && (
          <Dialog title="分享文档快照" subtitle={title} onClose={() => setModal('')}>
            <div className="form-body">
              <p>可复制当前文档，或保存一份接收者可直接在浏览器中打开的只读 HTML 文件。</p>
            </div>
            <Footer>
              <Button onClick={() => setModal('feishu-publish')}>发布到飞书</Button>
              <Button
                icon={Copy}
                onClick={async () => {
                  try {
                    await copy(title + '\n\n' + readable(html()))
                    notify('文档内容已复制')
                    setModal('')
                  } catch (e) {
                    notify(String(e), true)
                  }
                }}
              >
                复制文档
              </Button>
              <Button variant="primary" onClick={() => exportDoc('HTML')}>
                保存只读快照
              </Button>
            </Footer>
          </Dialog>
        )}
        {modal === 'feishu-publish' && (
          <PublishDialog
            artifact={artifact.id}
            title={title}
            html={html()}
            close={() => setModal('')}
          />
        )}
        {modal === 'preview' && (
          <Dialog title="PRD 预览" wide onClose={() => setModal('')}>
            <iframe
              title="PRD 只读预览"
              className="readonly-preview"
              sandbox=""
              srcDoc={standalone(title, html())}
            />
          </Dialog>
        )}
        {modal === 'export' && (
          <Dialog title="导出 PRD" subtitle={title} onClose={() => setModal('')}>
            <div className="form-body">
              <Field label="文件格式">
                <Choice
                  options={window.pmflow ? ['HTML', 'Markdown', 'PDF'] : ['HTML', 'Markdown']}
                  value={format}
                  onValueChange={(next) => setFormat(next)}
                />
              </Field>
            </div>
            <Footer>
              <Button variant="primary" icon={Download} onClick={() => exportDoc(format)}>
                导出文件
              </Button>
            </Footer>
          </Dialog>
        )}
        {modal === 'history' && (
          <Dialog
            title="版本历史与对比"
            wide
            subtitle={'当前版本 v' + av.version + (session.dirty ? ' · 含本地草稿' : '')}
            onClose={() => setModal('')}
          >
            <div className="form-body stack">
              <Field label="对比基线">
                <Choice
                  options={[...artifact.versions].reverse().map((d) => ({
                    value: d.version,
                    label:
                      'v' +
                      d.version +
                      ' · ' +
                      fullDate(d.at) +
                      ' · ' +
                      (d.manual ? '人工编辑' : '方案生成'),
                  }))}
                  value={version}
                  onValueChange={(next) => setVersion(Number(next))}
                />
              </Field>
              {diff.old || diff.next ? (
                <>
                  <pre className="diff-old">{diff.old || '无移除内容'}</pre>
                  <pre className="diff-new">{diff.next || '无新增内容'}</pre>
                </>
              ) : (
                <p>
                  {styleChanged
                    ? '文字内容相同，段落格式或插图发生了变化。'
                    : '当前正文与所选版本一致。'}
                </p>
              )}
              <details className="context-details">
                <summary>查看该版本完整正文</summary>
                <iframe
                  title="历史版本预览"
                  className="readonly-preview"
                  sandbox=""
                  srcDoc={standalone(title, legacyDoc(part.body))}
                />
              </details>
            </div>
            <Footer>
              <Button onClick={() => setModal('')}>关闭</Button>
              {!locked && part.version !== av.version && (
                <Button
                  onClick={() => {
                    session.reset(part.body)
                    selectTab('PRD 文档')
                    setModal('')
                  }}
                >
                  作为草稿恢复
                </Button>
              )}
            </Footer>
          </Dialog>
        )}
        {modal === 'review' && (
          <Dialog
            title={req.phase === '方案设计' ? '提交方案评审' : '确认评审结论'}
            subtitle={title + ' · 方案 v' + v.version}
            onClose={() => setModal('')}
          >
            <div className="form-body stack">
              <p>
                当前有 {openChecks.length} 项检查待确认，{allChecks.length - openChecks.length}{' '}
                项通过。
              </p>
              {openChecks.map((c) => (
                <div className="review-line" key={c.label}>
                  {c.label}
                  <small>{c.detail}</small>
                </div>
              ))}
              {req.phase === '方案评审' && (
                <Field label="评审结论与未决项处置">
                  <textarea value={note} rows={4} onChange={(e) => setNote(e.target.value)} />
                </Field>
              )}
            </div>
            <Footer>
              <Button onClick={() => setModal('')}>返回检查</Button>
              <Button icon={Send} variant="primary" onClick={review}>
                {req.phase === '方案设计' ? '确认提交' : '确认通过并交付'}
              </Button>
            </Footer>
          </Dialog>
        )}
        {modal === 'data' && (
          <Dialog
            title="编辑数据字典"
            subtitle="字段变更将同步到方案和关联的 PRD。"
            wide
            onClose={() => setModal('')}
          >
            <div className="form-body stack">
              <div className="dict-grid dict-titles">
                {['字段', '类型', '含义', '约束', ''].map((v, i) => (
                  <b key={i}>{v}</b>
                ))}
              </div>
              {fieldRows.map((row, i) => (
                <div className="dict-grid" key={i}>
                  {row.map((x, j) => (
                    <input
                      aria-label={'第' + (i + 1) + '行' + ['字段', '类型', '含义', '约束'][j]}
                      key={j}
                      value={x}
                      onChange={(e) =>
                        setFieldRows(
                          fieldRows.map((r, ri) =>
                            ri !== i ? r : r.map((v, ci) => (ci === j ? e.target.value : v)),
                          ),
                        )
                      }
                    />
                  ))}
                  <IconButton
                    icon={Trash2}
                    label={'移除字段 ' + (i + 1)}
                    onClick={() => setFieldRows(fieldRows.filter((_, n) => n !== i))}
                  />
                </div>
              ))}
              <Button icon={Plus} onClick={() => setFieldRows([...fieldRows, ['', '', '', '']])}>
                添加字段
              </Button>
            </div>
            <Footer>
              <Button
                variant="primary"
                onClick={async () => {
                  if (
                    fieldRows.some((r) => !r[0].trim() || r.some((x) => x.includes('|'))) ||
                    new Set(fieldRows.map((r) => r[0].trim())).size !== fieldRows.length
                  ) {
                    notify('字段名必须唯一且非空，字段内容不能包含竖线。', true)
                    return
                  }
                  if (!(await session.save())) return
                  let id = ''
                  if (
                    await edit((s) => {
                      id = propose(
                        s,
                        schema.id,
                        { ...v.fields, data: fieldRows.map((row) => row.join(' | ')).join('\n') },
                        '修订数据字典字段定义',
                      ).id
                    })
                  ) {
                    setCrId(id)
                    setModal('')
                  }
                }}
              >
                预览变更
              </Button>
            </Footer>
          </Dialog>
        )}
        {cr && <ChangeDialog change={cr} close={() => setCrId('')} />}
      </main>
      {agent && (
        <ReviewRail
          schema={schema}
          artifact={artifact}
          locate={jump}
          save={session.save}
          locked={locked}
        />
      )}
    </>
  )
}
