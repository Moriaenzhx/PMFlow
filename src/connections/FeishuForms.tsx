import { useState } from 'react'
import { useApp } from '../state'
import { Button, Dialog, Field, Footer } from '../ui'
import { Choice } from '../Choice'
import {
  inferState,
  importDocument,
  importRows,
  type TableRow,
  type TableRequest,
  type PublishRequest,
} from '../domain/connections'
import { taskStates, type TaskState } from '../domain/types'
import { bridge, ErrorLine, useOperation } from './common'

export function DocumentImport({ close }: { close: () => void }) {
  const { space, edit, go } = useApp(),
    op = useOperation(),
    [link, setLink] = useState('')
  return (
    <Dialog title="读取飞书文档" onClose={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void op.run(async () => {
            const url = link.trim(),
              doc = await bridge().connectorDocument(space.id, url)
            let source = ''
            if (
              await edit(
                (s) => {
                  source = importDocument(s, doc, url)
                },
                '文档已存入信息收件箱',
                space.id,
              )
            ) {
              close()
              go('inbox', source)
            }
          })
        }}
      >
        <div className="form-body stack">
          <Field label="飞书文档或知识库文档链接" hint="再次读取同一份文档会更新已有资料。">
            <input
              autoFocus
              type="url"
              required
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://企业.feishu.cn/docx/…"
            />
          </Field>
          <ErrorLine text={op.error} />
        </div>
        <Footer>
          <Button onClick={close}>取消</Button>
          <Button variant="primary" type="submit" disabled={op.busy}>
            读取到收件箱
          </Button>
        </Footer>
      </form>
    </Dialog>
  )
}
export function TableImport({ close }: { close: () => void }) {
  const { space, edit, go } = useApp(),
    op = useOperation()
  const [form, setForm] = useState<TableRequest>({
    link: '',
    titleField: '任务名称',
    statusField: '状态',
  })
  const [rows, setRows] = useState<TableRow[]>([]),
    [cursor, setCursor] = useState(''),
    [loaded, setLoaded] = useState(false)
  const [mapping, setMapping] = useState<Record<string, TaskState>>({}),
    [picked, setPicked] = useState<string[]>([])
  function change(key: keyof TableRequest, value: string) {
    setForm({ ...form, [key]: value })
    setRows([])
    setCursor('')
    setLoaded(false)
    setMapping({})
    setPicked([])
  }
  async function load(next = false) {
    const page = await bridge().connectorTable(space.id, { ...form, cursor: next ? cursor : '' })
    const all = next
      ? [...new Map([...rows, ...page.rows].map((r) => [r.id, r])).values()]
      : page.rows
    setRows(all)
    setLoaded(true)
    setCursor(page.cursor)
    setMapping((old) => ({
      ...Object.fromEntries(all.map((r) => [r.state, inferState(r.state)]).filter(([, v]) => v)),
      ...old,
    }))
  }
  const selected = rows.filter((r) => picked.includes(r.id))
  return (
    <Dialog title="从飞书多维表格同步任务" subtitle={space.title} onClose={close} wide>
      <div className="form-body stack">
        <Field label="数据表链接" hint="打开目标数据表，复制包含 table 参数的链接。">
          <input
            disabled={op.busy}
            value={form.link}
            onChange={(e) => change('link', e.target.value)}
            placeholder="https://企业.feishu.cn/base/…?table=tbl…"
          />
        </Field>
        <div className="form-grid">
          {(['titleField', 'statusField'] as const).map((f, i) => (
            <Field key={f} label={['标题列名称', '状态列名称'][i]}>
              <input
                disabled={op.busy}
                value={form[f]}
                onChange={(e) => change(f, e.target.value)}
              />
            </Field>
          ))}
        </div>
        <div className="actions">
          <Button disabled={op.busy || !form.link} onClick={() => void op.run(() => load())}>
            读取记录
          </Button>
          {cursor && (
            <Button disabled={op.busy} onClick={() => void op.run(() => load(true))}>
              加载下一页
            </Button>
          )}
        </div>
        {loaded && (
          <>
            <div className="actions">
              <strong>记录（{rows.length}）</strong>
              <Button
                onClick={() =>
                  setPicked(picked.length === rows.length ? [] : rows.map((r) => r.id))
                }
              >
                {picked.length === rows.length ? '取消全选' : '全选'}
              </Button>
            </div>
            <div className="connector-rows">
              {rows.map((r) => (
                <label key={r.id} className="connection-check">
                  <input
                    type="checkbox"
                    checked={picked.includes(r.id)}
                    onChange={(e) =>
                      setPicked(
                        e.target.checked ? [...picked, r.id] : picked.filter((x) => x !== r.id),
                      )
                    }
                  />
                  {r.title || r.id}
                  <small>{r.state || '空状态'}</small>
                </label>
              ))}
            </div>
            {[...new Set(selected.map((r) => r.state))].map((value) => (
              <Field key={value} label={'远端「' + (value || '空状态') + '」对应本地状态'}>
                <Choice
                  value={mapping[value] || ''}
                  options={[{ value: '', label: '请选择' }, ...taskStates]}
                  onValueChange={(s) => setMapping({ ...mapping, [value]: s as TaskState })}
                />
              </Field>
            ))}
          </>
        )}
        <ErrorLine text={op.error} />
      </div>
      <Footer>
        <Button onClick={close}>关闭</Button>
        <Button
          variant="primary"
          disabled={op.busy || !selected.length || selected.some((r) => !mapping[r.state])}
          onClick={() =>
            void op.run(async () => {
              if (
                await edit(
                  (s) => importRows(s, form, selected, mapping),
                  '飞书记录已同步到交付任务',
                  space.id,
                )
              ) {
                close()
                go('delivery')
              }
            })
          }
        >
          同步所选 {selected.length} 条
        </Button>
      </Footer>
    </Dialog>
  )
}

