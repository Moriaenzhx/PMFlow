import { Choice } from '../Choice'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import {
  AlignCenter,
  AlignLeft,
  Bold,
  ChevronDown,
  ChevronRight,
  Code2,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  ListTree,
  PanelLeftClose,
  Plus,
  Save,
  Sparkles,
  Strikethrough,
  Table2,
  Underline,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { legacyDoc } from '../domain/document'
import { editArtifact, get, last } from '../domain/engine'
import type { Artifact } from '../domain/types'
import { DraftDialog } from '../Inference'
import { useApp } from '../state'
import { Button, Dialog, Field, Footer, IconButton } from '../ui'
import { editorExtensions } from './extensions'
import { matchesShortcut, shortcutLabel } from '../platform'

interface Draft {
  body: string
  base: number
}
export function usePrd(artifact: Artifact, locked: boolean) {
  const { edit, space, notify } = useApp(),
    latest = last(artifact.versions)
  const key = 'pmflow:prd:' + space.id + ':' + artifact.id
  const [draft, setDraft] = useState<Draft | null>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null')
    } catch {
      return null
    }
  })
  const [epoch, setEpoch] = useState(0),
    [saving, setSaving] = useState(false)
  const base = useRef(draft?.base ?? latest.version),
    stored = useRef(latest.version)
  const pendingSave = useRef<Promise<boolean> | null>(null)
  const editor = useEditor(
    {
      extensions: editorExtensions,
      content: legacyDoc(draft?.body ?? latest.body),
      editable: !locked,
      editorProps: {
        attributes: {
          class: 'prd-prose',
          'aria-label': 'PRD 正文',
          role: 'textbox',
          'aria-multiline': 'true',
        },
      },
      onTransaction: () => setEpoch((v) => v + 1),
      onUpdate: ({ editor }) => {
        const data = { body: editor.getHTML(), base: base.current }
        setDraft(data)
        try {
          localStorage.setItem(key, JSON.stringify(data))
        } catch {
          notify('本地草稿空间已满，请保存版本。', true)
        }
      },
    },
    [artifact.id],
  )
  useEffect(() => {
    editor?.setEditable(!locked, false)
  }, [locked, editor])
  useEffect(() => {
    if (!editor || stored.current === latest.version) return
    stored.current = latest.version
    if (!draft) {
      base.current = latest.version
      editor.commands.setContent(legacyDoc(latest.body), { emitUpdate: false })
    }
  }, [editor, latest, draft])
  async function save() {
    if (pendingSave.current) return pendingSave.current
    if (!editor || !draft) return true
    setSaving(true)
    const body = editor.getHTML(),
      expected = base.current
    let revision = expected
    const task = edit(
      (s) => {
        const a = get(s.artifacts, artifact.id),
          r = get(s.requirements, a.reqId)
        if (['已上线', '已复盘'].includes(r.phase)) throw new Error('该方案已经归档。')
        editArtifact(a, body, expected)
        revision = last(a.versions).version
        if (revision !== expected && r.phase === '交付中') r.phase = '方案评审'
      },
      'PRD 版本已保存',
      space.id,
    )
      .then((ok) => {
        if (!ok) return false
        base.current = revision
        stored.current = revision
        const current = editor.isDestroyed
          ? JSON.parse(localStorage.getItem(key) || 'null')?.body
          : editor.getHTML()
        if (current && current !== body) {
          const newer = { body: current, base: revision }
          setDraft(newer)
          try {
            localStorage.setItem(key, JSON.stringify(newer))
          } catch {
            notify('草稿空间已满，请保存最新编辑。', true)
          }
          return false
        }
        setDraft(null)
        localStorage.removeItem(key)
        return true
      })
      .finally(() => {
        setSaving(false)
        pendingSave.current = null
      })
    pendingSave.current = task
    return task
  }
  function reset(content: string, dirty = true) {
    if (!editor) return
    base.current = latest.version
    stored.current = latest.version
    editor.commands.setContent(legacyDoc(content), { emitUpdate: dirty })
    if (!dirty) {
      setDraft(null)
      localStorage.removeItem(key)
    }
  }
  return {
    editor,
    epoch,
    dirty: !!draft,
    stale: !!draft && base.current !== latest.version,
    saving,
    save,
    reset,
  }
}
export type DocumentSession = ReturnType<typeof usePrd>
export function scrollHeading(editor: Editor, needle: string) {
  const els = Array.from(editor.view.dom.querySelectorAll<HTMLElement>('h1,h2,h3,h4'))
  const heading =
    els.find((el) => el.textContent === needle) || els.find((el) => el.textContent?.includes(needle))
  heading?.scrollIntoView({ block: 'start' })
  return Boolean(heading)
}
export function RichDocument({
  session,
  artifact,
  locked,
}: {
  session: DocumentSession
  artifact: Artifact
  locked: boolean
}) {
  const { space, notify } = useApp(),
    { editor, dirty, save } = session
  const [selected, setSelected] = useState('1.1 背景与目标'),
    [folded, setFolded] = useState<string[]>([]),
    [outline, setOutline] = useState(() => window.matchMedia('(min-width: 1200px)').matches),
    [modal, setModal] = useState(''),
    [value, setValue] = useState(''),
    [level, setLevel] = useState<'2' | '3'>('2'),
    [selection, setSelection] = useState({ from: 0, to: 0, text: '' })
  const input = useRef<HTMLInputElement>(null),
    scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const press = (ev: KeyboardEvent) => {
      if (matchesShortcut(ev, 'S')) {
        ev.preventDefault()
        void save()
      }
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [save])
  useEffect(() => {
    const viewport = window.matchMedia('(min-width: 1200px)')
    const adjust = () => setOutline(viewport.matches)
    viewport.addEventListener('change', adjust)
    return () => viewport.removeEventListener('change', adjust)
  }, [])
  if (!editor) return null
  const e = editor
  const headings: { title: string; level: number; pos: number; index: number }[] = []
  e.state.doc.descendants((node, pos) => {
    if (node.type.name === 'heading')
      headings.push({ title: node.textContent, level: node.attrs.level, pos, index: headings.length })
  })
  let group = ''
  function tool(title: string, Icon: typeof Bold, action: () => void, active = false) {
    return (
      <button
        type="button"
        key={title}
        aria-label={title}
        title={title}
        aria-pressed={active}
        className={'format-button ' + (active ? 'active' : '')}
        onMouseDown={(ev) => ev.preventDefault()}
        onClick={action}
        disabled={locked}
      >
        <Icon size={15} />
      </button>
    )
  }
  function pickSection(title: string) {
    setSelected(title)
    if (window.innerWidth < 1200) setOutline(false)
    scrollHeading(e, title)
  }
  function addSection() {
    if (!value.trim()) return
    const pos = e.state.doc.content.size
    e.chain()
      .focus()
      .insertContentAt(pos, [
        {
          type: 'heading',
          attrs: { level: Number(level) },
          content: [{ type: 'text', text: value.trim() }],
        },
        { type: 'paragraph' },
      ])
      .run()
    setModal('')
    setTimeout(() => pickSection(value.trim()), 20)
  }
  const block =
    !e.isFocused && !dirty
      ? 'p'
      : e.isActive('heading', { level: 2 })
        ? '2'
        : e.isActive('heading', { level: 3 })
          ? '3'
          : 'p'
  return (
    <div className={'rich-layout ' + (!outline ? 'outline-collapsed' : '')}>
      {outline && (
        <aside className="doc-outline">
          <div className="outline-top">
            <strong>文档大纲</strong>
            <IconButton icon={PanelLeftClose} label="收起大纲" onClick={() => setOutline(false)} />
          </div>
          <div className="outline-scroll">
            {headings.map((h) => {
              if (h.level <= 2) group = h.title
              const parent = group
              if (h.level > 2 && folded.includes(parent)) return null
              return (
                <div
                  key={h.pos}
                  className={'outline-item level-' + h.level + (selected === h.title ? ' picked' : '')}
                >
                  {h.level <= 2 && (
                    <button
                      aria-label={'折叠或展开 ' + h.title}
                      onClick={() =>
                        setFolded(
                          folded.includes(h.title)
                            ? folded.filter((x) => x !== h.title)
                            : [...folded, h.title],
                        )
                      }
                    >
                      {folded.includes(h.title) ? (
                        <ChevronRight size={12} />
                      ) : (
                        <ChevronDown size={12} />
                      )}
                    </button>
                  )}
                  <button title={h.title} onClick={() => pickSection(h.title)}>
                    {h.title}
                  </button>
                </div>
              )
            })}
          </div>
          <Button
            icon={Plus}
            disabled={locked}
            onClick={() => {
              setModal('chapter')
              setValue('')
            }}
          >
            添加章节
          </Button>
        </aside>
      )}
      <div className="doc-edit-area">
        <div className="format-toolbar">
          {!outline && <IconButton label="展开大纲" icon={ListTree} onClick={() => setOutline(true)} />}
          <Choice
            options={[
              { value: 'p', label: '正文' },
              { value: '2', label: '一级标题' },
              { value: '3', label: '二级标题' },
            ]}
            aria-label="段落样式"
            disabled={locked}
            value={block}
            onValueChange={(next) =>
              next === 'p'
                ? e.chain().focus().setParagraph().run()
                : e
                    .chain()
                    .focus()
                    .setHeading({ level: Number(next) as 2 | 3 })
                    .run()
            }
          />
          <Choice
            options={[12, 14, 16, 18, 20, 24, 28]}
            aria-label="字号"
            disabled={locked}
            value={String(e.getAttributes('textStyle').fontSize || '16px').replace('px', '')}
            onValueChange={(next) =>
              e
                .chain()
                .focus()
                .setFontSize(next + 'px')
                .run()
            }
          />
          <i />
          {tool('加粗', Bold, () => e.chain().focus().toggleBold().run(), e.isActive('bold'))}
          {tool('斜体', Italic, () => e.chain().focus().toggleItalic().run(), e.isActive('italic'))}
          {tool(
            '下划线',
            Underline,
            () => e.chain().focus().toggleUnderline().run(),
            e.isActive('underline'),
          )}
          {tool(
            '删除线',
            Strikethrough,
            () => e.chain().focus().toggleStrike().run(),
            e.isActive('strike'),
          )}
          <i />
          {tool(
            '无序列表',
            List,
            () => e.chain().focus().toggleBulletList().run(),
            e.isActive('bulletList'),
          )}
          {tool(
            '有序列表',
            ListOrdered,
            () => e.chain().focus().toggleOrderedList().run(),
            e.isActive('orderedList'),
          )}
          {tool('左对齐', AlignLeft, () => e.chain().focus().setTextAlign('left').run())}
          {tool('居中', AlignCenter, () => e.chain().focus().setTextAlign('center').run())}
          <i />
          {tool('插入链接', Link2, () => {
            setValue(e.getAttributes('link').href || '')
            setModal('link')
          })}
          {tool('行内代码', Code2, () => e.chain().focus().toggleCode().run(), e.isActive('code'))}
          {tool('插入图片', ImagePlus, () => input.current?.click())}
          {tool('插入表格', Table2, () =>
            e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
          )}
          <button
            className="rewrite"
            disabled={locked}
            onMouseDown={(ev) => ev.preventDefault()}
            onClick={() => {
              const { from, to, $from } = e.state.selection
              const a = from === to ? $from.start() : from,
                b = from === to ? $from.end() : to
              const text = e.state.doc.textBetween(a, b, '\n')
              if (!text.trim()) {
                notify('请选择一段正文。', true)
                return
              }
              setSelection({ from: a, to: b, text })
              setModal('ai')
            }}
          >
            <Sparkles size={13} />
            AI 改写
          </button>
          <input
            ref={input}
            hidden
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(ev) => {
              const file = ev.target.files?.[0]
              if (!file) return
              if (file.size > 1024 * 1024) {
                notify('请选择 1 MB 以内的图片。', true)
                return
              }
              const reader = new FileReader()
              reader.onload = () =>
                e
                  .chain()
                  .focus()
                  .setImage({ src: String(reader.result), alt: file.name })
                  .run()
              reader.readAsDataURL(file)
              ev.target.value = ''
            }}
          />
        </div>
        {dirty && (
          <div className="draft-bar">
            <span>{session.stale ? '原方案已有新版本，请核对草稿后合并。' : '本地草稿已保留'}</span>
            {session.stale ? (
              <button onClick={() => setModal('merge')}>核对版本</button>
            ) : (
              <button
                disabled={session.saving}
                onClick={save}
                title={'保存版本（' + shortcutLabel('S') + '）'}
              >
                <Save size={12} />
                保存版本
              </button>
            )}
          </div>
        )}
        <div
          className="document-scroll"
          ref={scroller}
          onScroll={() => {
            const area = scroller.current
            if (!area) return
            const top = area.getBoundingClientRect().top
            const h = [...area.querySelectorAll<HTMLElement>('h2,h3')]
              .filter((el) => el.getBoundingClientRect().top < top + 80)
              .at(-1)
            if (h?.textContent) setSelected(h.textContent)
          }}
        >
          <EditorContent editor={e} />
        </div>
      </div>
      {modal === 'chapter' && (
        <Dialog title="添加章节" onClose={() => setModal('')}>
          <form
            onSubmit={(ev) => {
              ev.preventDefault()
              addSection()
            }}
          >
            <div className="form-body stack">
              <Field label="章节标题">
                <input autoFocus value={value} required onChange={(ev) => setValue(ev.target.value)} />
              </Field>
              <Field label="层级">
                <Choice
                  options={[
                    { value: '2', label: '一级章节' },
                    { value: '3', label: '子章节' },
                  ]}
                  value={level}
                  onValueChange={(next) => setLevel(next as '2' | '3')}
                />
              </Field>
            </div>
            <Footer>
              <Button type="submit" variant="primary">
                添加到文末
              </Button>
            </Footer>
          </form>
        </Dialog>
      )}
      {modal === 'link' && (
        <Dialog title="插入链接" onClose={() => setModal('')}>
          <form
            onSubmit={(ev) => {
              ev.preventDefault()
              if (!/^(https?:\/\/|mailto:)/i.test(value)) {
                notify('请输入 HTTPS、HTTP 或邮件地址。', true)
                return
              }
              if (e.state.selection.empty)
                e.chain()
                  .focus()
                  .insertContent({
                    type: 'text',
                    text: value,
                    marks: [{ type: 'link', attrs: { href: value } }],
                  })
                  .run()
              else e.chain().focus().setLink({ href: value }).run()
              setModal('')
            }}
          >
            <div className="form-body">
              <Field label="链接地址">
                <input autoFocus value={value} onChange={(ev) => setValue(ev.target.value)} required />
              </Field>
            </div>
            <Footer>
              <Button type="submit" variant="primary">
                插入
              </Button>
            </Footer>
          </form>
        </Dialog>
      )}
      {modal === 'merge' && (
        <Dialog title="核对最新版本与草稿" wide onClose={() => setModal('')}>
          <div className="form-body stack">
            <details>
              <summary>最新保存的 PRD</summary>
              <pre>{last(artifact.versions).body}</pre>
            </details>
            <p>采用草稿会将当前编辑内容作为新版本保留，旧版本可以从历史中查看。</p>
          </div>
          <Footer>
            <Button
              onClick={() => {
                session.reset(last(artifact.versions).body, false)
                setModal('')
              }}
            >
              使用最新版本
            </Button>
            <Button
              onClick={() => {
                session.reset(e.getHTML())
                setModal('')
              }}
            >
              以草稿继续编辑
            </Button>
          </Footer>
        </Dialog>
      )}
      {modal === 'ai' && (
        <DraftDialog
          title="改写所选正文"
          instruction="改写所选的 PRD 片段，使业务表达更准确。保留事实、数值和约束，仅返回替换后的正文。"
          context={[
            { id: artifact.id, title: '所选正文', content: selection.text },
            { id: space.id, title: space.title, content: space.context },
          ]}
          refs={[{ id: artifact.id, title: artifact.title, page: 'design' }]}
          onClose={() => setModal('')}
          onApply={(text) => {
            e.chain()
              .focus()
              .insertContentAt({ from: selection.from, to: selection.to }, { type: 'text', text })
              .run()
            setModal('')
          }}
          applyLabel="替换选区"
        />
      )}
    </div>
  )
}