export function documentLines(html: string): PublishRequest['lines'] {
  const doc = new DOMParser().parseFromString(html, 'text/html'),
    result: PublishRequest['lines'] = []
  function visit(el: Element) {
    const tag = el.tagName.toLowerCase(),
      txt = (el.textContent || '').trim()
    if (tag === 'table') {
      for (const row of Array.from(el.querySelectorAll('tr')))
        result.push({
          kind: 'text',
          text: Array.from(row.cells)
            .map((c) => c.textContent?.trim() || '')
            .join('  |  '),
        })
    } else if (tag === 'li') {
      const own = Array.from(el.childNodes)
        .filter((c) => !(c instanceof Element && /^(UL|OL)$/.test(c.tagName)))
        .map((c) => c.textContent)
        .join('')
        .trim()
      if (own)
        result.push({ kind: el.parentElement?.tagName === 'OL' ? 'ordered' : 'bullet', text: own })
      for (const child of Array.from(el.children)) if (/^(UL|OL)$/.test(child.tagName)) visit(child)
    } else if (tag === 'img') {
      result.push({ kind: 'text', text: '[图片] ' + (el.getAttribute('alt') || '') })
    } else if (/^h[1-6]$/.test(tag) || tag === 'p' || tag === 'pre') {
      if (txt)
        result.push({
          kind: tag[0] === 'h' ? 'heading' + Math.min(3, Number(tag[1])) : 'text',
          text: txt,
        })
      el.querySelectorAll('img').forEach(visit)
    } else if (el.children.length) Array.from(el.children).forEach(visit)
    else if (txt) result.push({ kind: 'text', text: txt })
  }
  visit(doc.body)
  return result
}
export function PublishDialog({
  artifact,
  title,
  html,
  close,
}: {
  artifact: string
  title: string
  html: string
  close: () => void
}) {
  const { space } = useApp(),
    op = useOperation()
  const [mode, setMode] = useState('追加至已有文档'),
    [target, setTarget] = useState(''),
    [result, setResult] = useState('')
  return (
    <Dialog
      title="发布 PRD 到飞书"
      subtitle={title}
      onClose={() => {
        if (!op.busy) close()
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void op.run(async () => {
            const data = await bridge().connectorPublish(space.id, {
              title,
              artifact,
              lines: documentLines(html),
              link: mode === '新建文档' ? '' : target.trim(),
              folder: mode === '新建文档' ? target.trim() : '',
            })
            setResult(data.link)
          })
        }}
      >
        <div className="form-body stack">
          {result ? (
            <Field label="已发布的飞书文档">
              <input value={result} readOnly onFocus={(e) => e.target.select()} />
            </Field>
          ) : (
            <>
              <Field label="发布位置">
                <Choice
                  options={['追加至已有文档', '新建文档']}
                  value={mode}
                  onValueChange={(v) => {
                    setMode(v)
                    setTarget('')
                  }}
                />
              </Field>
              <Field
                label={mode === '新建文档' ? '文件夹 Token（可选）' : '目标文档或知识库链接'}
                hint={
                  mode === '新建文档'
                    ? '默认保存到应用的云空间。指定文件夹时请填写应用创建的文件夹 Token。'
                    : '内容追加到文档末尾，已有段落保留。'
                }
              >
                <input
                  autoFocus
                  required={mode !== '新建文档'}
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                />
              </Field>
              <p className="connection-help">
                发布当前正文中的标题、段落和列表。表格按行发布，图片使用图片说明。
              </p>
            </>
          )}
          <ErrorLine text={op.error} />
        </div>
        <Footer>
          <Button disabled={op.busy} onClick={close}>
            {result ? '完成' : '取消'}
          </Button>
          {result ? (
            <Button onClick={() => void op.run(() => bridge().copyText(result))}>复制链接</Button>
          ) : (
            <Button type="submit" variant="primary" disabled={op.busy}>
              {op.busy ? '正在发布…' : '发布到飞书'}
            </Button>
          )}
        </Footer>
      </form>
    </Dialog>
  )
}
